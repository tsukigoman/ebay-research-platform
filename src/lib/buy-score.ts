/**
 * 仕入れ判断（10段階）
 *
 * 無在庫販売で「eBay で売れたらすぐ国内で発注する」前提で、
 * - 純利益（必要経費をすべて引いた金額。過去の平均販売価格が出品価格より安ければ、安い方で計算し直す）
 * - 利益率
 * - 過去の売れ行き（ひと月あたりに売れた数）
 * - 競合（出品中の数 ÷ 月の販売数 ＝ 何か月分の在庫が並んでいるか）
 * - 新品・中古の区別や照合の確かさなどのリスク
 * を点数にして合計し、100点満点の点数で表す（10点ごとに区切った 1〜10 の段階も持つ）。
 * 赤字・在庫切れ・別商品の疑いなど、ひとつで「買わない」理由になるものは上限（キャップ）をかける。
 * 上限は段階で決め（例：売れ行き未入力は最大 7 ＝ 70点）、点数もその上限で抑える。
 */

export type Cond = "new" | "used";

/** 売れた実績（Product Research の数字の手入力、または eBay の API） */
export type SoldData = {
  /** 何日分の実績か（30 / 90 / 180 / 365 など） */
  periodDays: number;
  /** その期間に売れた数 */
  soldCount: number;
  /** 平均販売価格（USD・送料別） */
  avgPriceUsd: number | null;
  /** 平均送料（USD） */
  avgShippingUsd: number | null;
  /** どの状態で絞り込んだ数字か */
  condition: Cond | "any";
  /** いま出品中の数（Product Research の「販売中」タブなど） */
  activeCount: number | null;
  source: "manual" | "api" | "saved";
};

export type BuyScoreInput = {
  /** いまの計算での純利益（円）と利益率（%） */
  profitJpy: number | null;
  marginPct: number | null;
  /** いまの計算に使った eBay 価格（送料込み USD）と、そのときの売上（円） */
  basisUsd: number | null;
  revenueJpy: number | null;
  /** 損益分岐の販売価格（USD） */
  breakEvenPriceUsd: number | null;
  /** 仕入れる商品の状態 */
  itemCondition: Cond;
  sold: SoldData | null;
  /** 売れた実績がないときに使う競合の数（照合した出品数など） */
  competitorCount: number | null;
  inStock: boolean;
  damaged?: boolean;
  matchConfidence?: "high" | "mid" | "low" | "none" | null;
  aiVerdict?: "same" | "different" | "unsure" | "error" | null;
  /** 数量違い（10パック⇔BOX など）の疑い */
  quantityMismatch?: boolean;
  /** ルールで見つけた「別の商品かも」の理由（付属品・安すぎるなど） */
  mismatch?: string | null;
  targetMinProfit: number;
  targetMinMargin: number;
};

export type ScorePart = { key: string; label: string; points: number; max: number; note: string };

export type BuyScore = {
  /** 1〜10。利益が計算できないときは null */
  score: number | null;
  label: string;
  tone: "positive" | "accent" | "warning" | "negative" | "muted";
  /** 仕入れ判断の点数（100点満点・上限をかけた後） */
  points: number;
  /** 上限をかける前の合計点 */
  rawPoints: number;
  parts: ScorePart[];
  /** 上限をかけた理由 */
  caps: string[];
  /** 判断に使った純利益・利益率・販売価格 */
  expectedProfitJpy: number | null;
  expectedMarginPct: number | null;
  expectedPriceUsd: number | null;
  /** ひと月あたりに売れた数（分からなければ null） */
  perMonth: number | null;
};

/**
 * 出品の目安（点数の区切り）。70点以上が「出品してよい」ライン。
 * 売れ行きを入れていない商品は最大 69 点なので、出品OK にするには売れた実績の入力が必要。
 */
export const SCORE_GUIDE: { min: number; label: string; tone: BuyScore["tone"]; note: string }[] = [
  { min: 80, label: "今すぐ出品", tone: "positive", note: "利益も売れ行きも十分。出品して、売れたらすぐ発注" },
  { min: 70, label: "出品OK", tone: "positive", note: "出品してよい目安。仕入れ先の価格・在庫を確かめて出品" },
  { min: 60, label: "条件しだい", tone: "accent", note: "売れ行きを入れる・販売価格を見直す・1点だけ試す" },
  { min: 40, label: "見送り寄り", tone: "warning", note: "利益か売れ行きが足りない。値下がり・競合増で赤字になりやすい" },
  { min: 0, label: "見送り", tone: "negative", note: "出品しない" },
];
export const LISTING_LINE = 70;

export function guideFor(points: number) {
  return SCORE_GUIDE.find((g) => points >= g.min) ?? SCORE_GUIDE.at(-1)!;
}

/** 折れ線で点数をつける（x が小さい順の [x, 点] の並び） */
function curve(x: number, pts: [number, number][]) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    if (x <= x1) {
      const [x0, y0] = pts[i - 1];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return pts.at(-1)![1];
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const yenStr = (n: number) => `${n < 0 ? "−" : ""}¥${Math.abs(Math.round(n)).toLocaleString("ja-JP")}`;
const fmtPace = (n: number) => (n >= 10 ? String(Math.round(n)) : n.toFixed(1));

/** 期間の売れた数から、ひと月（30日）あたりの数 */
export function monthlyPace(s: Pick<SoldData, "periodDays" | "soldCount">) {
  if (!(s.periodDays > 0) || !(s.soldCount >= 0)) return null;
  return (s.soldCount / s.periodDays) * 30;
}

/**
 * 販売価格を変えたときの純利益。利益は販売価格にほぼ比例して増減するので、
 * いまの価格と損益分岐の価格の2点から計算する。
 */
export function profitAtPrice(
  priceUsd: number,
  basisUsd: number,
  profitJpy: number,
  breakEvenUsd: number | null,
): number {
  if (breakEvenUsd === null || Math.abs(basisUsd - breakEvenUsd) < 0.01) return profitJpy;
  return (profitJpy * (priceUsd - breakEvenUsd)) / (basisUsd - breakEvenUsd);
}

export function buyScore(i: BuyScoreInput): BuyScore {
  const parts: ScorePart[] = [];
  const caps: { max: number; reason: string; always?: boolean }[] = [];
  const cap = (max: number, reason: string, always = false) => caps.push({ max, reason, always });

  // ---- 1. 純利益（過去の平均販売価格が安ければそちらで計算し直す） ----
  let expectedPriceUsd = i.basisUsd;
  let profit = i.profitJpy;
  let margin = i.marginPct;
  let priceNote = "";
  const soldTotal =
    i.sold?.avgPriceUsd != null && i.sold.avgPriceUsd > 0 ? i.sold.avgPriceUsd + (i.sold.avgShippingUsd ?? 0) : null;
  if (profit !== null && i.basisUsd !== null && soldTotal !== null && soldTotal < i.basisUsd) {
    expectedPriceUsd = soldTotal;
    profit = profitAtPrice(soldTotal, i.basisUsd, profit, i.breakEvenPriceUsd);
    const revenue = i.revenueJpy !== null ? (i.revenueJpy * soldTotal) / i.basisUsd : null;
    margin = revenue ? (profit / revenue) * 100 : margin;
    priceNote = `過去の平均販売価格 $${soldTotal.toFixed(2)}（送料込み）が出品価格 $${i.basisUsd.toFixed(2)} より安いので、平均価格で売れた場合で計算`;
  } else if (soldTotal !== null && i.basisUsd !== null) {
    priceNote = `出品価格 $${i.basisUsd.toFixed(2)} は過去の平均 $${soldTotal.toFixed(2)} 以下なので、このまま計算`;
  }

  if (profit === null) {
    return {
      score: null,
      label: "計算できません",
      tone: "muted",
      points: 0,
      rawPoints: 0,
      parts: [],
      caps: ["送料表の範囲外か eBay の価格が取れていないため、純利益が計算できません"],
      expectedProfitJpy: null,
      expectedMarginPct: null,
      expectedPriceUsd,
      perMonth: null,
    };
  }

  const target = Math.max(1, i.targetMinProfit);
  const profitPts = profit <= 0 ? 0 : curve(profit, [[0, 0], [target / 2, 10], [target, 20], [target * 2.5, 35]]);
  parts.push({
    key: "profit",
    label: "純利益",
    points: profitPts,
    max: 35,
    note: `${yenStr(profit)}（目標 ${yenStr(target)}）${priceNote ? `。${priceNote}` : ""}`,
  });
  if (profit <= 0) cap(1, `経費を全部引くと赤字（${yenStr(profit)}）です`);

  // ---- 2. 利益率 ----
  const tMargin = Math.max(1, i.targetMinMargin);
  const marginPts = margin === null || margin <= 0 ? 0 : curve(margin, [[0, 0], [tMargin, 6], [tMargin * 2, 10]]);
  parts.push({
    key: "margin",
    label: "利益率",
    points: marginPts,
    max: 10,
    note: margin === null ? "—" : `${margin.toFixed(1)}%（目標 ${tMargin}%）`,
  });

  // ---- 3. 過去の売れ行き ----
  const perMonth = i.sold ? monthlyPace(i.sold) : null;
  let salesPts: number;
  if (perMonth === null) {
    salesPts = 10;
    cap(6.9, "過去の売れ行きが分からないため、最大 69 点（出品OK の 70 点の手前）までにしています（Product Research の数字を入れると正しく判定します）", true);
  } else {
    salesPts = curve(perMonth, [[0, 0], [0.2, 4], [0.5, 9], [1, 15], [3, 24], [6, 30]]);
    if (i.sold!.soldCount === 0) cap(2, `直近 ${i.sold!.periodDays} 日に1つも売れていません`);
  }
  parts.push({
    key: "sales",
    label: "過去の売れ行き",
    points: salesPts,
    max: 30,
    note:
      perMonth === null
        ? "未入力（仮に 10 点）"
        : `直近 ${i.sold!.periodDays} 日で ${i.sold!.soldCount} 個 ＝ 月 ${fmtPace(perMonth)} 個`,
  });

  // ---- 4. 競合 ----
  const active = i.sold?.activeCount ?? i.competitorCount;
  let compPts: number;
  let compNote: string;
  if (active !== null && perMonth !== null && perMonth > 0) {
    const months = active / perMonth;
    compPts = curve(months, [[0, 10], [1, 10], [3, 6], [6, 3], [12, 0]]);
    compNote = `出品中 ${active} 件 ÷ 月 ${fmtPace(perMonth)} 個 ＝ 約 ${round1(months)} か月分が並んでいる`;
  } else {
    const c = active;
    if (c === null) {
      compPts = 5;
      compNote = "不明（仮に 5 点）";
    } else {
      compPts = curve(c, [[0, 9], [5, 8], [20, 5], [50, 2], [100, 0]]);
      compNote = `出品中 ${c} 件`;
    }
  }
  parts.push({ key: "competition", label: "競合の多さ", points: compPts, max: 10, note: compNote });

  // ---- 5. 新品・中古の区別と照合のリスク ----
  let riskPts = 15;
  const risks: string[] = [];
  if (i.sold) {
    if (i.sold.condition === "any") {
      riskPts -= 4;
      risks.push("売れた実績が新品・中古まざりの数字");
    } else if (i.sold.condition !== i.itemCondition) {
      riskPts -= 8;
      risks.push(`仕入れは${i.itemCondition === "new" ? "新品" : "中古"}なのに、売れた実績は${i.sold.condition === "new" ? "新品" : "中古"}の数字`);
      if (i.itemCondition === "used") cap(4, "中古を新品の相場で見ています（中古はふつう新品より安く売れます）");
    }
  }
  if (i.matchConfidence === "none") {
    riskPts -= 8;
    risks.push("eBay の同じ商品が見つかっていない");
  } else if (i.matchConfidence === "low") {
    riskPts -= 5;
    risks.push("eBay の商品との照合の信頼度が低い");
  } else if (i.matchConfidence === "mid") {
    riskPts -= 2;
    risks.push("照合の信頼度が中");
  }
  if (i.aiVerdict === "unsure") {
    riskPts -= 4;
    risks.push("AI が同じ商品か判断できなかった");
  }
  if (i.aiVerdict === "different") cap(2, "AI が「別の商品」と判定しています");
  if (i.mismatch) cap(2, i.mismatch);
  if (i.quantityMismatch) {
    riskPts -= 6;
    cap(4, "数量・セット内容が eBay の出品と違う可能性があります");
  }
  if (i.damaged && i.itemCondition === "new") cap(3, "訳あり・箱傷みの可能性があり、新品として出せないかもしれません");
  riskPts = Math.max(0, riskPts);
  parts.push({
    key: "risk",
    label: "新品・中古／照合の確かさ",
    points: riskPts,
    max: 15,
    note: risks.length ? risks.join("、") : `${i.itemCondition === "new" ? "新品" : "中古"}どうしで比べていて、照合も問題なし`,
  });

  if (!i.inStock) cap(1, "仕入れ先が在庫切れです（売れても発注できません）");

  const rawPoints = Math.round(parts.reduce((n, p) => n + p.points, 0));
  const maxCap = caps.length ? Math.min(...caps.map((c) => c.max)) : 10;
  const points = Math.min(rawPoints, Math.round(maxCap * 10));
  const score = Math.min(10, Math.max(1, Math.round(points / 10)));
  return {
    score,
    label: guideFor(points).label,
    tone: guideFor(points).tone,
    points,
    rawPoints,
    parts: parts.map((p) => ({ ...p, points: round1(p.points) })),
    // 実際に段階を下げた理由と、ひとつで見送りになる理由だけを出す
    caps: caps.filter((c) => c.always || Math.round(c.max * 10) < rawPoints || c.max <= 2).map((c) => c.reason),
    expectedProfitJpy: profit,
    expectedMarginPct: margin,
    expectedPriceUsd,
    perMonth,
  };
}
