import { describe, expect, it } from "vitest";
import { calculateManual, PRACTICE_EXAMPLE } from "./manual-calc";

describe("manual calc", () => {
  it("reproduces the $100 example", () => {
    const r = calculateManual(PRACTICE_EXAMPLE);
    expect(r.fvfUsd).toBe(13.6);
    expect(r.feeTaxUsd).toBe(1.74);
    expect(r.ebayDeductionsUsd).toBe(19.09);
    expect(r.payoutUsd).toBe(80.91);
    expect(r.convertedJpy).toBeCloseTo(12686.688, 3);
    expect(Math.round(r.profitJpy)).toBe(4587);
  });

  it("charges fees on tax-inclusive amount but keeps tax out of sales", () => {
    const r = calculateManual({ ...PRACTICE_EXAMPLE, buyerTaxUsd: 8 });
    expect(r.customerPaysUsd).toBe(108);
    expect(r.fvfUsd).toBe(14.69);
    expect(r.salesUsd).toBe(100);
  });

  it("uses the actual payout in after-sale mode", () => {
    const r = calculateManual({ ...PRACTICE_EXAMPLE, mode: "actual", actualPayoutUsd: 81, withdrawalFeeJpy: 50 });
    expect(r.payoutUsd).toBe(81);
    expect(r.fvfUsd).toBe(0);
    expect(r.bankJpy).toBeCloseTo(81 * 156.8 - 50, 3);
  });

  it("treats blanks and negatives as zero", () => {
    const r = calculateManual({ ...PRACTICE_EXAMPLE, purchaseJpy: -5, otherCostJpy: Number.NaN });
    expect(Math.round(r.profitJpy)).toBe(9587);
  });
});
