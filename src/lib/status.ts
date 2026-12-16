/**
 * 商品の状態（ステータス）と、状態を進める順番。
 * 各担当は自分の受け持つ状態の商品だけを処理し、次の状態へ進める。
 *
 *   候補 →(検証)→ 検証済 →(利益計算)→ 利益OK →(人が出品OK)→ 出品中 → 売れた
 *     → 仕入れ待ち →(人が購入ボタン)→ 仕入れ済 → 入荷 → 発送済
 *
 * 人が必ず確認する場所：「出品OK」と「購入ボタン」
 */
export const PRODUCT_STATUSES = [
  "candidate",
  "verified",
  "profit_ok",
  "listed",
  "sold",
  "awaiting_purchase",
  "purchased",
  "received",
  "shipped",
  "excluded",
] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const STATUS_LABEL: Record<ProductStatus, string> = {
  candidate: "候補",
  verified: "検証済",
  profit_ok: "利益OK",
  listed: "出品中",
  sold: "売れた",
  awaiting_purchase: "仕入れ待ち",
  purchased: "仕入れ済",
  received: "入荷",
  shipped: "発送済",
  excluded: "除外",
};

/** 流れの順番（除外を除く） */
export const STATUS_FLOW: ProductStatus[] = PRODUCT_STATUSES.filter((s) => s !== "excluded");

/** その状態の商品を受け持つ担当（まだ作っていない担当は null） */
export const STATUS_OWNER: Record<ProductStatus, string | null> = {
  candidate: "検証（同じ商品か）",
  verified: "利益計算",
  profit_ok: "あなた（出品OKを押す）",
  listed: "売れ行きチェック（売れたら通知）",
  sold: "売れ行きチェック",
  awaiting_purchase: "あなた（購入ボタンを押す）",
  purchased: null,
  received: null,
  shipped: null,
  excluded: null,
};

export type StatusActor = "research" | "verify" | "profit" | "sales" | "user";
export const ACTOR_LABEL: Record<StatusActor, string> = {
  research: "リサーチ",
  verify: "検証",
  profit: "利益計算",
  sales: "売れ行きチェック",
  user: "手動",
};

export function isProductStatus(v: unknown): v is ProductStatus {
  return typeof v === "string" && (PRODUCT_STATUSES as readonly string[]).includes(v);
}

/**
 * 自動の担当が状態を変えてよいか。人の確認が必要な所（出品・購入）は自動では進めない。
 * 手動（user）はどの状態にも変えられる。
 */
export function canTransition(from: ProductStatus, to: ProductStatus, actor: StatusActor): boolean {
  if (from === to) return false;
  if (actor === "user") return true;
  if (actor === "verify") return from === "candidate" && (to === "verified" || to === "excluded");
  if (actor === "profit")
    return (from === "verified" && to === "profit_ok") || (from === "profit_ok" && to === "verified");
  if (actor === "research") return to === "candidate";
  // 売れ行きチェック：出品中 → 売れた → 仕入れ待ち（購入はしない）
  if (actor === "sales")
    return (from === "listed" && to === "sold") || (from === "sold" && to === "awaiting_purchase");
  return false;
}
