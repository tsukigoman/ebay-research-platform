/**
 * 「自分の数字で計算」用の計算。設定や DB を使わず、入力した数字だけで計算する。
 * 単一料率の見積もり。金額帯をまたぐ注文・割引・特殊カテゴリー・複数商品の注文は明細と公式計算を使う。
 */

export type ManualMode = "estimate" | "actual";

export type ManualInput = {
  /** estimate = 販売前の見積もり（料率から計算） / actual = 販売後（明細の受取額を入れる） */
  mode: ManualMode;
  priceUsd: number;
  buyerShippingUsd: number;
  /** eBay が購入者から徴収・納付する税（売上には入らないが、手数料の計算に使う） */
  buyerTaxUsd: number;
  /** カテゴリー料率 (%) */
  fvfRate: number;
  /** 注文固定手数料 (USD)。自動判定しない */
  fixedFeeUsd: number;
  /** 海外決済手数料率 (%) */
  intlFeeRate: number;
  /** General 広告率 (%) */
  adRate: number;
  /** 上の 4 費目への消費税率 (%) */
  feeTaxRate: number;
  /** その他の eBay 控除額（税込 USD） */
  otherEbayUsd: number;
  /** 販売後モード：eBay から受け取った額（Seller Hub の Payments） */
  actualPayoutUsd: number;
  /** 両替費用を反映した後の適用レート（円/USD）例: 160 × 0.98 = 156.8 */
  appliedRate: number;
  /** 適用レートに含まれない出金・銀行費用（円） */
  withdrawalFeeJpy: number;
  purchaseJpy: number;
  intlShippingJpy: number;
  domesticShippingJpy: number;
  packagingJpy: number;
  /** 送料に含めていない関税・立替費用（円） */
  dutyJpy: number;
  /** ほかに未控除の費用（円） */
  otherCostJpy: number;
};

export type ManualResult = {
  customerPaysUsd: number;
  salesUsd: number;
  fvfUsd: number;
  fixedFeeUsd: number;
  intlFeeUsd: number;
  adFeeUsd: number;
  feeTaxUsd: number;
  otherEbayUsd: number;
  /** eBay で引かれる合計（売上税を除く） */
  ebayDeductionsUsd: number;
  payoutUsd: number;
  /** 円に換えた額（出金費用を引く前） */
  convertedJpy: number;
  bankJpy: number;
  costsJpy: number;
  profitJpy: number;
  /** 純利益 ÷ （商品代＋送料）を円にした額 */
  marginPct: number | null;
};

const cents = (n: number) => Math.round(n * 100) / 100;
const nn = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

export function calculateManual(raw: ManualInput): ManualResult {
  const i = Object.fromEntries(
    Object.entries(raw).map(([k, v]) => [k, typeof v === "number" ? nn(v) : v]),
  ) as ManualInput;
  const salesUsd = i.priceUsd + i.buyerShippingUsd;
  const taxed = salesUsd + i.buyerTaxUsd;
  const estimate = i.mode === "estimate";
  const fvfUsd = estimate ? cents(taxed * (i.fvfRate / 100)) : 0;
  const fixedFeeUsd = estimate ? cents(i.fixedFeeUsd) : 0;
  const intlFeeUsd = estimate ? cents(taxed * (i.intlFeeRate / 100)) : 0;
  const adFeeUsd = estimate ? cents(taxed * (i.adRate / 100)) : 0;
  const feeTaxUsd = estimate ? cents((fvfUsd + fixedFeeUsd + intlFeeUsd + adFeeUsd) * (i.feeTaxRate / 100)) : 0;
  const otherEbayUsd = estimate ? cents(i.otherEbayUsd) : 0;
  const deductions = estimate
    ? cents(fvfUsd + fixedFeeUsd + intlFeeUsd + adFeeUsd + feeTaxUsd + otherEbayUsd)
    : cents(Math.max(0, salesUsd - i.actualPayoutUsd));
  const payoutUsd = estimate ? cents(Math.max(0, salesUsd - deductions)) : cents(i.actualPayoutUsd);
  const convertedJpy = payoutUsd * i.appliedRate;
  const bankJpy = convertedJpy - i.withdrawalFeeJpy;
  const costsJpy =
    i.purchaseJpy + i.intlShippingJpy + i.domesticShippingJpy + i.packagingJpy + i.dutyJpy + i.otherCostJpy;
  const profitJpy = bankJpy - costsJpy;
  const salesJpy = salesUsd * i.appliedRate;
  return {
    customerPaysUsd: cents(taxed),
    salesUsd: cents(salesUsd),
    fvfUsd,
    fixedFeeUsd,
    intlFeeUsd,
    adFeeUsd,
    feeTaxUsd,
    otherEbayUsd,
    ebayDeductionsUsd: deductions,
    payoutUsd,
    convertedJpy,
    bankJpy,
    costsJpy,
    profitJpy,
    marginPct: salesJpy > 0 ? Math.round((profitJpy / salesJpy) * 1000) / 10 : null,
  };
}

/** 「100ドルの練習例」 */
export const PRACTICE_EXAMPLE: ManualInput = {
  mode: "estimate",
  priceUsd: 100,
  buyerShippingUsd: 0,
  buyerTaxUsd: 0,
  fvfRate: 13.6,
  fixedFeeUsd: 0.4,
  intlFeeRate: 1.35,
  adRate: 2,
  feeTaxRate: 10,
  otherEbayUsd: 0,
  actualPayoutUsd: 0,
  appliedRate: 156.8,
  withdrawalFeeJpy: 0,
  purchaseJpy: 5000,
  intlShippingJpy: 3000,
  domesticShippingJpy: 0,
  packagingJpy: 100,
  dutyJpy: 0,
  otherCostJpy: 0,
};
