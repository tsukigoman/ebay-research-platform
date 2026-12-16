import { describe, expect, it } from "vitest";
import { addressLines, inboundTrackingUrl, normalizeTracking, shipMethod } from "./shipping-rules";

describe("追跡番号", () => {
  it("ハイフン・全角を整える", () => expect(normalizeTracking("１２３４-5678 9012")).toBe("123456789012"));
  it("配送会社の追跡ページ", () => {
    expect(inboundTrackingUrl("yamato", "1234-5678-9012")).toContain("id=123456789012");
    expect(inboundTrackingUrl("japanpost", "AB123")).toContain("reqCodeNo1=AB123");
    expect(inboundTrackingUrl("other", "1")).toBeNull();
    expect(inboundTrackingUrl("yamato", "")).toBeNull();
  });
});

describe("発送方法", () => {
  it("SpeedPAK などは eBay に送らない", () => {
    expect(shipMethod("auto")?.code).toBeNull();
    expect(shipMethod("JapanPost")?.code).toBe("JapanPost");
    expect(shipMethod("x")).toBeNull();
  });
});

describe("addressLines", () => {
  it("空の行を省き、国名を大文字で最後に", () => {
    expect(
      addressLines({ fullName: "John Smith", addressLine1: "1 Main St", addressLine2: "", city: "Austin", stateOrProvince: "TX", postalCode: "78701", countryCode: "US" }),
    ).toEqual(["John Smith", "1 Main St", "Austin, TX, 78701", "UNITED STATES"]);
  });
});
