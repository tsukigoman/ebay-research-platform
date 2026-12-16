/** 売れ行きチェックの決まったルール（API・DB を使わない純粋な処理） */

/** 前回の確認時刻から10分さかのぼって確認する（取りこぼし防止）。初回は24時間前から */
export function salesCheckSince(lastCheckAt: string | null, now: Date): string {
  const last = lastCheckAt ? new Date(lastCheckAt).getTime() : NaN;
  const from = Number.isFinite(last) ? last - 10 * 60_000 : now.getTime() - 24 * 3_600_000;
  return new Date(from).toISOString();
}

/** 注文がどの商品か：このアプリで出品した SKU（JP-番号）か、出品番号で探す */
export function matchOrderToProduct(
  line: { sku: string | null; legacyItemId: string | null },
  drafts: { productId: number; sku: string; listingId: string | null }[],
): number | null {
  const bySku = line.sku ? drafts.find((d) => d.sku === line.sku) : undefined;
  if (bySku) return bySku.productId;
  const byListing = line.legacyItemId ? drafts.find((d) => d.listingId === line.legacyItemId) : undefined;
  return byListing?.productId ?? null;
}

export function soldMessage(
  lines: { orderId: string; title: string; quantity: number; totalUsd: number; supplierUrl: string | null; matched: boolean }[],
): { subject: string; text: string } {
  const subject = lines.length === 1 ? `【eBay】売れました：${lines[0].title.slice(0, 60)}` : `【eBay】${lines.length}件売れました`;
  const text = lines
    .map((l) =>
      [
        `■ ${l.title}`,
        `  数量 ${l.quantity} ／ $${l.totalUsd.toFixed(2)}`,
        `  注文：https://www.ebay.com/mesh/ord/details?orderid=${encodeURIComponent(l.orderId)}`,
        l.supplierUrl ? `  仕入れ先：${l.supplierUrl}` : l.matched ? "  仕入れ先：未登録" : "  ※このアプリ以外から出品した商品です",
      ].join("\n"),
    )
    .join("\n\n")
    .concat("\n\n仕入れ先の在庫と価格を確認して、購入してください（購入は自動では行いません）。\nアプリの「仕入れ」画面：http://127.0.0.1:3000/purchase");
  return { subject, text };
}
