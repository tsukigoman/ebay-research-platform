/**
 * 日本発の売れ筋ベスト20（画面からも使う純粋な関数とジャンルの定義）
 *
 * 1. ジャンルごとに eBay（US）で「日本から発送」の出品を検索（Browse API・公式）
 * 2. 出品の詳細（getItem）で「その出品でこれまでに売れた数」と「出品日」を取り、ひと月あたりの販売ペースを出す
 * 3. 販売ペースの速い順に、全ジャンル合わせて並べる
 * 4. 上から順に、JAN・型番（なければ AI が作った日本語の検索語）で楽天・Yahoo! の仕入れ値を探し、純利益と仕入れ判断（100点満点）を出す
 *    仕入れ先が見つからない（点数を付けられない）商品は外し、次の順位から補充して20件そろえる（最大60件まで調べる）
 * 5. AI のチェック（JAN 完全一致なら不要）で、別の商品の取り違えを防ぐ
 * eBay の画面を自動で読み取る（スクレイピング）のは規約違反なので行わない。
 */
import { buyScore, type BuyScore, type Cond } from "./buy-score";
import type { MatchConfidence } from "./matching";

export type Genre = {
  id: string;
  label: string;
  /** eBay の検索語（英語） */
  query: string;
  /** eBay のカテゴリ ID（あれば使う。合わなければ検索語だけで探し直す） */
  categoryIds?: string;
};

/** 日本から売れやすいジャンル（よく売れる順ではなく、画面に並べる順） */
export const GENRES: Genre[] = [
  { id: "tcg", label: "トレカ", query: "japanese", categoryIds: "2536" },
  { id: "figure", label: "フィギュア", query: "japan figure", categoryIds: "246" },
  { id: "anime", label: "アニメグッズ", query: "anime japan limited" },
  { id: "plamodel", label: "プラモデル・ガンプラ", query: "bandai gunpla model kit" },
  { id: "game", label: "ゲーム", query: "japan", categoryIds: "1249" },
  { id: "camera", label: "カメラ・レンズ", query: "japan", categoryIds: "625" },
  { id: "watch", label: "腕時計", query: "japan", categoryIds: "31387" },
  { id: "fishing", label: "釣り具", query: "japan", categoryIds: "1492" },
  { id: "music", label: "楽器・音楽", query: "japan", categoryIds: "619" },
  { id: "kitchen", label: "包丁・キッチン", query: "japanese knife" },
  { id: "beauty", label: "コスメ・美容", query: "japan", categoryIds: "26395" },
];

export const GENRE_LABEL: Record<string, string> = Object.fromEntries(GENRES.map((g) => [g.id, g.label]));

/** ベスト何件まで（仕入れ先が見つかって点数を付けられた商品だけで数える） */
export const BEST_COUNT = 20;
/** 仕入れ先を探す商品は、売れるペースの上位から最大何件まで（楽天・Yahoo! の API を使いすぎないため） */
export const MAX_EXAMINE = 60;
/** 1ジャンルで売れた数を調べる出品数（eBay API の回数を使いすぎないため） */
export const DETAIL_PER_GENRE = 25;

/** 国内の仕入れ先の候補（いちばん安いもの） */
export type BestsellerSource = {
  platform: "rakuten" | "yahoo";
  title: string;
  priceJpy: number;
  shippingJpy: number;
  shippingEstimated: boolean;
  url: string;
  imageUrl: string | null;
  shop: string | null;
  inStock: boolean;
};

export type BestsellerItem = {
  itemId: string;
  genre: string;
  title: string;
  url: string;
  imageUrl: string | null;
  /** 販売価格（USD）と送料（USD） */
  priceUsd: number;
  shippingUsd: number;
  condition: Cond;
  seller: string | null;
  /** その出品でこれまでに売れた数と、出品してからの日数 */
  soldQuantity: number;
  listedDays: number;
  /** ひと月あたりに売れた数 */
  perMonth: number;
  gtin: string | null;
  mpn: string | null;
  brand: string | null;
  /** 国内で探した語と方法 */
  jpQuery: string | null;
  matchMethod: "jan" | "model" | "ai" | "none";
  matchConfidence: MatchConfidence;
  source: BestsellerSource | null;
  /** AI の判定。AI でチェックしていなければ null（古い保存データにはない） */
  ai?: {
    verdict: "same" | "different" | "unsure" | "error";
    reason: string;
    /** AI を使った回数（0 = JAN 完全一致で AI なし、1 = AI で確認） */
    checks?: number;
  } | null;
  /** AI が「同じ商品とは言えない」とした、いちばん安い候補（参考に画面に出す） */
  rejectedSource?: BestsellerSource | null;
  /** 同じ商品（JAN・型番）の eBay の出品数（分からなければ null） */
  competitorCount: number | null;
  /** 利益計算の結果（仕入れ先が見つからなければ null） */
  profitJpy: number | null;
  marginPct: number | null;
  revenueJpy: number | null;
  breakEvenPriceUsd: number | null;
};

export type BestsellerRun = {
  ranAt: string;
  condition: "new" | "used" | "any";
  genres: string[];
  items: BestsellerItem[];
  /** 調べた出品の数（売れた数が分かったもの） */
  checked: number;
  errors: string[];
  weightG: number;
  /** AI の二重チェックをした件数（古い保存データにはない） */
  aiChecked?: number;
  /** 仕入れ先を探した商品の数（古い保存データにはない） */
  examined?: number;
  /** AI を呼んだ回数（料金の目安。古い保存データにはない） */
  aiCalls?: number;
};

/** eBay の商品状態の文字から新品・中古 */
export function condFrom(text: string | null | undefined): Cond {
  return text && /used|pre-owned|refurbished/i.test(text) ? "used" : "new";
}

/** 日本の JAN（45 / 49 で始まる13桁）か、8〜14桁の GTIN だけを使う */
export function usableGtin(v: string | null | undefined): string | null {
  if (!v) return null;
  const d = v.replace(/[\s-]/g, "");
  return /^\d{8,14}$/.test(d) ? d : null;
}

/**
 * 型番として国内検索に使えるか（英字と数字の両方を含み、4文字以上）。
 * 「Nintendo Switch 2」「PlayStation 5」のような商品名・シリーズ名は、本体・ソフト・周辺機器が
 * すべて当たってしまうので型番として使わない（普通の英単語が入っているものは除く）
 */
export function usableModel(v: string | null | undefined): string | null {
  if (!v) return null;
  const t = v.trim();
  if (!(t.length >= 4 && t.length <= 30 && /[A-Za-z]/.test(t) && /\d/.test(t))) return null;
  const words = t.split(/\s+/);
  if (words.length > 2) return null;
  if (words.length === 2 && words.some((w) => /^[A-Za-z]{4,}$/.test(w))) return null;
  return t;
}

/** タイトルを比べて、ほぼ同じ商品の重複（同じセラーの色違いなど）をまとめるためのキー */
export function dedupeKey(i: Pick<BestsellerItem, "gtin" | "mpn" | "title">): string {
  if (usableGtin(i.gtin)) return `g:${usableGtin(i.gtin)}`;
  if (usableModel(i.mpn)) return `m:${usableModel(i.mpn)!.toLowerCase()}`;
  return `t:${i.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 60)}`;
}

/** 販売ペースの速い順に並べ、同じ商品は1件にまとめて上位 n 件 */
export function rankBestsellers<T extends Pick<BestsellerItem, "gtin" | "mpn" | "title" | "perMonth" | "soldQuantity">>(
  items: T[],
  n = BEST_COUNT,
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  const sorted = [...items]
    .filter((i) => i.soldQuantity > 0 && Number.isFinite(i.perMonth))
    .sort((a, b) => b.perMonth - a.perMonth || b.soldQuantity - a.soldQuantity);
  for (const i of sorted) {
    const k = dedupeKey(i);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(i);
    if (out.length >= n) break;
  }
  return out;
}

export type ScoreSettings = { targetMinProfit: number; targetMinMargin: number };

/** 売れ筋の1件に、リサーチ画面と同じ仕入れ判断（100点満点）をつける */
export function scoreBestseller(i: BestsellerItem, s: ScoreSettings): BuyScore {
  const basisUsd = i.priceUsd + i.shippingUsd;
  return buyScore({
    profitJpy: i.source ? i.profitJpy : null,
    marginPct: i.marginPct,
    basisUsd,
    revenueJpy: i.revenueJpy,
    breakEvenPriceUsd: i.breakEvenPriceUsd,
    itemCondition: i.condition,
    // 売れた実績は「この出品が出品してから売れた数」。平均価格はこの出品の価格
    sold: {
      periodDays: Math.max(1, i.listedDays),
      soldCount: i.soldQuantity,
      avgPriceUsd: i.priceUsd,
      avgShippingUsd: i.shippingUsd,
      condition: i.condition,
      activeCount: null,
      source: "api",
    },
    competitorCount: i.competitorCount,
    aiVerdict: i.ai?.verdict ?? null,
    inStock: i.source?.inStock ?? true,
    matchConfidence: i.matchConfidence,
    targetMinProfit: s.targetMinProfit,
    targetMinMargin: s.targetMinMargin,
  });
}

/** 在庫ありの候補だけを、送料込みで安い順に */
export function sortSources<T>(list: T[], get: (t: T) => BestsellerSource): T[] {
  return list
    .filter((t) => get(t).inStock && get(t).priceJpy > 0)
    .sort((a, b) => get(a).priceJpy + get(a).shippingJpy - (get(b).priceJpy + get(b).shippingJpy));
}

/** 仕入れ先の候補から、在庫ありで送料込みがいちばん安いもの */
export function cheapestSource(list: BestsellerSource[]): BestsellerSource | null {
  return (
    [...list]
      .filter((s) => s.inStock && s.priceJpy > 0)
      .sort((a, b) => a.priceJpy + a.shippingJpy - (b.priceJpy + b.shippingJpy))[0] ?? null
  );
}
