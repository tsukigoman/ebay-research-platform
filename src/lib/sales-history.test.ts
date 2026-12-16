import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EbayScopeError,
  SCOPE_INSIGHTS,
  clearEbayTokenCache,
  getEbayItem,
  getEbayToken,
  parseEbayItem,
  parseEbaySales,
  searchEbaySales,
} from "./integrations/ebay";
import { dateWithAgo, productResearchUrl, salesPace, soldSearchUrl, summarizeSales } from "./sales-history";

const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const NOW = Date.parse("2026-12-16T12:00:00Z");

afterEach(() => clearEbayTokenCache());

describe("出品中の売れ行き（Browse getItem）", () => {
  it("売れた数と出品日を読む", () => {
    const it1 = parseEbayItem({
      itemId: "v1|1|0",
      title: "Pokemon Booster Box",
      itemWebUrl: "https://www.ebay.com/itm/1",
      price: { value: "120.00", currency: "USD" },
      shippingOptions: [{ shippingCost: { value: "15.00" } }],
      estimatedAvailabilities: [{ estimatedSoldQuantity: 42, estimatedAvailableQuantity: 8 }],
      itemCreationDate: "2026-09-17T00:00:00.000Z",
      itemLocation: { country: "JP" },
    });
    expect(it1).toMatchObject({ soldQuantity: 42, availableQuantity: 8, priceUsd: 120, shippingUsd: 15, country: "JP" });
    const pace = salesPace(it1, NOW)!;
    expect(pace.days).toBe(91);
    expect(pace.perMonth).toBeCloseTo(13.8, 1);
  });

  it("売れた数が無い出品はペースを出さない", () => {
    const it1 = parseEbayItem({ itemId: "x", itemCreationDate: "2026-12-01T00:00:00Z" });
    expect(it1.soldQuantity).toBeNull();
    expect(salesPace(it1, NOW)).toBeNull();
  });

  it("item_id を URL エンコードして呼ぶ", async () => {
    const f = vi.fn().mockResolvedValue(ok({ itemId: "v1|1|0" }));
    await getEbayItem({ token: "T", itemId: "v1|1|0" }, f as unknown as typeof fetch);
    expect(f.mock.calls[0][0]).toBe("https://api.ebay.com/buy/browse/v1/item/v1%7C1%7C0");
  });
});

describe("売れた履歴（Marketplace Insights）", () => {
  it("承認されていない App ID は EbayScopeError", async () => {
    const f = vi.fn().mockResolvedValue(ok({ error: "invalid_scope", error_description: "scope not granted" }, 400));
    await expect(getEbayToken("a", "c", f as unknown as typeof fetch, SCOPE_INSIGHTS)).rejects.toBeInstanceOf(EbayScopeError);
    expect(String(f.mock.calls[0][1].body)).toContain("buy.marketplace.insights");
  });

  it("スコープごとに別のトークンを覚える", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(ok({ access_token: "PUB", expires_in: 7200 }))
      .mockResolvedValueOnce(ok({ access_token: "INS", expires_in: 7200 }));
    const fx = f as unknown as typeof fetch;
    expect(await getEbayToken("a", "c", fx)).toBe("PUB");
    expect(await getEbayToken("a", "c", fx, SCOPE_INSIGHTS)).toBe("INS");
    expect(await getEbayToken("a", "c", fx)).toBe("PUB");
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("売れた日の新しい順に並べ、条件を付けて検索する", async () => {
    const f = vi.fn().mockResolvedValue(
      ok({
        total: 3,
        itemSales: [
          { itemId: "1", title: "A", lastSoldDate: "2026-11-01T00:00:00Z", lastSoldPrice: { value: "100", currency: "USD" }, totalSoldQuantity: 2 },
          { itemId: "2", title: "B", lastSoldDate: "2026-12-10T00:00:00Z", lastSoldPrice: { value: "120", currency: "USD" }, totalSoldQuantity: 1 },
          { itemId: "3", title: "C", lastSoldDate: "2026-12-14T00:00:00Z", lastSoldPrice: { value: "90", currency: "USD" } },
        ],
      }),
    );
    const r = await searchEbaySales({ token: "T", query: "4521329 12345", condition: "new" }, f as unknown as typeof fetch);
    const url = new URL(f.mock.calls[0][0]);
    expect(url.pathname).toBe("/buy/marketplace_insights/v1_beta/item_sales/search");
    expect(url.searchParams.get("filter")).toBe("conditionIds:{1000}");
    expect(r.sales.map((s) => s.itemId)).toEqual(["3", "2", "1"]);
    const s = summarizeSales(r.sales, NOW);
    expect(s).toMatchObject({ sold: 4, recent30: 2, median: 100, min: 90, max: 120, latest: "2026-12-14T00:00:00Z" });
  });

  it("403 は未承認として扱う", async () => {
    const f = vi.fn().mockResolvedValue(ok({ errors: [{ message: "Insufficient permissions" }] }, 403));
    await expect(searchEbaySales({ token: "T", query: "x" }, f as unknown as typeof fetch)).rejects.toBeInstanceOf(EbayScopeError);
  });

  it("USD 以外の価格は使わない", () => {
    const r = parseEbaySales({ itemSales: [{ itemId: "1", lastSoldPrice: { value: "10", currency: "EUR" } }] });
    expect(r.sales[0].priceUsd).toBeNull();
  });
});

describe("リンクと表示", () => {
  it("Sold 検索と Product Research のリンク", () => {
    expect(soldSearchUrl("a b", "new")).toBe("https://www.ebay.com/sch/i.html?_nkw=a%20b&LH_Sold=1&LH_Complete=1&_sop=13&LH_ItemCondition=1000");
    expect(soldSearchUrl("a", "any")).not.toContain("LH_ItemCondition");
    expect(productResearchUrl("a b")).toBe("https://www.ebay.com/sh/research?marketplace=EBAY-US&keywords=a%20b&dayRange=365&tabName=SOLD");
  });

  it("日付に「何日前」を付ける", () => {
    expect(dateWithAgo("2026-12-13T12:00:00Z", NOW)).toMatch(/（3日前）$/);
    expect(dateWithAgo("2026-06-16T12:00:00Z", NOW)).toMatch(/（約6か月前）$/);
    expect(dateWithAgo(null, NOW)).toBe("—");
  });
});
