import { describe, expect, it } from "vitest";
import { canTransition } from "../status";
import { decideWithoutAi, isDue, judgeProfit, needsAi, statusAfterVerify } from "./rules";

const base = { matchMethod: null, jan: null, ebayQuery: "SV2a", history: [] };

describe("decideWithoutAi", () => {
  it("JAN 一致なら合格", () => {
    expect(decideWithoutAi({ ...base, matchMethod: "jan", jan: "4521329350000" })?.verdict).toBe("same");
  });
  it("型番一致だけでは決めない（AI か人が確認）", () => {
    expect(decideWithoutAi({ ...base, matchMethod: "model" })).toBeNull();
  });
  it("リサーチ時の AI 判定「同じ」を使う", () => {
    expect(decideWithoutAi({ ...base, history: [{ verdict: "same", method: "ai" }] })?.method).toBe("ai");
  });
  it("人の確認が最優先（JAN 一致でも別商品と言われたら別商品）", () => {
    const r = decideWithoutAi({
      ...base,
      matchMethod: "jan",
      jan: "4521329350000",
      history: [{ verdict: "different", method: "manual" }],
    });
    expect(r).toMatchObject({ verdict: "different", method: "manual" });
  });
});

describe("needsAi", () => {
  it("AI に聞いたことがある商品は聞き直さない", () => {
    expect(needsAi({ ...base, history: [{ verdict: "unsure", method: "ai" }] })).toBe(false);
    expect(needsAi(base)).toBe(true);
    expect(needsAi({ ...base, ebayQuery: null })).toBe(false);
  });
});

describe("statusAfterVerify", () => {
  it("同じ→検証済、別→除外、不明→そのまま", () => {
    expect(statusAfterVerify("same")).toBe("verified");
    expect(statusAfterVerify("different")).toBe("excluded");
    expect(statusAfterVerify("unsure")).toBeNull();
  });
});

describe("judgeProfit", () => {
  const ok = {
    profitJpy: 3000,
    marginPct: 20,
    inStock: true,
    shippingOutOfRange: false,
    priceUsd: 100,
    sourcePriceJpy: 8000,
    minProfit: 2000,
    minMargin: 15,
  };
  it("基準を満たせば合格", () => expect(judgeProfit(ok).passed).toBe(true));
  it("純利益不足", () => expect(judgeProfit({ ...ok, profitJpy: 1500 })).toMatchObject({ passed: false }));
  it("利益率不足", () => expect(judgeProfit({ ...ok, marginPct: 10 }).reason).toContain("利益率"));
  it("在庫切れは不合格", () => expect(judgeProfit({ ...ok, inStock: false }).reason).toContain("在庫切れ"));
  it("送料表外は不合格", () => expect(judgeProfit({ ...ok, shippingOutOfRange: true }).passed).toBe(false));
});

describe("canTransition", () => {
  it("自動の担当は出品・購入へ進めない", () => {
    expect(canTransition("profit_ok", "listed", "profit")).toBe(false);
    expect(canTransition("sold", "purchased", "verify")).toBe(false);
  });
  it("検証は候補だけ、利益計算は検証済・利益OKだけ動かす", () => {
    expect(canTransition("candidate", "verified", "verify")).toBe(true);
    expect(canTransition("listed", "verified", "verify")).toBe(false);
    expect(canTransition("verified", "profit_ok", "profit")).toBe(true);
    expect(canTransition("profit_ok", "verified", "profit")).toBe(true);
    expect(canTransition("listed", "verified", "profit")).toBe(false);
  });
});

describe("isDue", () => {
  const t0 = Date.parse("2026-12-16T00:00:00Z");
  it("初回はすぐ実行", () => expect(isDue(null, 30, t0)).toBe(true));
  it("間隔が過ぎたら実行", () => {
    expect(isDue("2026-12-15T23:40:00Z", 30, t0)).toBe(false);
    expect(isDue("2026-12-15T23:30:00Z", 30, t0)).toBe(true);
  });
  it("5分より短い間隔にはしない", () => expect(isDue("2026-12-15T23:58:00Z", 1, t0)).toBe(false));
});
