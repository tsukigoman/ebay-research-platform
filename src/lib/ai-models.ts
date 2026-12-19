/** AI 調査員で選べる Claude のモデル（画面とサーバーの両方で使う）。
 * 料金は「調査員」と「検証役」の2人で1件を確認したときの目安 */
export const AI_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5（いちばん正確・1件 約4円）", yenPerCheck: 4 },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5（バランス・1件 約2円）", yenPerCheck: 2 },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5（安い・1件 約0.2円）", yenPerCheck: 0.2 },
] as const;
export type AiModelId = (typeof AI_MODELS)[number]["id"];
export const DEFAULT_AI_MODEL: AiModelId = "claude-opus-5-5";
