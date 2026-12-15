import { describe, expect, it, vi } from "vitest";
import { extractAsin, getAmazonToken, parseAmazonItems, searchAmazon } from "./amazon";

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe("extractAsin", () => {
  it("reads ASINs from common URL shapes", () => {
    expect(extractAsin("https://www.amazon.co.jp/ポケモンカード/dp/B0C1234567/ref=sr_1_1?tag=x-22")).toBe("B0C1234567");
    expect(extractAsin("https://www.amazon.co.jp/gp/product/B0C1234567")).toBe("B0C1234567");
    expect(extractAsin("https://www.amazon.co.jp/gp/aw/d/b0c1234567?th=1")).toBe("B0C1234567");
    expect(extractAsin("B0C1234567")).toBe("B0C1234567");
    expect(extractAsin("https://item.rakuten.co.jp/shop/B0C1234567/")).toBeNull();
    expect(extractAsin("https://www.amazon.co.jp/s?k=pokemon")).toBeNull();
  });
});

describe("parseAmazonItems", () => {
  it("prefers the buy box listing and reads stock", () => {
    const r = parseAmazonItems({
      searchResult: {
        items: [
          {
            asin: "B0C1234567",
            itemInfo: { title: { displayValue: "ポケモンカード 151 BOX" } },
            images: { primary: { medium: { url: "https://m.media-amazon.com/a.jpg" } } },
            offersV2: {
              listings: [
                { price: { money: { amount: 8000, currency: "JPY" } }, availability: { type: "OUT_OF_STOCK" }, condition: { value: "New" } },
                {
                  price: { money: { amount: 9800, currency: "JPY" } },
                  availability: { type: "IN_STOCK" },
                  condition: { value: "New" },
                  isBuyBoxWinner: true,
                  merchantInfo: { name: "Amazon.co.jp" },
                },
              ],
            },
          },
          { asin: "B000000000", itemInfo: { title: { displayValue: "在庫なし" } }, offersV2: { listings: [] } },
        ],
      },
    });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({
      platform: "amazon",
      priceJpy: 9800,
      inStock: true,
      shop: "Amazon.co.jp",
      condition: "new",
      shippingJpy: null,
      url: "https://www.amazon.co.jp/dp/B0C1234567",
    });
  });

  it("also reads PascalCase (old PA-API style) responses", () => {
    const r = parseAmazonItems({
      ItemsResult: {
        Items: [
          {
            ASIN: "X",
            asin: "B0C7654321",
            ItemInfo: { Title: { DisplayValue: "テスト" } },
            OffersV2: { Listings: [{ Price: { Money: { Amount: 1234 } }, Condition: { Value: "Used" } }] },
          },
        ],
      },
    });
    expect(r[0]).toMatchObject({ priceJpy: 1234, condition: "used", inStock: true });
  });
});

describe("Creators API requests", () => {
  it("gets a token from the Japan (FE) endpoint and sends the search body", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(ok({ access_token: "AT", expires_in: 3600 }))
      .mockResolvedValueOnce(ok({ searchResult: { items: [] } }));
    const token = await getAmazonToken("cid", "secret", f as unknown as typeof fetch);
    expect(token).toBe("AT");
    expect(f.mock.calls[0][0]).toBe("https://api.amazon.co.jp/auth/o2/token");
    expect(JSON.parse(f.mock.calls[0][1].body)).toMatchObject({ grant_type: "client_credentials", scope: "creatorsapi::default" });

    await searchAmazon({ token, partnerTag: "me-22", keyword: "ポケモン", minPriceJpy: 4300, condition: "new" }, f as unknown as typeof fetch);
    const [url, init] = f.mock.calls[1];
    expect(url).toBe("https://creatorsapi.amazon/catalog/v1/searchItems");
    expect(init.headers).toMatchObject({ Authorization: "Bearer AT", "x-marketplace": "www.amazon.co.jp" });
    expect(JSON.parse(init.body)).toMatchObject({
      partnerTag: "me-22",
      partnerType: "Associates",
      marketplace: "www.amazon.co.jp",
      keywords: "ポケモン",
      minPrice: 4300,
      condition: "New",
      itemCount: 10,
      itemPage: 1,
    });
  });

  it("explains the sales requirement on 403", async () => {
    const f = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ errors: [{ code: "AssociateNotEligible", message: "not eligible" }] }), { status: 403 }),
    );
    await expect(searchAmazon({ token: "T", partnerTag: "me-22", keyword: "x" }, f as unknown as typeof fetch)).rejects.toThrow(
      /売上10件以上/,
    );
  });
});
