import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const answers: string[] = [];
const create = vi.fn(async (req: { system: string }) => ({
  stop_reason: "end_turn",
  content: [{ type: "text", text: answers.shift() ?? "{}" }],
  system: req.system,
}));
vi.mock("@anthropic-ai/sdk", () => {
  class Anthropic {
    beta = { messages: { create } };
    static AuthenticationError = class extends Error {};
    static PermissionDeniedError = class extends Error {};
    static RateLimitError = class extends Error {};
    static APIError = class extends Error {};
  }
  return { default: Anthropic };
});

const { verifySources } = await import("./ai-verify");
const ans = (verdict: string, nums: number[]) => JSON.stringify({ verdict, reason: "理由", same_candidate_numbers: nums });
const base = {
  apiKey: "k",
  model: "claude-haiku-5-5" as const,
  ebay: { title: "Nintendo Switch 2 Console", priceUsd: 499.99, condition: "new" as const, gtin: null, mpn: null, brand: null },
  offers: [{ title: "Switch 2 SSD", priceJpy: 18280, shop: "x", condition: "new" as const, platform: "yahoo" as const }],
};

describe("verifySources（AI のチェック）", () => {
  beforeEach(() => {
    create.mockClear();
    answers.length = 0;
  });
  it("1件につき AI は1回だけ", async () => {
    answers.push(ans("same", [0]));
    const r = await verifySources(base);
    expect(r.verdict).toBe("same");
    expect(r.sameIndices).toEqual([0]);
    expect(create).toHaveBeenCalledTimes(1);
  });
  it("別の商品と判定したら同じ候補は空", async () => {
    answers.push(ans("different", []));
    const r = await verifySources(base);
    expect(r.verdict).toBe("different");
    expect(r.sameIndices).toEqual([]);
  });
  it("「同じ」でも候補番号がなければ判断できない扱い", async () => {
    answers.push(ans("same", [7]));
    expect((await verifySources(base)).verdict).toBe("unsure");
  });
});
