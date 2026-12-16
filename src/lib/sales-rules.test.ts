import { describe, expect, it } from "vitest";
import { canTransition } from "./status";
import { matchOrderToProduct, salesCheckSince, soldMessage } from "./sales-rules";

describe("salesCheckSince", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  it("初回は24時間前から", () => expect(salesCheckSince(null, now)).toBe("2026-12-15T12:00:00.000Z"));
  it("前回の10分前から（取りこぼし防止）", () => expect(salesCheckSince("2026-12-16T11:45:00Z", now)).toBe("2026-12-16T11:35:00.000Z"));
});

describe("matchOrderToProduct", () => {
  const drafts = [
    { productId: 3, sku: "JP-3", listingId: "1100000003" },
    { productId: 7, sku: "JP-7", listingId: "1100000007" },
  ];
  it("SKU で見つける", () => expect(matchOrderToProduct({ sku: "JP-7", legacyItemId: null }, drafts)).toBe(7));
  it("出品番号で見つける", () => expect(matchOrderToProduct({ sku: null, legacyItemId: "1100000003" }, drafts)).toBe(3));
  it("ほかで出品した商品は null", () => expect(matchOrderToProduct({ sku: "ABC", legacyItemId: "999" }, drafts)).toBeNull());
});

describe("soldMessage", () => {
  it("注文ページと仕入れ先のリンクを入れ、購入は人がする旨を書く", () => {
    const m = soldMessage([{ orderId: "12-34", title: "Pokemon 151 Box", quantity: 1, totalUsd: 150, supplierUrl: "https://store.shopping.yahoo.co.jp/x", matched: true }]);
    expect(m.subject).toContain("売れました");
    expect(m.text).toContain("orderid=12-34");
    expect(m.text).toContain("https://store.shopping.yahoo.co.jp/x");
    expect(m.text).toContain("自動では行いません");
  });
});

describe("売れ行きチェックの状態遷移", () => {
  it("出品中→売れた→仕入れ待ちだけ。購入済みへは進めない", () => {
    expect(canTransition("listed", "sold", "sales")).toBe(true);
    expect(canTransition("sold", "awaiting_purchase", "sales")).toBe(true);
    expect(canTransition("awaiting_purchase", "purchased", "sales")).toBe(false);
    expect(canTransition("profit_ok", "sold", "sales")).toBe(false);
  });
});
