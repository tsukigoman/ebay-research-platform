/**
 * 2人の AI（調査員と検証役）の判定を合わせる（API を呼ばない純粋な処理）
 *
 * - 2人とも「同じ」と言った候補だけを「同じ」とする
 * - どちらか1人でも「別の商品」と言えば「別の商品」（取り違えを出さないことを優先）
 * - それ以外（片方が「分からない」、同じと見た候補が食い違う）は「分からない」
 */
export type Verdict = "same" | "different" | "unsure" | "error";

export type AiReview = {
  /** 調査員（1人目）か検証役（2人目） */
  role: "investigator" | "auditor";
  verdict: Verdict;
  reason: string;
  sameIndices: number[];
};

export type AiVerdict = {
  verdict: Verdict;
  /** 判定の理由（日本語） */
  reason: string;
  /** 2人とも同じ商品と判定した候補の番号（0始まり） */
  sameIndices: number[];
  /** 2人それぞれの判定（古い保存データにはない） */
  reviews?: AiReview[];
};

export const ROLE_LABEL: Record<AiReview["role"], string> = { investigator: "調査員", auditor: "検証役" };

const VERDICT_LABEL: Record<Verdict, string> = { same: "同じ", different: "別の商品", unsure: "判断できない", error: "エラー" };

const line = (r: AiReview) => `${ROLE_LABEL[r.role]}「${VERDICT_LABEL[r.verdict]}」${r.reason ? `：${r.reason}` : ""}`;

export function combineReviews(a: AiReview, b: AiReview): AiVerdict {
  const reviews = [a, b];
  const err = reviews.find((r) => r.verdict === "error");
  if (err) return { verdict: "error", reason: err.reason, sameIndices: [], reviews };
  const both = `${line(a)}／${line(b)}`;
  if (a.verdict === "same" && b.verdict === "same") {
    const inter = a.sameIndices.filter((i) => b.sameIndices.includes(i));
    if (inter.length) return { verdict: "same", reason: both, sameIndices: inter, reviews };
    return { verdict: "unsure", reason: `2人が同じと見た候補が食い違いました。${both}`, sameIndices: [], reviews };
  }
  if (a.verdict === "different" || b.verdict === "different") {
    const split = a.verdict !== b.verdict ? "意見が分かれたため、取り違えを避けて別の商品として扱います。" : "";
    return { verdict: "different", reason: `${split}${both}`, sameIndices: [], reviews };
  }
  return { verdict: "unsure", reason: both, sameIndices: [], reviews };
}
