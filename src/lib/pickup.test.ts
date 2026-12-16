import { describe, expect, it } from "vitest";
import { pickSameProducts } from "./pickup";
import type { ResearchRow } from "./research";

const row = (
  id: string,
  method: ResearchRow["match"]["method"],
  confidence: ResearchRow["match"]["confidence"],
  profit: number | null,
  ai: ResearchRow["ai"] = null,
  basisUsd: number | null = 100,
) =>
  ({
    url: id,
    match: { method, confidence, basisUsd, query: id, count: 1, sample: null, listings: [] },
    ai,
    result: { profitJpy: profit },
  }) as unknown as ResearchRow;

const verdict = (v: "same" | "different" | "unsure") => ({ verdict: v, reason: "", sameIndices: [] });

describe("pickSameProducts", () => {
  it("keeps only JAN / model matches, not keyword-wide prices", () => {
    const out = pickSameProducts([
      row("kw", "keyword", "low", 5000),
      row("jan", "jan", "high", 1000),
      row("model", "model", "mid", 2000),
      row("manual", "manual", "mid", 3000),
      row("none", "none", "none", null, null, null),
    ]);
    expect(out.map((r) => r.url)).toEqual(["jan", "model"]);
  });

  it("drops AI 'different', and puts AI 'same' first", () => {
    const out = pickSameProducts([
      row("jan-diff", "jan", "high", 9000, verdict("different")),
      row("model-low", "model", "low", 100, verdict("same")),
      row("jan", "jan", "high", 500, verdict("unsure")),
    ]);
    expect(out.map((r) => r.url)).toEqual(["model-low", "jan"]);
  });

  it("sorts by confidence then profit", () => {
    const out = pickSameProducts([
      row("m1", "model", "mid", 3000),
      row("j1", "jan", "high", 100),
      row("j2", "jan", "high", 800),
    ]);
    expect(out.map((r) => r.url)).toEqual(["j2", "j1", "m1"]);
  });

  it("returns empty when nothing matched", () => {
    expect(pickSameProducts([row("kw", "keyword", "low", 5000)])).toEqual([]);
  });
});
