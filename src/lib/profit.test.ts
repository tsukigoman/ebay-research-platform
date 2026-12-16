import { describe, expect, it } from "vitest";
import { calculateProfit, lookupShipping, volumetricWeightG, type FeeProfile, type ProfitSettings } from "./profit";

const fee: FeeProfile = { fvfRate: 13.6, fixedFeeLowUsd: 0.3, fixedFeeHighUsd: 0.4, intlFeeRate: 1.35 };
const base: ProfitSettings = {
  fxRate: 147,
  salesTaxRate: 0,
  adRate: 0,
  feeTaxRate: 0,
  payoneerRate: 2,
  packagingJpy: 100,
  volumetricDivisor: 5000,
  taxRefundEnabled: false,
  ddpEnabled: false,
  dutyRate: 0,
  ddpFeeJpy: 0,
};
const tiers = [
  { weightToG: 500, priceJpy: 2000 },
  { weightToG: 1000, priceJpy: 3000 },
];
const input = {
  priceUsd: 100,
  shippingChargedUsd: 0,
  sourcePriceJpy: 8800,
  domesticShippingJpy: 0,
  weightG: 400,
  lengthCm: 0,
  widthCm: 0,
  heightCm: 0,
};

describe("profit", () => {
  it("matches the $100 worked example (fee JCT 10%, Payoneer 2%)", () => {
    const r = calculateProfit(
      { ...input, sourcePriceJpy: 5000 },
      fee,
      { ...base, fxRate: 160, adRate: 2, feeTaxRate: 10, packagingJpy: 100 },
      [{ weightToG: 500, priceJpy: 3000 }],
    );
    expect(r.fvfUsd).toBe(13.6);
    expect(r.fixedFeeUsd).toBe(0.4);
    expect(r.intlFeeUsd).toBe(1.35);
    expect(r.adFeeUsd).toBe(2);
    expect(r.feeTaxUsd).toBe(1.74);
    expect(r.payoutUsd).toBe(80.91);
    expect(r.bankJpy).toBe(12687);
    expect(r.profitJpy).toBe(4587);
  });

  it("credits fee JCT in honsoku mode", () => {
    const r = calculateProfit(input, fee, { ...base, feeTaxRate: 10, taxRefundEnabled: true }, tiers);
    expect(r.feeTaxUsd).toBeCloseTo(1.54, 2);
    expect(r.feeTaxRefundJpy).toBe(Math.round(1.54 * 147));
  });

  it("applies fx buffer and computes fees", () => {
    const r = calculateProfit(input, fee, base, tiers);
    expect(r.appliedFxRate).toBe(147);
    expect(r.revenueJpy).toBe(14700);
    // fees: 13.6 + 1.35 + 0.4 = 15.35 USD
    expect(r.ebayFeesUsd).toBeCloseTo(15.35, 2);
    // payoneer: (100-15.35)*147*2% = 248.87
    expect(r.payoneerFeeJpy).toBe(249);
    // profit = 14700 - 8800 - 2256.45 - 248.87 - 2000 - 100
    expect(r.profitJpy).toBe(1295);
  });

  it("adds tax refund in honsoku mode", () => {
    const r = calculateProfit(input, fee, { ...base, taxRefundEnabled: true }, tiers);
    expect(r.taxRefundJpy).toBe(800);
    expect(r.profitJpy).toBe(2095);
  });

  it("reduces tax refund for non-invoice purchases", () => {
    const r = calculateProfit({ ...input, taxCreditRatio: 0.7 }, fee, { ...base, taxRefundEnabled: true }, tiers);
    expect(r.taxRefundJpy).toBe(560);
  });

  it("charges FVF and intl fee on sales-tax-inclusive amount", () => {
    const r = calculateProfit(input, fee, { ...base, salesTaxRate: 8 }, tiers);
    // (13.6 + 1.35)% of 108 + 0.4 = 16.546
    expect(r.ebayFeesUsd).toBeCloseTo(16.55, 2);
  });

  it("uses volumetric weight when larger", () => {
    expect(volumetricWeightG(20, 20, 10, 5000)).toBe(800);
    const r = calculateProfit({ ...input, lengthCm: 20, widthCm: 20, heightCm: 10 }, fee, base, tiers);
    expect(r.chargeableWeightG).toBe(800);
    expect(r.intlShippingJpy).toBe(3000);
  });

  it("flags out-of-range shipping", () => {
    expect(lookupShipping(tiers, 1500)).toBeNull();
    const r = calculateProfit({ ...input, weightG: 1500 }, fee, base, tiers);
    expect(r.shippingOutOfRange).toBe(true);
    expect(r.profitJpy).toBeNull();
    expect(r.marginPct).toBeNull();
    expect(r.breakEvenPriceUsd).toBeNull();
  });

  it("break-even price yields ~zero profit", () => {
    for (const s of [base, { ...base, taxRefundEnabled: true, adRate: 3, ddpEnabled: true, dutyRate: 15, ddpFeeJpy: 300, salesTaxRate: 8 }]) {
      const inp = { ...input, taxCreditRatio: 0.7 };
      const be = calculateProfit(inp, fee, s, tiers).breakEvenPriceUsd!;
      const r = calculateProfit({ ...inp, priceUsd: be }, fee, s, tiers);
      expect(Math.abs(r.profitJpy!)).toBeLessThanOrEqual(2);
    }
  });

  it("uses low fixed fee for small orders", () => {
    const r = calculateProfit({ ...input, priceUsd: 8, sourcePriceJpy: 0 }, fee, base, tiers);
    expect(r.fixedFeeJpy).toBe(Math.round(0.3 * 147));
  });
});
