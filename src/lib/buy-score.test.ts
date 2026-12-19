import { describe, expect, it } from "vitest";
import { buyScore, monthlyPace, profitAtPrice, type BuyScoreInput } from "./buy-score";
import { calculateProfit, type FeeProfile, type ProfitSettings } from "./profit";

const fee: FeeProfile = { fvfRate: 13.6, fixedFeeLowUsd: 0.3, fixedFeeHighUsd: 0.4, intlFeeRate: 1.35 };
const settings: ProfitSettings = {
  fxRate: 150,
  salesTaxRate: 0,
  adRate: 2,
  feeTaxRate: 10,
  payoneerRate: 2,
  packagingJpy: 100,
  volumetricDivisor: 5000,
  taxRefundEnabled: true,
  ddpEnabled: false,
  dutyRate: 0,
  ddpFeeJpy: 0,
};
const tiers = [{ weightToG: 1000, priceJpy: 3000 }];
const calc = (priceUsd: number) =>
  calculateProfit(
    { priceUsd, shippingChargedUsd: 0, sourcePriceJpy: 60000, domesticShippingJpy: 0, weightG: 300, lengthCm: 0, widthCm: 0, heightCm: 0 },
    fee,
    settings,
    tiers,
  );

const base = (over: Partial<BuyScoreInput> = {}): BuyScoreInput => {
  const r = calc(700);
  return {
    profitJpy: r.profitJpy,
    marginPct: r.marginPct,
    basisUsd: 700,
    revenueJpy: r.revenueJpy,
    breakEvenPriceUsd: r.breakEvenPriceUsd,
    itemCondition: "new",
    sold: null,
    competitorCount: null,
    inStock: true,
    matchConfidence: "high",
    targetMinProfit: 2000,
    targetMinMargin: 15,
    ...over,
  };
};

describe("buyScore", () => {
  it("re-prices profit linearly and matches the full calculation", () => {
    const at700 = calc(700);
    const at600 = calc(600);
    const est = profitAtPrice(600, 700, at700.profitJpy!, at700.breakEvenPriceUsd);
    expect(Math.abs(est - at600.profitJpy!)).toBeLessThan(150);
  });

  it("caps at 69 points when the sales history is unknown", () => {
    const s = buyScore(base());
    expect(s.score).toBeLessThanOrEqual(7);
    expect(s.points).toBeLessThanOrEqual(69);
    expect(s.label).not.toBe("出品OK");
    expect(s.caps.join()).toContain("売れ行き");
  });

  it("gives a high score to a profitable, fast-selling new item", () => {
    const s = buyScore(
      base({ sold: { periodDays: 90, soldCount: 30, avgPriceUsd: 720, avgShippingUsd: 0, condition: "new", activeCount: 8, source: "manual" } }),
    );
    expect(s.score).toBeGreaterThanOrEqual(9);
    expect(s.points).toBeGreaterThanOrEqual(85);
    expect(s.label).toBe("今すぐ出品");
    expect(s.points).toBeLessThanOrEqual(100);
  });

  it("uses the lower average sold price (screenshot example: 7 sold in 180 days, avg $656.92 + $57.16)", () => {
    const s = buyScore(
      base({
        basisUsd: 760,
        sold: { periodDays: 180, soldCount: 7, avgPriceUsd: 656.92, avgShippingUsd: 57.16, condition: "new", activeCount: 12, source: "manual" },
      }),
    );
    expect(s.expectedPriceUsd).toBeCloseTo(714.08, 2);
    expect(s.perMonth).toBeCloseTo(7 / 6, 2);
    expect(s.score).toBeGreaterThanOrEqual(4);
    expect(s.score).toBeLessThanOrEqual(8);
  });

  it("is 1 when the real profit is negative", () => {
    const r = calc(400);
    const s = buyScore(base({ profitJpy: r.profitJpy, marginPct: r.marginPct, basisUsd: 400, revenueJpy: r.revenueJpy }));
    expect(r.profitJpy!).toBeLessThan(0);
    expect(s.score).toBe(1);
    expect(s.points).toBeLessThanOrEqual(10);
  });

  it("is 1 when out of stock, and ≤2 when nothing sold", () => {
    expect(buyScore(base({ inStock: false })).score).toBe(1);
    const none = buyScore(
      base({ sold: { periodDays: 90, soldCount: 0, avgPriceUsd: null, avgShippingUsd: null, condition: "new", activeCount: 5, source: "manual" } }),
    );
    expect(none.score).toBeLessThanOrEqual(2);
  });

  it("penalises a used item judged with new-only sales", () => {
    const sold = { periodDays: 90, soldCount: 30, avgPriceUsd: 720, avgShippingUsd: 0, condition: "new" as const, activeCount: 8, source: "manual" as const };
    const used = buyScore(base({ itemCondition: "used", sold }));
    expect(used.score).toBeLessThanOrEqual(4);
    expect(used.parts.find((p) => p.key === "risk")!.note).toContain("中古");
  });

  it("returns null when profit can't be calculated", () => {
    expect(buyScore(base({ profitJpy: null })).score).toBeNull();
  });

  it("monthlyPace", () => {
    expect(monthlyPace({ periodDays: 90, soldCount: 9 })).toBe(3);
    expect(monthlyPace({ periodDays: 0, soldCount: 9 })).toBeNull();
  });
});

describe("ルールで別の商品の可能性があるとき", () => {
  it("点数に上限がかかり、出品OKにならない", () => {
    const ok = buyScore(base());
    const bad = buyScore(base({ mismatch: "国内の商品は「SSD」（付属品・周辺機器）のようですが、eBay は本体の出品です" }));
    expect(bad.points).toBeLessThan(ok.points);
    expect(bad.points).toBeLessThan(70);
  });
});
