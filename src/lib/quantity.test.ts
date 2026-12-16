import { describe, expect, it } from "vitest";
import { compareQuantity, readQuantity } from "./quantity";

describe("readQuantity", () => {
  it("reads packs, boxes and cartons", () => {
    expect(readQuantity("クリスマスラッピング対応【10パック】ポケモンカードゲーム MEGA 拡張パック 30th CELEBRATION")).toMatchObject({ unit: "pack", count: 10 });
    expect(readQuantity("Pokemon Card 30th Celebration Booster Box Japanese Sealed")).toMatchObject({ unit: "box", count: 1 });
    expect(readQuantity("ポケモンカード 151 BOX 20パック入り シュリンク付き")).toMatchObject({ unit: "box", count: 1 });
    expect(readQuantity("ワンピースカード 新時代の主役 2BOX セット")).toMatchObject({ unit: "box", count: 2 });
    expect(readQuantity("Pokemon 151 booster box x3 japanese")).toMatchObject({ unit: "box", count: 3 });
    expect(readQuantity("1カートン 12BOX入り")).toMatchObject({ unit: "carton", count: 1 });
    expect(readQuantity("Pokemon 151 Japanese 5 packs")).toMatchObject({ unit: "pack", count: 5 });
    expect(readQuantity("拡張パック バトルパートナーズ")).toMatchObject({ unit: "pack", count: 1 });
    expect(readQuantity("SONY WH-1000XM5 ブラック")).toBeNull();
  });
});

describe("compareQuantity", () => {
  it("flags 10 packs vs a booster box", () => {
    const w = compareQuantity("【10パック】ポケモンカードゲーム MEGA 拡張パック 30th CELEBRATION", [
      "Pokemon Card Game 30th Celebration Booster Box Japanese",
      "Pokemon 30th CELEBRATION box sealed",
      "Pokemon 30th Celebration 10 packs",
    ]);
    expect(w?.message).toContain("10パック");
    expect(w?.message).toContain("1BOX");
    expect(w?.differing).toBe(2);
  });

  it("stays quiet when quantities agree or cannot be read", () => {
    expect(compareQuantity("ポケモンカード 151 BOX 新品", ["Pokemon 151 Booster Box Japanese"])).toBeNull();
    expect(compareQuantity("ポケモンカード 151 BOX", ["Pokemon 151 Japanese sealed"])).toBeNull();
    expect(compareQuantity("SONY WH-1000XM5", ["Sony WH-1000XM5 box"])).toBeNull();
  });

  it("flags different box counts", () => {
    expect(compareQuantity("新時代の主役 2BOX セット", ["One Piece OP-05 booster box"])?.message).toContain("2BOX");
  });
});
