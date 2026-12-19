/** AI 調査員で選べる Claude のモデル（画面とサーバーの両方で使う） */
export const AI_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5（いちばん正確・1件 約2円）", yenPerCheck: 2 },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5（バランス・1件 約1円）", yenPerCheck: 1 },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5（安い・1件 約0.1円）", yenPerCheck: 0.1 },
] as const;
export type AiModelId = (typeof AI_MODELS)[number]["id"];
export const DEFAULT_AI_MODEL: AiModelId = "claude-opus-5-5";

/**
 * 「同じ商品か」の判定（AI の二重チェック）に使うモデル。
 * 件数が多いので、料金がいちばん安い Haiku に決めている（1回 約0.1円）。
 * 上で選ぶモデルは、英語の出品文づくりに使う
 */
export const VERIFY_MODEL: AiModelId = "claude-haiku-5-5";
export const VERIFY_YEN_PER_CALL = 0.1;
