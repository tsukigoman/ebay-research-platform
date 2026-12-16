/**
 * 「eBay にも同じ商品があった」商品だけを選び出す（API を呼ばない純粋な処理）
 *
 * 選ぶ条件
 *   - eBay で JAN か型番が一致する出品が見つかった商品（キーワード全体の相場・手入力は対象外）
 *   - AI 二重チェックで「別商品の可能性」と判定されたものは除く
 *   - AI が「同じ商品」と判定したものは最優先
 * 並び順：AI「同じ商品」→ 信頼度の高い順 → 純利益の大きい順
 */
import type { ResearchRow } from "./research";

const CONF_RANK = { high: 0, mid: 1, low: 2, none: 3 } as const;

export function isSameProductFound(r: ResearchRow): boolean {
  if (r.match.basisUsd == null) return false;
  if (r.ai?.verdict === "different") return false;
  if (r.ai?.verdict === "same") return true;
  return r.match.method === "jan" || r.match.method === "model";
}

export function pickSameProducts(rows: ResearchRow[]): ResearchRow[] {
  return rows
    .filter(isSameProductFound)
    .sort(
      (a, b) =>
        Number(b.ai?.verdict === "same") - Number(a.ai?.verdict === "same") ||
        CONF_RANK[a.match.confidence] - CONF_RANK[b.match.confidence] ||
        (b.result.profitJpy ?? -Infinity) - (a.result.profitJpy ?? -Infinity),
    );
}
