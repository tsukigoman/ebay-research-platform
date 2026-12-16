/** 仕入れの準備の決まったルール（API・DB を使わない純粋な処理） */

/** URL を比べるために、? 以降・末尾の / を取り、小文字にする */
export function normalizeUrl(u: string | null | undefined): string {
  if (!u) return "";
  try {
    const x = new URL(u);
    return `${x.hostname.replace(/^www\./, "")}${x.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return u.split("?")[0].replace(/\/+$/, "").toLowerCase();
  }
}

export type OfferLike = { url: string; priceJpy: number; inStock: boolean; title: string; shop: string | null; platform: string; shippingJpy: number | null };

/** 検索結果から、保存してある仕入れ先と同じページを探す */
export function findSameOffer<T extends OfferLike>(hits: T[], savedUrl: string | null): T | null {
  const key = normalizeUrl(savedUrl);
  if (!key) return null;
  return hits.find((h) => normalizeUrl(h.url) === key) ?? null;
}

/** 代わりの仕入れ先（在庫あり・送料込みの安い順・最大5件）。送料が分からないものは概算送料を足して比べる */
export function alternatives<T extends OfferLike>(hits: T[], savedUrl: string | null, estimatedShippingJpy: number): (T & { totalJpy: number })[] {
  const key = normalizeUrl(savedUrl);
  return hits
    .filter((h) => h.inStock && normalizeUrl(h.url) !== key)
    .map((h) => ({ ...h, totalJpy: h.priceJpy + (h.shippingJpy ?? estimatedShippingJpy) }))
    .sort((a, b) => a.totalJpy - b.totalJpy)
    .slice(0, 5);
}

export type RecheckVerdict = "ok" | "price_up" | "out_of_stock" | "not_found" | "unprofitable";

export function recheckVerdict(o: { found: boolean; inStock: boolean; oldPrice: number; newPrice: number; profitJpy: number | null }): RecheckVerdict {
  if (!o.found) return "not_found";
  if (!o.inStock) return "out_of_stock";
  if (o.profitJpy !== null && o.profitJpy < 0) return "unprofitable";
  if (o.newPrice > o.oldPrice) return "price_up";
  return "ok";
}

export const VERDICT_TEXT: Record<RecheckVerdict, string> = {
  ok: "在庫あり・価格は変わっていません",
  price_up: "値上がりしています（利益を確認してください）",
  out_of_stock: "在庫切れです。代わりの仕入れ先を確認してください",
  not_found: "API で見つかりませんでした（在庫切れか販売終了の可能性）。ページを開いて確認してください",
  unprofitable: "今の価格だと赤字です",
};
