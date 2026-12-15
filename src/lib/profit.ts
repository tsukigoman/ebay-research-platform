/**
 * eBay輸出（無在庫）利益計算モジュール
 * .claude/skills/profit-logic/SKILL.md 準拠。すべての料率は設定から渡す（ハードコードしない）。
 */

export type FeeProfile = {
  /** 落札手数料率 (%)  例: 13.6 */
  fvfRate: number;
  /** 注文ごとの固定費 (USD) 合計 $10 以下 */
  fixedFeeLowUsd: number;
  /** 注文ごとの固定費 (USD) 合計 $10 超 */
  fixedFeeHighUsd: number;
  /** 海外決済手数料率 (%) */
  intlFeeRate: number;
};

export type ShippingTier = { weightToG: number; priceJpy: number };

export type ProfitSettings = {
  /**
   * 計算用の固定レート USD/JPY（実勢より数円〜10円ほど円高に設定した安全マージン込みの値）。
   * 実勢レートで直接計算はしない。見直しは実勢が 5円以上動いた時か月1回。
   */
  fxRate: number;
  /** 想定売上税率 (%)。eBay の落札手数料・海外決済手数料は売上税込みの金額にかかる */
  salesTaxRate: number;
  /** 広告費率 (%) Promoted Listings General */
  adRate: number;
  /** Payoneer 受取・円転手数料率 (%) */
  payoneerRate: number;
  /** 梱包資材費 (円) */
  packagingJpy: number;
  /** 容積重量の除数（cm³ ÷ 除数 = kg） */
  volumetricDivisor: number;
  /** 本則課税モード（消費税還付を利益に加算） */
  taxRefundEnabled: boolean;
  /** DDP（関税をセラー負担）モード */
  ddpEnabled: boolean;
  /** DDP 時の関税率 (%)（販売額に対して） */
  dutyRate: number;
  /** DDP 時の手数料など固定費 (円) */
  ddpFeeJpy: number;
};

export type ProfitInput = {
  /** eBay 販売価格 (USD) */
  priceUsd: number;
  /** バイヤー負担送料 (USD)。送料無料出品なら 0 */
  shippingChargedUsd: number;
  /** 仕入れ価格（税込・円） */
  sourcePriceJpy: number;
  /**
   * 仕入税額控除の割合 (0〜1)。インボイスあり・古物商特例 = 1、
   * インボイスなし = 経過措置の割合（例: 0.7）。未指定は 1
   */
  taxCreditRatio?: number;
  /** 国内送料（円） */
  domesticShippingJpy: number;
  /** 実重量 (g) */
  weightG: number;
  /** 梱包後サイズ (cm)。未入力は 0 */
  lengthCm: number;
  widthCm: number;
  heightCm: number;
};

export type ProfitResult = {
  appliedFxRate: number;
  chargeableWeightG: number;
  volumetricWeightG: number;
  revenueJpy: number;
  costOfGoodsJpy: number;
  ebayFeesUsd: number;
  ebayFeesJpy: number;
  fvfJpy: number;
  fixedFeeJpy: number;
  intlFeeJpy: number;
  adFeeJpy: number;
  payoneerFeeJpy: number;
  intlShippingJpy: number | null;
  packagingJpy: number;
  dutyJpy: number;
  taxRefundJpy: number;
  totalCostJpy: number | null;
  profitJpy: number | null;
  /** 利益率 (%) = 純利益 ÷ 売上 */
  marginPct: number | null;
  /** ROI (%) = 純利益 ÷ 仕入れ原価 */
  roiPct: number | null;
  /** 損益分岐の販売価格 (USD, バイヤー負担送料を除いた商品価格部分) */
  breakEvenPriceUsd: number | null;
  /** 送料表に該当がない（重量超過など）。true の場合、利益系の値は null */
  shippingOutOfRange: boolean;
};

const pct = (n: number) => n / 100;
const round = (n: number, d = 0) => {
  const f = 10 ** d;
  return Math.round(n * f) / f;
};

export function volumetricWeightG(l: number, w: number, h: number, divisor: number): number {
  if (!l || !w || !h || !divisor) return 0;
  return ((l * w * h) / divisor) * 1000;
}

/** 料金表から、請求重量以上の最小ティアの料金を返す */
export function lookupShipping(tiers: ShippingTier[], weightG: number): number | null {
  const sorted = [...tiers].sort((a, b) => a.weightToG - b.weightToG);
  const tier = sorted.find((t) => weightG <= t.weightToG);
  return tier ? tier.priceJpy : null;
}

export function calculateProfit(
  input: ProfitInput,
  fee: FeeProfile,
  s: ProfitSettings,
  shippingTiers: ShippingTier[],
): ProfitResult {
  const r = s.fxRate;
  const totalUsd = input.priceUsd + input.shippingChargedUsd;

  const volW = volumetricWeightG(input.lengthCm, input.widthCm, input.heightCm, s.volumetricDivisor);
  const chargeable = Math.max(input.weightG, volW);
  const intlShipping = lookupShipping(shippingTiers, chargeable);

  const fixedUsd = totalUsd > 10 ? fee.fixedFeeHighUsd : fee.fixedFeeLowUsd;
  const taxedUsd = totalUsd * (1 + pct(s.salesTaxRate));
  const fvfUsd = taxedUsd * pct(fee.fvfRate);
  const intlUsd = taxedUsd * pct(fee.intlFeeRate);
  const adUsd = totalUsd * pct(s.adRate);
  const ebayFeesUsd = fvfUsd + intlUsd + adUsd + fixedUsd;

  const revenueJpy = totalUsd * r;
  const ebayFeesJpy = ebayFeesUsd * r;
  const payoutJpy = Math.max(0, (totalUsd - ebayFeesUsd) * r);
  const payoneerFeeJpy = payoutJpy * pct(s.payoneerRate);
  const dutyJpy = s.ddpEnabled ? totalUsd * pct(s.dutyRate) * r + s.ddpFeeJpy : 0;
  const costOfGoodsJpy = input.sourcePriceJpy + input.domesticShippingJpy;
  const taxRefundJpy = taxRefund(input, s);

  const out = intlShipping === null;
  const totalCostJpy = out
    ? null
    : costOfGoodsJpy + ebayFeesJpy + payoneerFeeJpy + intlShipping + s.packagingJpy + dutyJpy;
  const profitJpy = totalCostJpy === null ? null : revenueJpy - totalCostJpy + taxRefundJpy;

  return {
    appliedFxRate: r,
    chargeableWeightG: round(chargeable),
    volumetricWeightG: round(volW),
    revenueJpy: round(revenueJpy),
    costOfGoodsJpy: round(costOfGoodsJpy),
    ebayFeesUsd: round(ebayFeesUsd, 2),
    ebayFeesJpy: round(ebayFeesJpy),
    fvfJpy: round(fvfUsd * r),
    fixedFeeJpy: round(fixedUsd * r),
    intlFeeJpy: round(intlUsd * r),
    adFeeJpy: round(adUsd * r),
    payoneerFeeJpy: round(payoneerFeeJpy),
    intlShippingJpy: intlShipping,
    packagingJpy: s.packagingJpy,
    dutyJpy: round(dutyJpy),
    taxRefundJpy: round(taxRefundJpy),
    totalCostJpy: totalCostJpy === null ? null : round(totalCostJpy),
    profitJpy: profitJpy === null ? null : round(profitJpy),
    marginPct: profitJpy === null ? null : revenueJpy > 0 ? round((profitJpy / revenueJpy) * 100, 1) : 0,
    roiPct: profitJpy === null ? null : costOfGoodsJpy > 0 ? round((profitJpy / costOfGoodsJpy) * 100, 1) : 0,
    breakEvenPriceUsd: breakEvenPrice(input, fee, s, intlShipping),
    shippingOutOfRange: out,
  };
}

/**
 * 純利益が 0 になる販売価格 (USD)。
 * profit(T) = T·r·[(1-a)(1-p) - d] - F·r·(1-p) - C + refund  (T = 価格+バイヤー負担送料)
 */
function breakEvenPrice(
  input: ProfitInput,
  fee: FeeProfile,
  s: ProfitSettings,
  intlShipping: number | null,
): number | null {
  if (intlShipping === null) return null;
  const r = s.fxRate;
  const a = (pct(fee.fvfRate) + pct(fee.intlFeeRate)) * (1 + pct(s.salesTaxRate)) + pct(s.adRate);
  const p = pct(s.payoneerRate);
  const d = s.ddpEnabled ? pct(s.dutyRate) : 0;
  const k = r * ((1 - a) * (1 - p) - d);
  if (r <= 0 || k <= 0) return null;
  const refund = taxRefund(input, s);
  const fixedCosts =
    input.sourcePriceJpy +
    input.domesticShippingJpy +
    intlShipping +
    s.packagingJpy +
    (s.ddpEnabled ? s.ddpFeeJpy : 0) -
    refund;
  const solve = (F: number) => (fixedCosts + F * r * (1 - p)) / k;
  let t = solve(fee.fixedFeeHighUsd);
  if (t <= 10) t = solve(fee.fixedFeeLowUsd);
  return round(Math.max(0, t - input.shippingChargedUsd), 2);
}

/** 消費税還付見込み = 仕入れ価格 × 10/110 × 控除割合（本則課税モード時のみ） */
function taxRefund(input: ProfitInput, s: ProfitSettings): number {
  if (!s.taxRefundEnabled) return 0;
  const ratio = Math.min(1, Math.max(0, input.taxCreditRatio ?? 1));
  return ((input.sourcePriceJpy * 10) / 110) * ratio;
}

/** 狙い目判定（送料表の範囲外・利益不明は対象外） */
export function isTarget(
  profitJpy: number | null,
  marginPct: number | null,
  minProfit: number,
  minMargin: number,
) {
  return profitJpy !== null && marginPct !== null && profitJpy >= minProfit && marginPct >= minMargin;
}
