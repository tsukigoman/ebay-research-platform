import { describe, expect, it } from "vitest";
import { alternatives, findSameOffer, normalizeUrl, recheckVerdict } from "./purchase-rules";

const o = (url: string, priceJpy: number, inStock = true, shippingJpy: number | null = 0) => ({ url, priceJpy, inStock, shippingJpy, title: "t", shop: "s", platform: "yahoo" });

describe("normalizeUrl", () => {
  it("? 以降と www・末尾の / を無視", () => {
    expect(normalizeUrl("https://store.shopping.yahoo.co.jp/abc/item1.html?sc_e=x")).toBe(normalizeUrl("https://store.shopping.yahoo.co.jp/abc/item1.html"));
    expect(normalizeUrl("https://www.rakuten.co.jp/shop/")).toBe("rakuten.co.jp/shop");
  });
});

describe("findSameOffer / alternatives", () => {
  const hits = [o("https://a/1?x=1", 9000), o("https://a/2", 8000, true, null), o("https://a/3", 7000, false), o("https://a/4", 8500)];
  it("同じページを見つける", () => expect(findSameOffer(hits, "https://a/1")?.priceJpy).toBe(9000));
  it("代わりは在庫ありだけ・送料込みで安い順", () => {
    const alt = alternatives(hits, "https://a/1", 1000);
    expect(alt.map((a) => a.url)).toEqual(["https://a/4", "https://a/2"]);
    expect(alt[1].totalJpy).toBe(9000);
  });
});

describe("recheckVerdict", () => {
  it("見つからない・在庫切れ・赤字・値上がり・OK", () => {
    expect(recheckVerdict({ found: false, inStock: false, oldPrice: 1, newPrice: 1, profitJpy: 1 })).toBe("not_found");
    expect(recheckVerdict({ found: true, inStock: false, oldPrice: 1, newPrice: 1, profitJpy: 1 })).toBe("out_of_stock");
    expect(recheckVerdict({ found: true, inStock: true, oldPrice: 1, newPrice: 2, profitJpy: -5 })).toBe("unprofitable");
    expect(recheckVerdict({ found: true, inStock: true, oldPrice: 1, newPrice: 2, profitJpy: 5 })).toBe("price_up");
    expect(recheckVerdict({ found: true, inStock: true, oldPrice: 2, newPrice: 2, profitJpy: 5 })).toBe("ok");
  });
});
