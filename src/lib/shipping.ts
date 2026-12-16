import "server-only";
/**
 * 入荷・発送担当（決まった処理・AI なし）
 * - 入荷：仕入れ先からの荷物の追跡番号を記録し、人が「届いた」を押したら「入荷」に
 * - 発送準備：eBay の注文から宛名を取得し、宛名ラベルと英語インボイスを印刷用に表示（宛名は保存しない）
 * - 発送：追跡番号を eBay に登録して「発送済」に（SpeedPAK などはサービスが自動で登録するので記録だけ）
 */
import { desc, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { getCredentials } from "./credentials";
import { getProductRows, getSettingsBundle } from "./data";
import { setStatus } from "./pipeline";
import { INBOUND_CARRIERS, normalizeTracking, shipMethod } from "./shipping-rules";

function latestPurchase(productId: number) {
  return db.select().from(schema.purchases).where(eq(schema.purchases.productId, productId)).orderBy(desc(schema.purchases.purchasedAt)).get();
}
function latestOrder(productId: number) {
  return db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.productId, productId))
    .orderBy(desc(schema.orders.orderedAt))
    .all()
    .find((o) => !o.cancelled);
}

export function setInbound(productId: number, carrier: string, tracking: string): { error?: string } {
  const p = latestPurchase(productId);
  if (!p) return { error: "仕入れの記録がありません" };
  if (!(carrier in INBOUND_CARRIERS)) return { error: "配送会社を選んでください" };
  const t = normalizeTracking(tracking);
  if (t.length > 40) return { error: "追跡番号が長すぎます" };
  db.update(schema.purchases).set({ inboundCarrier: carrier, inboundTracking: t || null }).where(eq(schema.purchases.id, p.id)).run();
  return {};
}

export function markReceived(productId: number): { error?: string } {
  const prod = db.select({ status: schema.products.status }).from(schema.products).where(eq(schema.products.id, productId)).get();
  if (prod?.status !== "purchased") return { error: "「仕入れ済」の商品だけ入荷にできます" };
  const p = latestPurchase(productId);
  if (p) db.update(schema.purchases).set({ receivedAt: new Date().toISOString() }).where(eq(schema.purchases.id, p.id)).run();
  setStatus(productId, "received", "user", "届きました");
  return {};
}

export async function markShipped(productId: number, methodId: string, tracking: string): Promise<{ error?: string; uploaded?: boolean }> {
  const prod = db.select({ status: schema.products.status }).from(schema.products).where(eq(schema.products.id, productId)).get();
  if (prod?.status !== "received") return { error: "「入荷」の商品だけ発送済にできます" };
  const m = shipMethod(methodId);
  if (!m) return { error: "発送方法を選んでください" };
  const t = normalizeTracking(tracking);
  if (m.code && !t) return { error: "追跡番号を入れてください" };
  const order = latestOrder(productId);
  const now = new Date().toISOString();
  let fulfillmentId: string | null = null;
  let uploaded = false;
  if (m.code) {
    if (!order) return { error: "eBay の注文が見つからないため、追跡番号を登録できません。eBay の画面で登録してください" };
    const c = getCredentials();
    if (!c.ebayAppId || !c.ebayCertId || !c.ebayRefreshToken) return { error: "eBay 出品の連携が必要です" };
    try {
      const { createShippingFulfillment, getUserToken } = await import("./integrations/ebay-sell");
      const token = await getUserToken({ appId: c.ebayAppId, certId: c.ebayCertId, refreshToken: c.ebayRefreshToken });
      const r = await createShippingFulfillment(token, {
        orderId: order.orderId,
        lineItems: [{ lineItemId: order.lineItemId, quantity: order.quantity }],
        carrier: m.code,
        trackingNumber: t,
        shippedAt: now,
      });
      fulfillmentId = r.fulfillmentId;
      uploaded = true;
    } catch (e) {
      return { error: e instanceof Error ? e.message : "eBay への登録に失敗しました" };
    }
  }
  db.insert(schema.shipments)
    .values({ productId, ebayOrderId: order?.orderId ?? null, carrierCode: m.code ?? "AUTO", trackingNumber: t || null, uploaded, fulfillmentId, shippedAt: now })
    .run();
  setStatus(productId, "shipped", "user", `発送しました（${m.code ?? "配送サービス"}${t ? `・${t}` : ""}${uploaded ? "・eBay に登録済み" : ""}）`);
  return { uploaded };
}

/** 入荷・発送の画面に出す商品 */
export function getShippingQueue() {
  const rows = getProductRows(getSettingsBundle()).filter((r) => r.status === "purchased" || r.status === "received" || r.status === "shipped");
  const buys = db.select().from(schema.purchases).orderBy(desc(schema.purchases.purchasedAt)).all();
  const ships = db.select().from(schema.shipments).orderBy(desc(schema.shipments.shippedAt)).all();
  const orders = db.select().from(schema.orders).orderBy(desc(schema.orders.orderedAt)).all();
  return rows.map((r) => {
    const b = buys.find((x) => x.productId === r.id);
    const s = ships.find((x) => x.productId === r.id);
    const o = orders.find((x) => x.productId === r.id && !x.cancelled);
    return {
      row: r,
      orderId: o?.orderId ?? null,
      purchase: b
        ? { purchasedAt: b.purchasedAt, inboundCarrier: b.inboundCarrier, inboundTracking: b.inboundTracking, receivedAt: b.receivedAt, supplierOrderNo: b.supplierOrderNo }
        : null,
      shipment: s ? { carrierCode: s.carrierCode, trackingNumber: s.trackingNumber, uploaded: s.uploaded, shippedAt: s.shippedAt } : null,
    };
  });
}

/** 印刷用：宛名（eBay から取得・保存しない）と、インボイスの内容 */
export async function getPrintData(productId: number) {
  const bundle = getSettingsBundle();
  const row = getProductRows(bundle).find((r) => r.id === productId);
  if (!row) return { error: "商品が見つかりません" as const };
  const order = latestOrder(productId);
  const draft = db.select().from(schema.listingDrafts).where(eq(schema.listingDrafts.productId, productId)).get();
  const s = bundle.settings;
  let shipTo: import("./integrations/ebay-sell").ShipTo | null = null;
  let error: string | null = null;
  if (order) {
    const c = getCredentials();
    if (c.ebayAppId && c.ebayCertId && c.ebayRefreshToken) {
      try {
        const { getOrderDetail, getUserToken } = await import("./integrations/ebay-sell");
        const token = await getUserToken({ appId: c.ebayAppId, certId: c.ebayCertId, refreshToken: c.ebayRefreshToken });
        shipTo = (await getOrderDetail(token, order.orderId)).shipTo;
      } catch (e) {
        error = e instanceof Error ? e.message : "宛名を取得できませんでした";
      }
    } else error = "eBay 出品の連携が必要です";
  } else error = "eBay の注文が見つかりません";
  return {
    title: row.title,
    descriptionEn: draft?.titleEn || row.title,
    quantity: order?.quantity ?? 1,
    valueUsd: order?.totalUsd ?? row.ebay.priceUsd,
    orderId: order?.orderId ?? null,
    weightG: row.weightG,
    shipTo,
    sender: { name: s.senderName ?? "", address: s.senderAddress ?? "", phone: s.senderPhone ?? "" },
    error,
  };
}
