import "server-only";
/**
 * 仕入れの準備担当（決まった処理・AI なし）
 * 売れた商品の仕入れ先を公式 API で確認し直し（価格・在庫・代わりの仕入れ先）、仕入れ先ページへのリンクを出す。
 * カートへの追加や購入は自動ではしない（お店の規約違反・アカウント停止のおそれがあるため）。人が購入した後に「購入しました」で記録する。
 */
import { desc, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { getCredentials } from "./credentials";
import { getProductRows, getSettingsBundle } from "./data";
import { setStatus } from "./pipeline";
import { alternatives, findSameOffer, recheckVerdict, type RecheckVerdict } from "./purchase-rules";
import type { JapanOffer } from "./integrations/japan";

export type RecheckResult = {
  verdict: RecheckVerdict;
  oldPriceJpy: number;
  newPriceJpy: number | null;
  inStock: boolean | null;
  profitJpy: number | null;
  marginPct: number | null;
  alternatives: { platform: string; title: string; shop: string | null; url: string; priceJpy: number; totalJpy: number; shippingKnown: boolean }[];
  errors: string[];
  checkedAt: string;
};

/** 仕入れ先の価格・在庫を公式 API で確認し直す（見つかれば保存してある仕入れ値も更新） */
export async function recheckSupplier(productId: number): Promise<RecheckResult | { error: string }> {
  const p = db.select().from(schema.products).where(eq(schema.products.id, productId)).get();
  const offer = db.select().from(schema.sourceOffers).where(eq(schema.sourceOffers.productId, productId)).get();
  if (!p || !offer) return { error: "商品か仕入れ先が見つかりません" };
  const c = getCredentials();
  const { searchRakuten, searchYahoo } = await import("./integrations/japan");
  const keyword = p.jan || p.title.slice(0, 60);
  const errors: string[] = [];
  const hits: JapanOffer[] = [];
  const tasks: Promise<void>[] = [];
  if (c.yahooClientId)
    tasks.push(
      searchYahoo({ clientId: c.yahooClientId, keyword, condition: p.condition, results: 50 })
        .then((r) => void hits.push(...r))
        .catch((e) => void errors.push(e instanceof Error ? e.message : "Yahoo! の確認に失敗しました")),
    );
  if (c.rakutenAppId && c.rakutenAccessKey && c.rakutenReferer)
    tasks.push(
      searchRakuten({ appId: c.rakutenAppId, accessKey: c.rakutenAccessKey, referer: c.rakutenReferer, keyword, hits: 30 })
        .then((r) => void hits.push(...r))
        .catch((e) => void errors.push(e instanceof Error ? e.message : "楽天の確認に失敗しました")),
    );
  if (!tasks.length) return { error: "Yahoo! か楽天の API キーが必要です（設定 → API キー）" };
  await Promise.all(tasks);

  const same = findSameOffer(hits, offer.url);
  const now = new Date().toISOString();
  if (same) {
    db.update(schema.sourceOffers).set({ priceJpy: same.priceJpy, inStock: same.inStock, fetchedAt: now }).where(eq(schema.sourceOffers.id, offer.id)).run();
    db.insert(schema.priceHistory).values({ sourceOfferId: offer.id, price: same.priceJpy, inStock: same.inStock, recordedAt: now }).run();
  }
  const bundle = getSettingsBundle();
  const row = getProductRows(bundle).find((r) => r.id === productId);
  // JAN が無いときは名前で探しているので、代わりの候補は参考程度
  const alts = alternatives(
    hits.filter((h) => (p.jan ? h.jan === p.jan || h.platform === "rakuten" : true)),
    offer.url,
    bundle.settings.defaultDomesticShippingJpy,
  );
  return {
    verdict: recheckVerdict({
      found: !!same,
      inStock: same?.inStock ?? false,
      oldPrice: offer.priceJpy,
      newPrice: same?.priceJpy ?? offer.priceJpy,
      profitJpy: row?.result.profitJpy ?? null,
    }),
    oldPriceJpy: offer.priceJpy,
    newPriceJpy: same?.priceJpy ?? null,
    inStock: same ? same.inStock : null,
    profitJpy: same ? (row?.result.profitJpy ?? null) : null,
    marginPct: same ? (row?.result.marginPct ?? null) : null,
    alternatives: alts.map((a) => ({
      platform: a.platform,
      title: a.title,
      shop: a.shop,
      url: a.url,
      priceJpy: a.priceJpy,
      totalJpy: a.totalJpy,
      shippingKnown: a.shippingJpy !== null,
    })),
    errors,
    checkedAt: now,
  };
}

/** 人が仕入れ先で購入した後に押す。実際の仕入れ値で利益を記録し、状態を「仕入れ済」にする */
export function markPurchased(
  productId: number,
  i: { priceJpy: number; shippingJpy: number; supplierOrderNo: string | null; memo: string | null; supplierUrl: string | null },
): { error?: string; profitJpy?: number | null } {
  const p = db.select().from(schema.products).where(eq(schema.products.id, productId)).get();
  if (!p) return { error: "商品が見つかりません" };
  if (p.status !== "awaiting_purchase" && p.status !== "sold") return { error: "「仕入れ待ち」の商品だけ記録できます" };
  if (!(i.priceJpy > 0)) return { error: "購入した金額を入れてください" };
  const offer = db.select().from(schema.sourceOffers).where(eq(schema.sourceOffers.productId, productId)).get();
  // 実際の仕入れ値で計算し直す（仕入れ先を変えた場合はその URL も記録）
  if (offer)
    db.update(schema.sourceOffers)
      .set({ priceJpy: i.priceJpy, domesticShippingJpy: i.shippingJpy, ...(i.supplierUrl ? { url: i.supplierUrl } : {}) })
      .where(eq(schema.sourceOffers.id, offer.id))
      .run();
  const row = getProductRows(getSettingsBundle()).find((r) => r.id === productId);
  const order = db.select().from(schema.orders).where(eq(schema.orders.productId, productId)).orderBy(desc(schema.orders.orderedAt)).get();
  db.insert(schema.purchases)
    .values({
      productId,
      ebayOrderId: order?.orderId ?? null,
      platform: offer?.platform ?? null,
      supplierUrl: i.supplierUrl ?? offer?.url ?? null,
      priceJpy: i.priceJpy,
      shippingJpy: i.shippingJpy,
      supplierOrderNo: i.supplierOrderNo,
      profitJpy: row?.result.profitJpy ?? null,
      memo: i.memo,
      purchasedAt: new Date().toISOString(),
    })
    .run();
  setStatus(productId, "purchased", "user", `購入しました（${Math.round(i.priceJpy).toLocaleString("ja-JP")}円${i.supplierOrderNo ? `・注文番号 ${i.supplierOrderNo}` : ""}）`);
  return { profitJpy: row?.result.profitJpy ?? null };
}

/** 仕入れ画面に出す商品（仕入れ待ち・最近仕入れた商品） */
export function getPurchaseQueue() {
  const bundle = getSettingsBundle();
  const rows = getProductRows(bundle).filter((r) => r.status === "sold" || r.status === "awaiting_purchase" || r.status === "purchased");
  const orders = db.select().from(schema.orders).orderBy(desc(schema.orders.orderedAt)).all();
  const buys = db.select().from(schema.purchases).orderBy(desc(schema.purchases.purchasedAt)).all();
  return rows.map((r) => {
    const o = orders.find((x) => x.productId === r.id && !x.cancelled);
    const b = buys.find((x) => x.productId === r.id);
    return {
      row: r,
      order: o ? { orderId: o.orderId, totalUsd: o.totalUsd, orderedAt: o.orderedAt, quantity: o.quantity } : null,
      purchase: b ? { priceJpy: b.priceJpy, shippingJpy: b.shippingJpy, supplierOrderNo: b.supplierOrderNo, profitJpy: b.profitJpy, purchasedAt: b.purchasedAt } : null,
    };
  });
}
