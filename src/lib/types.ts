import type { FeeProfile, ProfitResult, ProfitSettings, ShippingTier } from "./profit";

export type Platform = "rakuten" | "yahoo" | "amazon" | "mercari" | "other";
export type ProductStatus = "candidate" | "listed" | "excluded";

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

export const STATUS_LABEL: Record<ProductStatus, string> = {
  candidate: "候補",
  listed: "出品中",
  excluded: "除外",
};

export type AppSettings = ProfitSettings & {
  fxUpdatedAt: string | null;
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
};

/** 仕入税額控除の割合 (0〜1) */
export function taxCreditRatio(t: TaxTreatment, s: Pick<AppSettings, "nonInvoiceCreditRate">) {
  return t === "none" ? s.nonInvoiceCreditRate / 100 : 1;
}
