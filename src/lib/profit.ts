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
  /** 広告費率 (%) Promoted Listings General（売上税込みの合計にかかる前提） */
  adRate: number;
  /**
   * eBay 手数料にかかる日本の消費税率 (%)。落札・固定・海外決済・広告の4つの手数料に対してかかる（商品代ではない）。
   * 本則課税なら Tax Invoice をもとに仕入税額控除できるので、消費税還付モードでは同額を還付見込みに足す。未指定は 10
   */
  feeTaxRate?: number;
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
  /** お客さまが払う金額（USD）：商品代・送料・売上税 */
  priceUsd: number;
  buyerShippingUsd: number;
  buyerTaxUsd: number;
  /** eBay で引かれる金額（USD） */
  fvfUsd: number;
  fixedFeeUsd: number;
  intlFeeUsd: number;
  adFeeUsd: number;
  feeTaxUsd: number;
  /** eBay から Payoneer に入る金額（USD） */
  payoutUsd: number;
  /** 銀行に入る金額（円）＝ Payoneer 入金 × レート − 両替手数料 */
  bankJpy: number;
  /** 手数料にかかる消費税（円） */
  feeTaxJpy: number;
  /** 手数料の消費税の仕入税額控除（本則課税モードのみ、円） */
  feeTaxRefundJpy: number;
  /** 仕入れ代（円） */
  sourcePriceJpy: number;
  /** 国内送料（円） */
  domesticShippingJpy: number;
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
  // General 広告費は売上税込みの合計にかかる前提で見積もる（多めに見る）
  const adUsd = taxedUsd * pct(s.adRate);
  const feeTaxUsd = Math.round((fvfUsd + intlUsd + adUsd + fixedUsd) * pct(s.feeTaxRate ?? 10) * 100) / 100;
  const ebayFeesUsd = fvfUsd + intlUsd + adUsd + fixedUsd + feeTaxUsd;

  const revenueJpy = totalUsd * r;
  const ebayFeesJpy = ebayFeesUsd * r;
  const payoutJpy = Math.max(0, (totalUsd - ebayFeesUsd) * r);
  const payoneerFeeJpy = payoutJpy * pct(s.payoneerRate);
  const dutyJpy = s.ddpEnabled ? totalUsd * pct(s.dutyRate) * r + s.ddpFeeJpy : 0;
  const costOfGoodsJpy = input.sourcePriceJpy + input.domesticShippingJpy;
  const feeTaxRefundJpy = s.taxRefundEnabled ? feeTaxUsd * r : 0;
  const taxRefundJpy = taxRefund(input, s) + feeTaxRefundJpy;

  const out = intlShipping === null;
  const totalCostJpy = out
    ? null
    : costOfGoodsJpy + ebayFeesJpy + payoneerFeeJpy + intlShipping + s.packagingJpy + dutyJpy;
  const profitJpy = totalCostJpy === null ? null : revenueJpy - totalCostJpy + taxRefundJpy;

  return {
    appliedFxRate: r,
    priceUsd: round(input.priceUsd, 2),
    buyerShippingUsd: round(input.shippingChargedUsd, 2),
    buyerTaxUsd: round(totalUsd * pct(s.salesTaxRate), 2),
    fvfUsd: round(fvfUsd, 2),
    fixedFeeUsd: round(fixedUsd, 2),
    intlFeeUsd: round(intlUsd, 2),
    adFeeUsd: round(adUsd, 2),
    feeTaxUsd: round(feeTaxUsd, 2),
    payoutUsd: round(Math.max(0, totalUsd - ebayFeesUsd), 2),
    bankJpy: round(payoutJpy - payoneerFeeJpy),
    feeTaxJpy: round(feeTaxUsd * r),
    feeTaxRefundJpy: round(feeTaxRefundJpy),
    sourcePriceJpy: round(input.sourcePriceJpy),
    domesticShippingJpy: round(input.domesticShippingJpy),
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
 * 純利益が 0 になる販売価格 (USD, バイヤー負担送料を除いた商品価格)。
 * 手数料の消費税・固定費の切り替え（$10）を含めて正確に解くため、二分法で求める。
 */
function breakEvenPrice(
  input: ProfitInput,
  fee: FeeProfile,
  s: ProfitSettings,
  intlShipping: number | null,
): number | null {
  if (intlShipping === null || s.fxRate <= 0) return null;
  const tiers = [{ weightToG: Number.MAX_SAFE_INTEGER, priceJpy: intlShipping }];
  const profitAt = (price: number) =>
    calculateProfitRaw({ ...input, priceUsd: price }, fee, s, tiers);
  let lo = 0;
  let hi = 100;
  for (let i = 0; i < 40 && profitAt(hi) < 0; i++) hi *= 2;
  if (profitAt(hi) < 0) return null;
  if (profitAt(lo) >= 0) return 0;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (profitAt(mid) >= 0) hi = mid;
    else lo = mid;
  }
  return round(hi, 2);
}

/** 損益分岐の計算用：丸めずに純利益だけを返す */
function calculateProfitRaw(input: ProfitInput, fee: FeeProfile, s: ProfitSettings, tiers: ShippingTier[]): number {
  const r = s.fxRate;
  const totalUsd = input.priceUsd + input.shippingChargedUsd;
  const ship = lookupShipping(tiers, 0) ?? 0;
  const fixedUsd = totalUsd > 10 ? fee.fixedFeeHighUsd : fee.fixedFeeLowUsd;
  const taxedUsd = totalUsd * (1 + pct(s.salesTaxRate));
  const base = taxedUsd * pct(fee.fvfRate) + taxedUsd * pct(fee.intlFeeRate) + taxedUsd * pct(s.adRate) + fixedUsd;
  const feeTaxUsd = base * pct(s.feeTaxRate ?? 10);
  const feesUsd = base + feeTaxUsd;
  const payoutJpy = Math.max(0, (totalUsd - feesUsd) * r);
  const dutyJpy = s.ddpEnabled ? totalUsd * pct(s.dutyRate) * r + s.ddpFeeJpy : 0;
  const refund = taxRefund(input, s) + (s.taxRefundEnabled ? feeTaxUsd * r : 0);
  return (
    payoutJpy * (1 - pct(s.payoneerRate)) -
    input.sourcePriceJpy -
    input.domesticShippingJpy -
    ship -
    s.packagingJpy -
    dutyJpy +
    refund
  );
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
