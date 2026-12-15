import { describe, expect, it, vi } from "vitest";
import { getEbayToken, parseEbaySearch, quantile, searchEbay } from "./ebay";
import { decodeEntities, hasExcludedWord, looksLikeSingleCard, matchesAllWords, parseRakuten, parseYahoo, searchRakuten, searchYahoo } from "./japan";

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe("eBay", () => {
  it("parses item summaries", () => {
    const r = parseEbaySearch({
      total: 120,
      itemSummaries: [
        {
          itemId: "v1|1|0",
          title: "Pokemon Card 151 Booster Box Japanese",
          price: { value: "89.99", currency: "USD" },
          shippingOptions: [{ shippingCost: { value: "0.00" } }],
          image: { imageUrl: "https://i.ebayimg.com/a.jpg" },
          itemWebUrl: "https://www.ebay.com/itm/1",
          condition: "New",
          itemLocation: { country: "JP" },
          seller: { username: "seller1" },
        },
        { itemId: "x", title: "EUR item", price: { value: "10", currency: "EUR" } },
      ],
    });
    expect(r.total).toBe(120);
    expect(r.listings).toHaveLength(1);
    expect(r.listings[0]).toMatchObject({ priceUsd: 89.99, shippingUsd: 0, country: "JP" });
  });

  it("gets a token and sends marketplace header + filters", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(ok({ access_token: "T", expires_in: 7200 }))
      .mockResolvedValueOnce(ok({ total: 0, itemSummaries: [] }));
    const token = await getEbayToken("app", "cert", f as unknown as typeof fetch);
    expect(token).toBe("T");
    const [tokenUrl, tokenInit] = f.mock.calls[0];
    expect(tokenUrl).toBe("https://api.ebay.com/identity/v1/oauth2/token");
    expect(tokenInit.headers.Authorization).toBe(`Basic ${Buffer.from("app:cert").toString("base64")}`);
    await searchEbay({ token, query: "pokemon card", condition: "new", jpOnly: true }, f as unknown as typeof fetch);
    const [url, init] = f.mock.calls[1];
    const u = new URL(url);
    expect(u.pathname).toBe("/buy/browse/v1/item_summary/search");
    expect(u.searchParams.get("q")).toBe("pokemon card");
    expect(u.searchParams.get("filter")).toContain("conditions:{NEW}");
    expect(u.searchParams.get("filter")).toContain("itemLocationCountry:JP");
    expect(init.headers["X-EBAY-C-MARKETPLACE-ID"]).toBe("EBAY_US");
  });

  it("quantile", () => {
    expect(quantile([], 0.5)).toBeNull();
    expect(quantile([10, 20, 30, 40, 50], 0.5)).toBe(30);
    expect(quantile([10, 20, 30, 40, 50], 0.25)).toBe(20);
  });
});

describe("楽天", () => {
  it("parses formatVersion 1 and 2", () => {
    const v2 = parseRakuten({
      Items: [
        {
          itemName: "ポケモンカード 151 BOX",
          itemPrice: 9800,
          itemUrl: "https://item.rakuten.co.jp/a",
          availability: 1,
          postageFlag: 0,
          shopName: "ショップA",
          mediumImageUrls: ["https://thumbnail.image.rakuten.co.jp/a.jpg"],
        },
      ],
    });
    expect(v2[0]).toMatchObject({ priceJpy: 9800, shippingJpy: 0, inStock: true, imageUrl: "https://thumbnail.image.rakuten.co.jp/a.jpg" });
    const v1 = parseRakuten({
      Items: [{ Item: { itemName: "B", itemPrice: "500", postageFlag: 1, availability: 0, mediumImageUrls: [{ imageUrl: "u" }] } }],
    });
    expect(v1[0]).toMatchObject({ priceJpy: 500, shippingJpy: null, inStock: false, imageUrl: "u" });
  });

  it("sends accessKey, Referer and Origin", async () => {
    const f = vi.fn().mockResolvedValue(ok({ Items: [] }));
    await searchRakuten(
      { appId: "id", accessKey: "key", referer: "https://example.github.io/app/", keyword: "ポケモン" },
      f as unknown as typeof fetch,
    );
    const [url, init] = f.mock.calls[0];
    const u = new URL(url);
    expect(u.host).toBe("openapi.rakuten.co.jp");
    expect(u.pathname).toBe("/ichibams/api/IchibaItem/Search/20260701");
    expect(u.searchParams.get("applicationId")).toBe("id");
    expect(u.searchParams.get("accessKey")).toBe("key");
    expect(init.headers).toMatchObject({ accessKey: "key", Referer: "https://example.github.io/app/", Origin: "https://example.github.io" });
  });

  it("explains referrer errors", async () => {
    const f = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ errors: { errorCode: 403, errorMessage: "REQUEST_CONTEXT_BODY_HTTP_REFERRER_MISSING" } }), { status: 403 }),
    );
    await expect(
      searchRakuten({ appId: "a", accessKey: "k", referer: "https://x.example", keyword: "a" }, f as unknown as typeof fetch),
    ).rejects.toThrow(/許可されたWebサイト/);
  });
});

describe("Yahoo!", () => {
  it("parses hits", () => {
    const r = parseYahoo({
      hits: [
        {
          name: "ポケモンカード",
          price: 9500,
          url: "https://store.shopping.yahoo.co.jp/a",
          inStock: true,
          image: { medium: "https://item-shopping.c.yimg.jp/a.jpg" },
          condition: "new",
          shipping: { code: 2 },
          seller: { name: "ストアB" },
        },
      ],
    });
    expect(r[0]).toMatchObject({ platform: "yahoo", priceJpy: 9500, shippingJpy: 0, shop: "ストアB" });
  });

  it("builds the v3 request", async () => {
    const f = vi.fn().mockResolvedValue(ok({ hits: [] }));
    await searchYahoo({ clientId: "cid", keyword: "ポケモン", condition: "new" }, f as unknown as typeof fetch);
    const u = new URL(f.mock.calls[0][0]);
    expect(u.pathname).toBe("/ShoppingWebService/V3/itemSearch");
    expect(u.searchParams.get("appid")).toBe("cid");
    expect(u.searchParams.get("sort")).toBe("-score");
    expect(u.searchParams.get("in_stock")).toBe("true");
    expect(u.searchParams.get("condition")).toBe("new");
    expect(u.searchParams.get("price_from")).toBeNull();
  });

  it("labels shipping and can ask for free shipping only", async () => {
    const r = parseYahoo({
      hits: [
        { name: "a", price: 1, shipping: { code: 1 } },
        { name: "b", price: 2, shipping: { code: 2 } },
        { name: "c", price: 3, shipping: { code: 3 } },
      ],
    });
    expect(r.map((x) => [x.shippingJpy, x.shippingLabel])).toEqual([
      [null, "送料別"],
      [0, "送料無料"],
      [null, "条件付き送料無料"],
    ]);
    const f = vi.fn().mockResolvedValue(ok({ hits: [] }));
    await searchYahoo({ clientId: "cid", keyword: "x", freeShippingOnly: true }, f as unknown as typeof fetch);
    expect(new URL(f.mock.calls[0][0]).searchParams.get("shipping")).toBe("free");
  });

  it("sends price_from when a minimum price is set", async () => {
    const f = vi.fn().mockResolvedValue(ok({ hits: [] }));
    await searchYahoo({ clientId: "cid", keyword: "ポケモン", minPriceJpy: 3200.7 }, f as unknown as typeof fetch);
    const u = new URL(f.mock.calls[0][0]);
    expect(u.searchParams.get("price_from")).toBe("3200");
  });
});

describe("matchesAllWords", () => {
  it("requires every keyword word, ignoring width and case", () => {
    expect(matchesAllWords("ポケモンカード 151 ＢＯＸ シュリンク付き", "ポケモンカード box")).toBe(true);
    expect(matchesAllWords("ポケモン カード スリーブ", "ポケモンカード")).toBe(true);
    expect(matchesAllWords("デッキシールド スリーブ", "ポケモンカード")).toBe(false);
    expect(matchesAllWords("ポケモンカード 151", "ポケモンカード 151 box")).toBe(false);
  });
});

describe("title cleanup and exclusions", () => {
  it("decodes double-escaped entities", () => {
    expect(decodeEntities("ポケモンカードゲーム サン&amp;amp;ムーン")).toBe("ポケモンカードゲーム サン&ムーン");
    expect(decodeEntities("A &lt;B&gt; &#12354; &#x3042;")).toBe("A <B> あ あ");
    expect(parseYahoo({ hits: [{ name: "サン&amp;amp;ムーン", price: 1 }] })[0].title).toBe("サン&ムーン");
  });
  it("finds excluded words and single cards", () => {
    expect(hasExcludedWord("ポケモンカード オリパ 1円 RR以上確定", "オリパ 福袋")).toBe(true);
    expect(hasExcludedWord("【クリスマス 1円ｵﾘﾊﾟ】", "オリパ")).toBe(true);
    expect(hasExcludedWord("ポケモンカード 151 BOX", "オリパ 福袋")).toBe(false);
    expect(looksLikeSingleCard("ポケモンカードゲーム サン&ムーン 030/049 モグリュー (C)")).toBe(true);
    expect(looksLikeSingleCard("ガンプラ HG 1/144 ガンダム")).toBe(false);
  });
});
