import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("./db", () => ({ db: {}, schema: {} }));
const { looksDamaged } = await import("./research");

describe("looksDamaged", () => {
  it("flags outlet / damaged box wording", () => {
    expect(looksDamaged("ちいかわ おしゃべりうさぎ「アウトレット倉庫在庫」「外箱傷み」")).toBe(true);
    expect(looksDamaged("【訳あり】ポケモンカード 151 BOX")).toBe(true);
    expect(looksDamaged("ポケモンカード 151 BOX 箱潰れ")).toBe(true);
    expect(looksDamaged("ポケモンカード 151 BOX シュリンク付き 新品")).toBe(false);
  });
});
