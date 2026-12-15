import { describe, expect, it } from "vitest";
import { extractModelNumbers, findJanInText, isValidGtin, marketFrom, titleHasModel } from "./matching";

const l = (title: string, priceUsd: number, shippingUsd: number | null = 0) => ({
  itemId: title,
  title,
  priceUsd,
  shippingUsd,
  imageUrl: null,
  url: "",
  condition: null,
  country: null,
  seller: null,
});

describe("matching helpers", () => {
  it("validates JAN/EAN check digits", () => {
    expect(isValidGtin("4521329346915")).toBe(true);
    expect(isValidGtin("4521329346914")).toBe(false);
    expect(findJanInText("ポケモンカード 151 BOX JAN:4521329346915 新品")).toBe("4521329346915");
    expect(findJanInText("在庫 1234567890123")).toBeNull();
  });

  it("extracts model numbers and skips units and noise", () => {
    expect(extractModelNumbers("SONY ワイヤレスヘッドホン WH-1000XM5 ブラック 250g")).toEqual(["WH-1000XM5"]);
    expect(extractModelNumbers("ポケモンカード 強化拡張パック SV2a 151 BOX")).toEqual(["SV2A"]);
    expect(extractModelNumbers("ポケモンカード 151 BOX 64枚 500ml")).toEqual([]);
  });

  it("matches model numbers ignoring hyphens and spaces", () => {
    expect(titleHasModel("Sony WH1000XM5 Wireless Headphones Black", "WH-1000XM5")).toBe(true);
    expect(titleHasModel("Sony WH-1000XM4", "WH-1000XM5")).toBe(false);
  });

  it("computes the market from listings including shipping", () => {
    const m = marketFrom([l("a", 100, 10), l("b", 120, 0), l("c", 90, null), l("d", 200, 0)], "p25");
    expect(m.count).toBe(4);
    expect(m.basisUsd).toBe(105);
    expect(marketFrom([l("a", 100), l("b", 200)], "median").basisUsd).toBe(150);
  });
});
