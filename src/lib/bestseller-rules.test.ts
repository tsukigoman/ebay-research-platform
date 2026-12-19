import { describe, expect, it } from "vitest";
import { cheapestSource, condFrom, dedupeKey, rankBestsellers, scoreBestseller, usableGtin, usableModel, type BestsellerItem } from "./bestseller-rules";

const item = (o: Partial<BestsellerItem>): BestsellerItem => ({
  itemId: "1",
  genre: "tcg",
  title: "Pokemon Card Box",
  url: "",
  imageUrl: null,
  priceUsd: 100,
  shippingUsd: 0,
  condition: "new",
  seller: null,
  soldQuantity: 30,
  listedDays: 30,
  perMonth: 30,
  gtin: null,
  mpn: null,
  brand: null,
  jpQuery: null,
  matchMethod: "none",
  matchConfidence: "none",
  source: null,
  competitorCount: null,
  profitJpy: null,
  marginPct: null,
  revenueJpy: null,
  breakEvenPriceUsd: null,
  ...o,
});

describe("売れ筋ベスト50", () => {
  it("JAN・型番として使える値だけ残す", () => {
    expect(usableGtin("4521329-401234")).toBe("4521329401234");
    expect(usableGtin("Does not apply")).toBeNull();
    expect(usableModel("SV2a-151")).toBe("SV2a-151");
    expect(usableModel("Pokemon")).toBeNull();
    expect(usableModel("123")).toBeNull();
  });

  it("新品・中古を見分ける", () => {
    expect(condFrom("New")).toBe("new");
    expect(condFrom("Pre-owned")).toBe("used");
    expect(condFrom(null)).toBe("new");
  });

  it("販売ペースの速い順に並べ、同じ商品は1件にし、売れていないものは外す", () => {
    const r = rankBestsellers(
      [
        item({ itemId: "a", perMonth: 5, gtin: "4900000000001" }),
        item({ itemId: "b", perMonth: 20, gtin: "4900000000001" }),
        item({ itemId: "c", perMonth: 10, title: "Other" }),
        item({ itemId: "d", perMonth: 99, soldQuantity: 0, title: "Zero" }),
      ],
      50,
    );
    expect(r.map((x) => x.itemId)).toEqual(["b", "c"]);
    expect(rankBestsellers([item({ itemId: "x", title: "A" }), item({ itemId: "y", title: "B" })], 1)).toHaveLength(1);
    expect(dedupeKey(item({ mpn: "AB12" }))).toBe("m:ab12");
  });

  it("仕入れ先が見つからなければ点数は計算できない", () => {
    expect(scoreBestseller(item({}), { targetMinProfit: 2000, targetMinMargin: 15 }).score).toBeNull();
  });

  it("利益が出てよく売れる商品は出品OK以上になる", () => {
    const s = scoreBestseller(
      item({
        source: { platform: "yahoo", title: "", priceJpy: 5000, shippingJpy: 0, shippingEstimated: false, url: "", imageUrl: null, shop: null, inStock: true },
        matchMethod: "jan",
        matchConfidence: "high",
        competitorCount: 10,
        profitJpy: 6000,
        marginPct: 30,
        revenueJpy: 15000,
        breakEvenPriceUsd: 60,
      }),
      { targetMinProfit: 2000, targetMinMargin: 15 },
    );
    expect(s.points).toBeGreaterThanOrEqual(70);
  });

  it("在庫ありで送料込みがいちばん安い仕入れ先を選ぶ", () => {
    const base = { platform: "yahoo" as const, title: "", shippingEstimated: false, url: "", imageUrl: null, shop: null };
    const s = cheapestSource([
      { ...base, priceJpy: 1000, shippingJpy: 800, inStock: true },
      { ...base, priceJpy: 1500, shippingJpy: 0, inStock: true },
      { ...base, priceJpy: 500, shippingJpy: 0, inStock: false },
    ]);
    expect(s?.priceJpy).toBe(1500);
  });
});

describe("usableModel（商品名・シリーズ名は型番にしない）", () => {
  it("型番は使う", () => {
    expect(usableModel("GA-2100SSH-4AJR")).toBe("GA-2100SSH-4AJR");
    expect(usableModel("S12A")).toBe("S12A");
    expect(usableModel("OM-108 OM108")).toBe("OM-108 OM108");
  });
  it("Nintendo Switch 2 のような商品名は使わない", () => {
    expect(usableModel("Nintendo Switch 2")).toBeNull();
    expect(usableModel("PlayStation 5")).toBeNull();
  });
});
