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

export const STATUS_LABEL: Record<ProductStatus, string> = {
  candidate: "候補",
  listed: "出品中",
  excluded: "除外",
};

export type AppSettings = ProfitSettings & {
  fxUpdatedAt: string | null;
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
  };
  result: ProfitResult;
  isTarget: boolean;
};
