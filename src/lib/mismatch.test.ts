import { describe, expect, it } from "vitest";
import { accessoryMismatch, packMismatch, ruleMismatch, shrinkMismatch, tooCheap } from "./mismatch";

describe("accessoryMismatch（付属品・周辺機器の取り違え）", () => {
  it("本体の出品に SSD は別の商品", () => {
    expect(
      accessoryMismatch("Nintendo Switch 2 対応 SSD 1TB 拡張ストレージ", ["Nintendo Switch 2 Zelda 40th Anniversary Console No Game"]),
    ).toContain("SSD");
  });
  it("本体の出品に SD カード・microSD Express も別の商品", () => {
    const console = ["Nintendo Switch 2 Zelda 40th Anniversary Japan Only Console No Game New F/S"];
    expect(accessoryMismatch("SanDisk microSD Express カード 256GB Nintendo Switch 2 対応", console)).not.toBeNull();
    expect(accessoryMismatch("マイクロSDXC 512GB Switch2", console)).not.toBeNull();
    expect(accessoryMismatch("SDカード 1TB ニンテンドースイッチ2", console)).not.toBeNull();
    expect(accessoryMismatch("メモリーカード Switch 2 用", console)).not.toBeNull();
  });
  it("eBay 側も付属品なら問題なし", () => {
    expect(accessoryMismatch("Switch 2 専用 保護フィルム", ["Nintendo Switch 2 Screen Protector Film Japan"])).toBeNull();
  });
  it("「ケース付き」は本体に付いてくるものなので問題なし", () => {
    expect(accessoryMismatch("SUZUKI オムニコード OM-108 キャリングケース付き", ["Suzuki Omnichord OM-108"])).toBeNull();
  });
  it("普通の商品は問題なし", () => {
    expect(accessoryMismatch("カシオ G-SHOCK GA-2100SSH-4AJR", ["CASIO G-SHOCK GA-2100SSH-4AJR"])).toBeNull();
  });
});

describe("tooCheap（価格が安すぎる）", () => {
  it("eBay の 30% 未満は要注意", () => {
    // $499.99 × 150円 = 75,000円 に対して 18,280円（24%）
    expect(tooCheap(18280, 499.99, 150)).toContain("24%");
  });
  it("30% 以上なら問題なし", () => {
    expect(tooCheap(77799, 779.99, 150)).toBeNull();
  });
  it("eBay の価格が分からなければ判定しない", () => {
    expect(tooCheap(1000, null, 150)).toBeNull();
  });
});

describe("ruleMismatch", () => {
  it("どちらかに当たれば理由を返す", () => {
    expect(ruleMismatch({ jpTitle: "ポケモンカード BOX", costJpy: 3000, ebayTitles: ["Pokemon Box"], ebayUsd: 100, fxRate: 150 })).toContain("20%");
    expect(ruleMismatch({ jpTitle: "ポケモンカード BOX", costJpy: 9000, ebayTitles: ["Pokemon Box"], ebayUsd: 100, fxRate: 150 })).toBeNull();
  });
});

describe("packMismatch（BOX とバラ・パック）", () => {
  it("BOX の出品にバラ・シングル・パックは別の商品", () => {
    const box = ["Pokemon Card Mega Aura Seeker Booster Box M7 Japanese Sealed"];
    expect(packMismatch("ポケモンカード メガオーラシーカー バラ 5パック", box)).not.toBeNull();
    expect(packMismatch("ポケモンカード メガオーラシーカー 拡張パック", box)).not.toBeNull();
    expect(packMismatch("ピカチュウex SAR シングル", box)).not.toBeNull();
  });
  it("BOX の出品にバラの15枚は別の商品（BOX の字があっても）", () => {
    const box = ["Pokemon Card Booster Box Japanese Sealed"];
    expect(packMismatch("ポケモンカード まとめ売り 15枚", box)).not.toBeNull();
    expect(packMismatch("ポケモンカード 15枚セット", box)).not.toBeNull();
    expect(packMismatch("ポケモンカード BOX 開封 バラ 15枚", box)).not.toBeNull();
    expect(packMismatch("ポケモンカード BOX 未開封 シュリンク付き", box)).toBeNull();
    expect(packMismatch("ポケモンカード 拡張パック 1パック5枚入り", ["Pokemon Booster Pack Japanese"])).toBeNull();
  });
  it("鑑定済み1枚の出品に BOX は別の商品", () => {
    expect(packMismatch("ポケモンカード VSTARユニバース BOX シュリンク付き", ["Pikachu VMAX PSA 10 s12a Japanese"])).not.toBeNull();
  });
  it("BOX どうしは同じ（中身の「30パック入り」は数えない）", () => {
    expect(packMismatch("ポケモンカード VSTARユニバース BOX 10パック入り シュリンク付き", ["Pokemon VSTAR Universe s12a Booster Box Japanese"])).toBeNull();
  });
  it("1BOX と 2BOX は別", () => {
    expect(packMismatch("ワンピースカード 2BOX セット", ["One Piece Card Booster Box OP-07 Japanese"])).not.toBeNull();
  });
});

describe("shrinkMismatch（トレカ BOX のシュリンク）", () => {
  const shrink = ["Pokemon Card MEGA Aura Seeker Booster Box M7 Japanese w/Shrink"];
  const sealed = ["One Piece Card Game OP-07 Booster Box Japanese Factory Sealed"];
  it("eBay がシュリンク付きなら、国内もシュリンク付きの BOX だけ同じ", () => {
    expect(shrinkMismatch("ポケモンカード メガオーラシーカー BOX シュリンク付き", shrink)).toBeNull();
    expect(shrinkMismatch("ポケモンカード メガオーラシーカー BOX 未開封", shrink)).not.toBeNull();
    expect(shrinkMismatch("ポケモンカード メガオーラシーカー BOX シュリンクなし", shrink)).not.toBeNull();
    expect(shrinkMismatch("ポケモンカード メガオーラシーカー BOX", shrink)).not.toBeNull();
  });
  it("eBay が Sealed なら、国内はシュリンク付きか未開封", () => {
    expect(shrinkMismatch("ワンピースカード 500年後の未来 BOX 未開封", sealed)).toBeNull();
    expect(shrinkMismatch("ワンピースカード 500年後の未来 BOX テープ付き", sealed)).not.toBeNull();
  });
  it("eBay がシュリンク・Sealed と書いていなければ問わない", () => {
    expect(shrinkMismatch("ポケモンカード BOX", ["Pokemon Card Booster Box Japanese"])).toBeNull();
  });
  it("カード以外の BOX には使わない", () => {
    expect(shrinkMismatch("ガンプラ HG BOX", ["Bandai Gunpla HG Model Kit Box Sealed"])).toBeNull();
  });
});
