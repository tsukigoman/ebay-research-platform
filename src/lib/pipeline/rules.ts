/**
 * 検証・利益計算の「決まったルール」部分（API も DB も使わない純粋な処理。テストしやすくするため分けている）
 */
import type { ProductStatus } from "../status";

export type Verdict = "same" | "different" | "unsure";
export type VerifyMethod = "jan" | "ai" | "manual" | "rule";

export type VerifyInput = {
  matchMethod: string | null;
  jan: string | null;
  ebayQuery: string | null;
  /** これまでの検証結果（新しい順） */
  history: { verdict: Verdict; method: VerifyMethod }[];
};

/**
 * AI を使わずに決められるか。
 * - 人が確認した結果があれば、それに従う
 * - リサーチ時の AI が「同じ商品」と判定済みなら合格
 * - JAN コードで eBay の出品と一致していれば合格
 * - それ以外は AI か人の確認が必要（null）
 */
export function decideWithoutAi(p: VerifyInput): { verdict: Verdict; method: VerifyMethod; reason: string } | null {
  const manual = p.history.find((h) => h.method === "manual");
  if (manual) return { verdict: manual.verdict, method: "manual", reason: "人が確認した結果に従いました" };
  const latest = p.history[0];
  if (latest?.method === "ai" && latest.verdict === "same")
    return { verdict: "same", method: "ai", reason: "リサーチ時に AI が同じ商品と判定済み" };
  if (p.matchMethod === "jan" && p.jan)
    return { verdict: "same", method: "jan", reason: `JAN コード ${p.jan} で eBay の出品と一致` };
  return null;
}

/** AI にまだ確認させていない商品か（同じ商品を何度も AI に聞いて料金がかさむのを防ぐ） */
export function needsAi(p: VerifyInput): boolean {
  return !!p.ebayQuery && !p.history.some((h) => h.method === "ai" || h.method === "rule");
}

/** 検証結果から次の状態を決める（unsure なら候補のまま） */
export function statusAfterVerify(v: Verdict): ProductStatus | null {
  if (v === "same") return "verified";
  if (v === "different") return "excluded";
  return null;
}

export type ProfitJudgeInput = {
  profitJpy: number | null;
  marginPct: number | null;
  inStock: boolean;
  shippingOutOfRange: boolean;
  priceUsd: number;
  sourcePriceJpy: number;
  minProfit: number;
  minMargin: number;
};

/** 利益の基準（純利益◯円以上・利益率◯%以上・仕入れ先に在庫あり）を満たすか */
export function judgeProfit(i: ProfitJudgeInput): { passed: boolean; reason: string } {
  if (!(i.priceUsd > 0)) return { passed: false, reason: "eBay の販売価格が入っていません" };
  if (!(i.sourcePriceJpy > 0)) return { passed: false, reason: "仕入れ価格が入っていません" };
  if (i.shippingOutOfRange || i.profitJpy === null || i.marginPct === null)
    return { passed: false, reason: "重さが送料表の範囲外のため計算できません" };
  if (!i.inStock) return { passed: false, reason: "仕入れ先が在庫切れです" };
  const fmt = (n: number) => `${Math.round(n).toLocaleString("ja-JP")}円`;
  if (i.profitJpy < i.minProfit)
    return { passed: false, reason: `純利益 ${fmt(i.profitJpy)} が基準 ${fmt(i.minProfit)} 未満` };
  if (i.marginPct < i.minMargin)
    return { passed: false, reason: `利益率 ${i.marginPct}% が基準 ${i.minMargin}% 未満` };
  return { passed: true, reason: `純利益 ${fmt(i.profitJpy)}・利益率 ${i.marginPct}% で基準クリア` };
}

/** 前回の実行から間隔が過ぎたか（純粋な判定。テスト用に分けている） */
export function isDue(lastRunAt: string | null, intervalMin: number, nowMs = Date.now()): boolean {
  if (!lastRunAt) return true;
  const last = new Date(lastRunAt).getTime();
  if (!Number.isFinite(last)) return true;
  return nowMs - last >= Math.max(5, intervalMin) * 60_000;
}
