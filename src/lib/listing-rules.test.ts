import { describe, expect, it } from "vitest";
import { aspectsToRecord, draftProblems, fitTitle, parseAspects, parseImageUrls } from "./listing-rules";

describe("fitTitle", () => {
  it("80文字に収め、単語の途中で切らない", () => {
    const t = fitTitle("Pokemon Card Game Scarlet & Violet Expansion Pack 151 Booster Box Japanese Sealed New From Japan");
    expect(t.length).toBeLessThanOrEqual(80);
    expect(t.endsWith(" ")).toBe(false);
    expect("Pokemon Card Game Scarlet & Violet Expansion Pack 151 Booster Box Japanese Sealed New From Japan").toContain(t);
  });
  it("短ければそのまま", () => expect(fitTitle("  Sony  WH-1000XM5 ")).toBe("Sony WH-1000XM5"));
});

describe("parseImageUrls", () => {
  it("https だけ・重複なし", () => {
    expect(parseImageUrls("https://a/1.jpg\nhttp://b/2.jpg\n\nhttps://a/1.jpg https://c/3.png")).toEqual([
      "https://a/1.jpg",
      "https://c/3.png",
    ]);
  });
});

describe("aspects", () => {
  it("同じ名前はまとめ、空は除く", () => {
    expect(
      aspectsToRecord([
        { name: "Brand", value: "Sony" },
        { name: "Color", value: "Black" },
        { name: "Color", value: "Silver" },
        { name: "MPN", value: " " },
      ]),
    ).toEqual({ Brand: ["Sony"], Color: ["Black", "Silver"] });
  });
  it("壊れた JSON は空", () => expect(parseAspects("{")).toEqual([]));
});

describe("draftProblems", () => {
  const ok = {
    titleEn: "Sony WH-1000XM5 Headphones Black Japan",
    descriptionEn: "New.",
    categoryId: "112529",
    imageUrls: "https://example.com/a.jpg",
    aspects: [{ name: "Brand", value: "Sony" }],
    requiredAspects: ["Brand"],
    priceUsd: 300,
    quantity: 1,
  };
  it("そろっていれば OK", () => expect(draftProblems(ok)).toEqual([]));
  it("足りないものを全部出す", () => {
    const p = draftProblems({ ...ok, imageUrls: "", categoryId: null, aspects: [], titleEn: "x".repeat(81) });
    expect(p).toHaveLength(4);
    expect(p.join()).toContain("Brand");
  });
});
