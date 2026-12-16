/**
 * eBay の「過去に売れた実績」まわりの計算とリンク（画面からも使う純粋な関数だけ）
 *
 * 取れるデータは3段階：
 * 1. Marketplace Insights API（eBay の承認が必要）… 直近90日に売れた日・価格・数
 * 2. Browse API の出品詳細（承認不要）… いま出品中のものが「これまでに何個売れたか」と出品日
 * 3. リンク … eBay の Sold 検索、Seller Hub の Product Research（旧 Terapeak・最大3年分）
 * eBay の画面を自動で読み取る（スクレイピング）のは規約違反なので行わない。
 */
import type { EbayItemSales, EbaySale } from "./integrations/ebay";

export type SalesInsights =
  | { status: "ok"; total: number; sales: EbaySale[] }
  | { status: "not_approved" }
  | { status: "error"; message: string };

export type SalesHistory = {
  query: string;
  insights: SalesInsights;
  items: EbayItemSales[];
  errors: string[];
};

const cond = (c: "new" | "used" | "any" | undefined) => (c === "new" ? "&LH_ItemCondition=1000" : c === "used" ? "&LH_ItemCondition=3000" : "");

/** eBay の検索画面（売れたもの・新しい順） */
export function soldSearchUrl(query: string, condition?: "new" | "used" | "any") {
  return `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(query)}&LH_Sold=1&LH_Complete=1&_sop=13${cond(condition)}`;
}

/** Seller Hub の Product Research（旧 Terapeak）。eBay セラーなら無料、直近1年の売れた件数・価格・日付が見られる */
export function productResearchUrl(query: string) {
  return `https://www.ebay.com/sh/research?marketplace=EBAY-US&keywords=${encodeURIComponent(query)}&dayRange=365&tabName=SOLD`;
}

const DAY = 86_400_000;

/** 出品してからの日数と、ひと月あたりに売れた数 */
export function salesPace(item: Pick<EbayItemSales, "soldQuantity" | "listedAt">, now = Date.now()) {
  if (item.soldQuantity === null || !item.listedAt) return null;
  const listed = Date.parse(item.listedAt);
  if (!Number.isFinite(listed)) return null;
  const days = Math.max(1, Math.round((now - listed) / DAY));
  return { days, perMonth: (item.soldQuantity / days) * 30 };
}

/** 売れた履歴のまとめ（件数・中央値・最安〜最高・最後に売れた日・ひと月あたり） */
export function summarizeSales(sales: EbaySale[], now = Date.now()) {
  const prices = sales.map((s) => s.priceUsd).filter((p): p is number => p !== null).sort((a, b) => a - b);
  const sold = sales.reduce((n, s) => n + (s.quantity ?? 1), 0);
  const recent30 = sales
    .filter((s) => s.soldAt && now - Date.parse(s.soldAt) <= 30 * DAY)
    .reduce((n, s) => n + (s.quantity ?? 1), 0);
  const mid = prices.length ? (prices.length % 2 ? prices[(prices.length - 1) / 2] : (prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2) : null;
  const latest = sales.map((s) => s.soldAt).filter((d): d is string => !!d).sort().at(-1) ?? null;
  return {
    sold,
    recent30,
    median: mid,
    min: prices[0] ?? null,
    max: prices.at(-1) ?? null,
    latest,
  };
}

/** 「2026/12/16（3日前）」の形にする */
export function dateWithAgo(iso: string | null, now = Date.now()) {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "—";
  const d = new Date(t);
  const ymd = `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
  const days = Math.floor((now - t) / DAY);
  const ago = days <= 0 ? "今日" : days < 60 ? `${days}日前` : days < 730 ? `約${Math.round(days / 30)}か月前` : `約${Math.round(days / 365)}年前`;
  return `${ymd}（${ago}）`;
}
