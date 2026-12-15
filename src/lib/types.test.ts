import { describe, expect, it } from "vitest";
import { fxReviewStatus, type AppSettings } from "./types";

const base = {
  fxRate: 145,
  marketRate: 150,
  marketRateAtReview: 150,
  fxMarginYen: 5,
  fxReviewThresholdYen: 5,
  fxReviewDays: 30,
  fxUpdatedAt: "2026-12-01T00:00:00Z",
} as AppSettings;
const now = new Date("2026-12-15T00:00:00Z").getTime();

describe("fxReviewStatus", () => {
  it("no review needed within thresholds", () => {
    const r = fxReviewStatus(base, now);
    expect(r.needed).toBe(false);
    expect(r.suggested).toBe(145);
  });
  it("flags a 5 yen move either direction", () => {
    expect(fxReviewStatus({ ...base, marketRate: 155 }, now).needed).toBe(true);
    expect(fxReviewStatus({ ...base, marketRate: 145.5 }, now).needed).toBe(false);
    expect(fxReviewStatus({ ...base, marketRate: 145 }, now).needed).toBe(true);
  });
  it("flags after 30 days", () => {
    expect(fxReviewStatus(base, new Date("2026-12-31T00:00:00Z").getTime()).needed).toBe(true);
  });
  it("flags a fixed rate weaker than market", () => {
    expect(fxReviewStatus({ ...base, fxRate: 151 }, now).reasons.some((r) => r.includes("円安側"))).toBe(true);
  });
});
