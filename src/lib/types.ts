import type { BuyScore } from "./buy-score";
import type { FeeProfile, ProfitResult, ProfitSettings, ShippingTier } from "./profit";

export type Platform = "rakuten" | "yahoo" | "amazon" | "mercari" | "other";
import type { ProductStatus } from "./status";
export { STATUS_LABEL, type ProductStatus } from "./status";

export const PLATFORM_LABEL: Record<Platform, string> = {
  rakuten: "楽天",
  yahoo: "Yahoo!",
  amazon: "Amazon",
  mercari: "メルカリ",
  other: "その他",
};

export type TaxTreatment = "invoice" | "none" | "kobutsu";
export const TAX_TREATMENT_LABEL: Record<TaxTreatment, string> = {
  invoice: "インボイスあり（全額控除）",
  none: "インボイスなし（経過措置）",
  kobutsu: "古物商特例（全額控除・帳簿記載が必要）",
};

export type AppSettings = ProfitSettings & {
  /** 固定レートを最後に見直した日時 */
  fxUpdatedAt: string | null;
  marketRate: number;
  marketRateUpdatedAt: string | null;
  marketRateAtReview: number;
  fxMarginYen: number;
  fxReviewThresholdYen: number;
  fxReviewDays: number;
  defaultWeightG: number;
  ebayPriceBasis: "p25" | "median";
  /** 国内送料が分からない商品に使う概算送料（円） */
  defaultDomesticShippingJpy: number;
  /** AI 調査員に使う Claude のモデル */
  aiVerifyModel: string;
  /** 自動リサーチで除外するワード（スペース区切り） */
  excludeWords: string;
  /** 「検証 → 利益計算」の自動実行 */
  pipelineAuto: boolean;
  pipelineIntervalMin: number;
  pipelineAiVerify: boolean;
  pipelineAiLimit: number;
  pipelineLastRunAt: string | null;
  /** 前回の結果（JSON） */
  pipelineLastSummary: string | null;
  ebayFulfillmentPolicyId: string | null;
  ebayPaymentPolicyId: string | null;
  ebayReturnPolicyId: string | null;
  ebayLocationKey: string | null;
  ebayLocationJson: string | null;
  ebayUserConnectedAt: string | null;
  ebayRefreshExpiresAt: string | null;
  salesWatch: boolean;
  salesIntervalMin: number;
  salesLastCheckAt: string | null;
  salesLastResult: string | null;
  notifyEmailTo: string | null;
  senderName: string | null;
  senderAddress: string | null;
  senderPhone: string | null;
  /** インボイスなし仕入れの控除割合 (%) */
  nonInvoiceCreditRate: number;
  targetMinProfit: number;
  targetMinMargin: number;
  defaultFeeProfileId: number | null;
  defaultShippingServiceId: number | null;
};

export type FeeProfileRow = FeeProfile & { id: number; name: string };

export type ShippingServiceRow = {
  id: number;
  carrier: string;
  name: string;
  destination: string;
  note: string | null;
  tiers: (ShippingTier & { id: number })[];
};

export type SettingsBundle = {
  settings: AppSettings;
  feeProfiles: FeeProfileRow[];
  shippingServices: ShippingServiceRow[];
};

export type ProductRow = {
  id: number;
  title: string;
  condition: "new" | "used";
  status: ProductStatus;
  feeProfileId: number | null;
  shippingServiceId: number | null;
  weightG: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  imageUrl: string | null;
  assignee: string | null;
  memo: string | null;
  updatedAt: string;
  ebay: {
    url: string | null;
    imageUrl: string | null;
    priceUsd: number;
    shippingUsd: number;
    competitorCount: number | null;
    sold30d: number | null;
    sold90d: number | null;
  };
  source: {
    platform: Platform;
    url: string | null;
    priceJpy: number;
    domesticShippingJpy: number;
    inStock: boolean;
    taxTreatment: TaxTreatment;
  };
  result: ProfitResult;
  isTarget: boolean;
  /** 仕入れ判断（100点満点） */
  buyScore: BuyScore;
};

/** 仕入税額控除の割合 (0〜1) */
export function taxCreditRatio(t: TaxTreatment, s: Pick<AppSettings, "nonInvoiceCreditRate">) {
  return t === "none" ? s.nonInvoiceCreditRate / 100 : 1;
}

/** 固定レートの見直しが必要か（実勢が閾値以上動いた / 前回見直しから一定日数経過） */
export function fxReviewStatus(s: AppSettings, now = Date.now()) {
  const reasons: string[] = [];
  const moved = s.marketRate - s.marketRateAtReview;
  if (Math.abs(moved) >= s.fxReviewThresholdYen)
    reasons.push(
      `前回の見直しから実勢レートが ${moved > 0 ? "+" : ""}${moved.toFixed(2)}円 動きました（基準 ${s.fxReviewThresholdYen}円）`,
    );
  const days = s.fxUpdatedAt ? Math.floor((now - new Date(s.fxUpdatedAt).getTime()) / 86_400_000) : Infinity;
  if (days >= s.fxReviewDays)
    reasons.push(Number.isFinite(days) ? `前回の見直しから ${days} 日たちました（基準 ${s.fxReviewDays} 日）` : "固定レートがまだ見直されていません");
  // 固定レートが実勢より円安側（＝利益を甘く見積もる）になっている
  if (s.fxRate > s.marketRate)
    reasons.push(`固定レート ¥${s.fxRate.toFixed(2)} が実勢 ¥${s.marketRate.toFixed(2)} より円安側です（利益を多く見積もります）`);
  return { needed: reasons.length > 0, reasons, suggested: Math.floor((s.marketRate - s.fxMarginYen) * 100) / 100 };
}
