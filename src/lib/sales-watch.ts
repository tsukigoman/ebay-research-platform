import "server-only";
/**
 * 売れ行きチェック担当（決まった処理・AI なし）
 * 一定間隔で eBay の注文を確認し、売れた商品を「出品中 → 売れた → 仕入れ待ち」に進めて通知する。
 * 仕入れ（購入）は自動ではしない。
 */
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { getCredentials } from "./credentials";
import { setStatus } from "./pipeline";
import { matchOrderToProduct, salesCheckSince, soldMessage } from "./sales-rules";

const g = globalThis as unknown as { __salesRunning?: boolean };

export type SalesResult = { newOrders: number; notified: string[]; errors: string[]; skipped?: string };

export async function checkSales(trigger: "auto" | "manual"): Promise<SalesResult> {
  if (g.__salesRunning) return { newOrders: 0, notified: [], errors: [], skipped: "いま確認中です" };
  g.__salesRunning = true;
  const startedAt = new Date();
  const result: SalesResult = { newOrders: 0, notified: [], errors: [] };
  try {
    const c = getCredentials();
    if (!c.ebayAppId || !c.ebayCertId || !c.ebayRefreshToken) return { ...result, skipped: "eBay 出品の連携がまだです" };
    const s = db.select().from(schema.settings).where(eq(schema.settings.id, 1)).get()!;
    const { getOrdersSince, getUserToken } = await import("./integrations/ebay-sell");
    try {
      const token = await getUserToken({ appId: c.ebayAppId, certId: c.ebayCertId, refreshToken: c.ebayRefreshToken });
      const lines = await getOrdersSince(token, salesCheckSince(s.salesLastCheckAt, startedAt));
      const drafts = db.select({ productId: schema.listingDrafts.productId, sku: schema.listingDrafts.sku, listingId: schema.listingDrafts.listingId }).from(schema.listingDrafts).all();
      const fresh: { line: (typeof lines)[number]; productId: number | null }[] = [];
      for (const line of lines) {
        const exists = db
          .select({ id: schema.orders.id })
          .from(schema.orders)
          .where(and(eq(schema.orders.orderId, line.orderId), eq(schema.orders.lineItemId, line.lineItemId)))
          .get();
        if (exists) {
          // キャンセルされたら記録だけ直す
          if (line.cancelled) db.update(schema.orders).set({ cancelled: true }).where(eq(schema.orders.id, exists.id)).run();
          continue;
        }
        const productId = matchOrderToProduct(line, drafts);
        db.insert(schema.orders)
          .values({
            productId,
            orderId: line.orderId,
            lineItemId: line.lineItemId,
            legacyItemId: line.legacyItemId,
            sku: line.sku,
            title: line.title.slice(0, 300),
            quantity: line.quantity,
            totalUsd: line.totalUsd,
            buyerUsername: line.buyerUsername,
            orderedAt: line.createdAt,
            cancelled: line.cancelled,
            createdAt: new Date().toISOString(),
          })
          .run();
        if (line.cancelled) continue;
        fresh.push({ line, productId });
        if (productId) {
          setStatus(productId, "sold", "sales", `eBay 注文 ${line.orderId}`);
          setStatus(productId, "awaiting_purchase", "sales", "仕入れ（購入）を待っています");
          db.insert(schema.alerts)
            .values({ productId, type: "sold", message: `売れました：${line.title.slice(0, 100)}（$${line.totalUsd.toFixed(2)}）`, createdAt: new Date().toISOString() })
            .run();
        }
      }
      result.newOrders = fresh.length;
      if (fresh.length) {
        const offers = db.select({ productId: schema.sourceOffers.productId, url: schema.sourceOffers.url }).from(schema.sourceOffers).all();
        const msg = soldMessage(
          fresh.map(({ line, productId }) => ({ ...line, supplierUrl: offers.find((o) => o.productId === productId)?.url ?? null, matched: productId !== null })),
        );
        const { notifyAll } = await import("./notify");
        const n = await notifyAll(msg.subject, msg.text);
        result.notified = n.sent;
        result.errors.push(...n.errors);
        if (!n.sent.length && !n.errors.length) result.errors.push("通知先が未設定のため、画面にだけ表示しました（設定 → 通知）");
        const at = new Date().toISOString();
        for (const { line } of fresh)
          db.update(schema.orders)
            .set({ notifiedAt: n.sent.length ? at : null, notifyResult: [...n.sent, ...n.errors].join(" / ") || "通知先なし" })
            .where(and(eq(schema.orders.orderId, line.orderId), eq(schema.orders.lineItemId, line.lineItemId)))
            .run();
      }
      // 確認できたときだけ時刻を進める（失敗したら次回に同じ期間をもう一度見る）
      db.update(schema.settings).set({ salesLastCheckAt: startedAt.toISOString() }).where(eq(schema.settings.id, 1)).run();
    } catch (e) {
      result.errors.push(e instanceof Error ? e.message : "注文を確認できませんでした");
    }
    return result;
  } finally {
    db.update(schema.settings)
      .set({ salesLastResult: JSON.stringify({ ...result, trigger, at: startedAt.toISOString() }) })
      .where(eq(schema.settings.id, 1))
      .run();
    g.__salesRunning = false;
  }
}

export function recentOrders(limit = 50) {
  return db.select().from(schema.orders).orderBy(desc(schema.orders.orderedAt)).limit(limit).all();
}
