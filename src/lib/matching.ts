/**
 * 国内の商品と eBay の出品を「同じ商品か」で照合するための補助関数（API を呼ばない純粋な処理）
 *
 * 照合の優先順位
 *   1. JAN コード（13桁）… eBay の出品の商品仕様（EAN/UPC）に入っていることが多い → 信頼度「高」
 *   2. 型番（英字と数字を含む語。例：SV2a、WH-1000XM5）… 出品タイトルに同じ型番があるものだけ使う → 「中」
 *   3. 英語キーワード全体の相場 … 別の商品が混ざりやすい → 「低」
 */
import type { EbayListing } from "./integrations/ebay";
import { quantile } from "./integrations/ebay";

export type MatchMethod = "jan" | "model" | "keyword" | "manual" | "none";
export type MatchConfidence = "high" | "mid" | "low" | "none";

export const MATCH_LABEL: Record<MatchMethod, string> = {
  jan: "JAN一致",
  model: "型番一致",
  keyword: "キーワード相場",
  manual: "手入力",
  none: "見つからず",
};

export const CONFIDENCE_LABEL: Record<MatchConfidence, string> = {
  high: "高",
  mid: "中",
  low: "低",
  none: "—",
};

const norm = (s: string) => s.normalize("NFKC").toUpperCase();

/** 日本の JAN（45/49 始まり）や一般的な EAN-13 / UPC-12 として妥当か（チェックディジットも確認） */
export function isValidGtin(code: string): boolean {
  const c = code.replace(/\D/g, "");
  if (c.length !== 13 && c.length !== 12 && c.length !== 8) return false;
  const digits = c.split("").map(Number);
  const check = digits.pop()!;
  const sum = digits
    .reverse()
    .reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

// 型番ではない「数字＋単位」の語（容量・枚数・年など）
const UNIT = /^\d+(?:\.\d+)?(?:ML|L|G|KG|MG|CM|MM|M|GB|TB|MB|W|V|MAH|PCS|P|个|枚|個|本|袋|箱|弾|年|月|日|セット|入り?|種|色|号|インチ|INCH|K|X)$/;
const NOISE = new Set(["BOX", "SET", "NEW", "USED", "JAPAN", "JAPANESE", "PSA10", "PSA9", "BGS10"]);

/** 商品名から型番らしい語を取り出す（長い順）。英字と数字の両方を含み、4〜24文字のもの */
export function extractModelNumbers(title: string): string[] {
  const tokens = norm(title)
    .replace(/[【】［］\[\]()（）「」『』〈〉《》{}<>/／|｜,、。:：;；!！?？★☆♪"'`“”‘’+＋※・]/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^[-_.]+|[-_.]+$/g, ""))
    .filter(Boolean);
  const out = new Set<string>();
  for (const t of tokens) {
    if (t.length < 4 || t.length > 24) continue;
    if (!/[A-Z]/.test(t) || !/\d/.test(t)) continue;
    if (!/^[A-Z0-9][A-Z0-9\-_.]*$/.test(t)) continue;
    if (UNIT.test(t) || NOISE.has(t)) continue;
    out.add(t);
  }
  return [...out].sort((a, b) => b.length - a.length);
}

/** 商品名に JAN らしい13桁が書かれていれば取り出す */
export function findJanInText(text: string): string | null {
  const m = norm(text).match(/(?<!\d)(4[59]\d{11})(?!\d)/);
  return m && isValidGtin(m[1]) ? m[1] : null;
}

const squash = (s: string) => norm(s).replace(/[\s\-_.]/g, "");

/** 出品タイトルに型番がそのまま含まれるか（ハイフン・空白の違いは無視） */
export function titleHasModel(listingTitle: string, model: string): boolean {
  return squash(listingTitle).includes(squash(model));
}

export type MarketStats = {
  basisUsd: number | null;
  p25: number | null;
  median: number | null;
  count: number;
};

/** 出品（送料込み）から相場を出す。basis = p25（安い方から25%）か median */
export function marketFrom(listings: EbayListing[], basis: "p25" | "median"): MarketStats {
  const totals = listings.map((l) => l.priceUsd + (l.shippingUsd ?? 0)).filter((v) => v > 0);
  const p25 = quantile(totals, 0.25);
  const median = quantile(totals, 0.5);
  const b = basis === "median" ? median : p25;
  return {
    basisUsd: b === null ? null : Math.round(b * 100) / 100,
    p25,
    median,
    count: totals.length,
  };
}
