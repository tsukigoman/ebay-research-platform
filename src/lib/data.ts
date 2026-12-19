import "server-only";
import { buyScore } from "./buy-score";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { calculateProfit, isTarget } from "./profit";
import { taxCreditRatio, type Platform, type ProductRow, type SettingsBundle, type TaxTreatment } from "./types";

export function getSettingsBundle(): SettingsBundle {
  const s = db.select().from(schema.settings).where(eq(schema.settings.id, 1)).get()!;
  const feeProfiles = db.select().from(schema.feeProfiles).all();
  const services = db.select().from(schema.shippingServices).all();
  const rates = db.select().from(schema.shippingRates).all();
  return {
    settings: {
      fxRate: s.fxRate,
      salesTaxRate: s.salesTaxRate,
      nonInvoiceCreditRate: s.nonInvoiceCreditRate,
      fxUpdatedAt: s.fxUpdatedAt,
      marketRate: s.marketRate,
      marketRateUpdatedAt: s.marketRateUpdatedAt,
      marketRateAtReview: s.marketRateAtReview,
      fxMarginYen: s.fxMarginYen,
      fxReviewThresholdYen: s.fxReviewThresholdYen,
      fxReviewDays: s.fxReviewDays,
      defaultWeightG: s.defaultWeightG,
      ebayPriceBasis: s.ebayPriceBasis,
      defaultDomesticShippingJpy: s.defaultDomesticShippingJpy,
      aiVerifyModel: s.aiVerifyModel,
      excludeWords: s.excludeWords,
      pipelineAuto: s.pipelineAuto,
      pipelineIntervalMin: s.pipelineIntervalMin,
      pipelineAiVerify: s.pipelineAiVerify,
      pipelineAiLimit: s.pipelineAiLimit,
      pipelineLastRunAt: s.pipelineLastRunAt,
      pipelineLastSummary: s.pipelineLastSummary,
      ebayFulfillmentPolicyId: s.ebayFulfillmentPolicyId,
      ebayPaymentPolicyId: s.ebayPaymentPolicyId,
      ebayReturnPolicyId: s.ebayReturnPolicyId,
      ebayLocationKey: s.ebayLocationKey,
      ebayLocationJson: s.ebayLocationJson,
      ebayUserConnectedAt: s.ebayUserConnectedAt,
      ebayRefreshExpiresAt: s.ebayRefreshExpiresAt,
      salesWatch: s.salesWatch,
      salesIntervalMin: s.salesIntervalMin,
      salesLastCheckAt: s.salesLastCheckAt,
      salesLastResult: s.salesLastResult,
      notifyEmailTo: s.notifyEmailTo,
      senderName: s.senderName,
      senderAddress: s.senderAddress,
      senderPhone: s.senderPhone,
      adRate: s.adRate,
      payoneerRate: s.payoneerRate,
      feeTaxRate: s.feeTaxRate,
      packagingJpy: s.packagingJpy,
      volumetricDivisor: s.volumetricDivisor,
      taxRefundEnabled: s.taxRefundEnabled,
      ddpEnabled: s.ddpEnabled,
      dutyRate: s.dutyRate,
      ddpFeeJpy: s.ddpFeeJpy,
      targetMinProfit: s.targetMinProfit,
      targetMinMargin: s.targetMinMargin,
      defaultFeeProfileId: s.defaultFeeProfileId,
      defaultShippingServiceId: s.defaultShippingServiceId,
    },
    feeProfiles,
    shippingServices: services.map((svc) => ({
      ...svc,
      tiers: rates
        .filter((r) => r.serviceId === svc.id)
        .sort((a, b) => a.weightToG - b.weightToG)
        .map((r) => ({ id: r.id, weightToG: r.weightToG, priceJpy: r.priceJpy })),
    })),
  };
}

export function getProductRows(bundle: SettingsBundle): ProductRow[] {
  const products = db.select().from(schema.products).all();
  const listings = db.select().from(schema.ebayListings).all();
  const offers = db.select().from(schema.sourceOffers).all();
  const { settings, feeProfiles, shippingServices } = bundle;

  return products.map((p) => {
    const l = listings.find((x) => x.productId === p.id);
    const o = offers.find((x) => x.productId === p.id);
    const fee =
      feeProfiles.find((f) => f.id === (p.feeProfileId ?? settings.defaultFeeProfileId)) ?? feeProfiles[0];
    const svc =
      shippingServices.find((s) => s.id === (p.shippingServiceId ?? settings.defaultShippingServiceId)) ??
      shippingServices[0];
    const ebay = {
      url: l?.url ?? null,
      imageUrl: l?.imageUrl ?? null,
      priceUsd: l?.priceUsd ?? 0,
      shippingUsd: l?.shippingUsd ?? 0,
      competitorCount: l?.competitorCount ?? null,
      sold30d: l?.sold30d ?? null,
      sold90d: l?.sold90d ?? null,
    };
    const source = {
      platform: (o?.platform ?? "other") as Platform,
      url: o?.url ?? null,
      priceJpy: o?.priceJpy ?? 0,
      domesticShippingJpy: o?.domesticShippingJpy ?? 0,
      inStock: o?.inStock ?? true,
      taxTreatment: (o?.taxTreatment ?? "invoice") as TaxTreatment,
    };
    const result = calculateProfit(
      {
        priceUsd: ebay.priceUsd,
        shippingChargedUsd: ebay.shippingUsd,
        sourcePriceJpy: source.priceJpy,
        taxCreditRatio: taxCreditRatio(source.taxTreatment, settings),
        domesticShippingJpy: source.domesticShippingJpy,
        weightG: p.weightG,
        lengthCm: p.lengthCm,
        widthCm: p.widthCm,
        heightCm: p.heightCm,
      },
      fee,
      settings,
      svc?.tiers ?? [],
    );
    return {
      id: p.id,
      title: p.title,
      condition: p.condition,
      status: p.status,
      feeProfileId: p.feeProfileId,
      shippingServiceId: p.shippingServiceId,
      weightG: p.weightG,
      lengthCm: p.lengthCm,
      widthCm: p.widthCm,
      heightCm: p.heightCm,
      imageUrl: p.imageUrl,
      assignee: p.assignee,
      memo: p.memo,
      updatedAt: p.updatedAt,
      ebay,
      source,
      result,
      isTarget:
        source.inStock &&
        isTarget(result.profitJpy, result.marginPct, settings.targetMinProfit, settings.targetMinMargin),
      buyScore: buyScore({
        profitJpy: result.profitJpy,
        marginPct: result.marginPct,
        basisUsd: ebay.priceUsd + ebay.shippingUsd,
        revenueJpy: result.revenueJpy,
        breakEvenPriceUsd: result.breakEvenPriceUsd === null ? null : result.breakEvenPriceUsd + ebay.shippingUsd,
        itemCondition: p.condition,
        // 保存した商品は「30日販売」（なければ 90日販売）を売れた実績として使う
        sold:
          ebay.sold30d !== null
            ? { periodDays: 30, soldCount: ebay.sold30d, avgPriceUsd: null, avgShippingUsd: null, condition: p.condition, activeCount: null, source: "saved" }
            : ebay.sold90d !== null
              ? { periodDays: 90, soldCount: ebay.sold90d, avgPriceUsd: null, avgShippingUsd: null, condition: p.condition, activeCount: null, source: "saved" }
              : null,
        competitorCount: ebay.competitorCount,
        inStock: source.inStock,
        matchConfidence: (p.matchConfidence as "high" | "mid" | "low" | "none" | null) ?? null,
        targetMinProfit: settings.targetMinProfit,
        targetMinMargin: settings.targetMinMargin,
      }),
    };
  });
}
