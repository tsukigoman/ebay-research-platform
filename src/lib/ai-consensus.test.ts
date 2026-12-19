import { describe, expect, it } from "vitest";
import { combineReviews, type AiReview } from "./ai-consensus";

const inv = (v: AiReview["verdict"], idx: number[] = [], reason = "r1"): AiReview => ({ role: "investigator", verdict: v, reason, sameIndices: idx });
const aud = (v: AiReview["verdict"], idx: number[] = [], reason = "r2"): AiReview => ({ role: "auditor", verdict: v, reason, sameIndices: idx });

describe("combineReviews（調査員と検証役の判定を合わせる）", () => {
  it("2人とも同じと言った候補だけを使う", () => {
    const r = combineReviews(inv("same", [0, 1, 2]), aud("same", [1, 2, 3]));
    expect(r.verdict).toBe("same");
    expect(r.sameIndices).toEqual([1, 2]);
    expect(r.reason).toContain("調査員");
    expect(r.reason).toContain("検証役");
  });
  it("同じと見た候補が重ならなければ「判断できない」", () => {
    const r = combineReviews(inv("same", [0]), aud("same", [1]));
    expect(r.verdict).toBe("unsure");
    expect(r.sameIndices).toEqual([]);
  });
  it("1人でも別の商品と言えば別の商品（取り違えを出さない）", () => {
    expect(combineReviews(inv("same", [0]), aud("different")).verdict).toBe("different");
    expect(combineReviews(inv("different"), aud("same", [0])).verdict).toBe("different");
    expect(combineReviews(inv("same", [0]), aud("different")).reason).toContain("意見が分かれた");
  });
  it("片方が判断できなければ「判断できない」", () => {
    expect(combineReviews(inv("same", [0]), aud("unsure")).verdict).toBe("unsure");
  });
  it("どちらかが失敗したらエラー", () => {
    const r = combineReviews(inv("same", [0]), aud("error", [], "キーが正しくありません"));
    expect(r.verdict).toBe("error");
    expect(r.reason).toBe("キーが正しくありません");
  });
});
