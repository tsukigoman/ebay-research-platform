/**
 * 出品の下書きの決まったルール（API を使わない純粋な処理。画面とサーバーの両方で使う）
 */

/** タイトルを eBay の上限（80文字）に収める（単語の途中で切らない） */
export function fitTitle(t: string, max = 80): string {
  const s = t.replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  const i = cut.lastIndexOf(" ");
  return (i > 40 ? cut.slice(0, i) : s.slice(0, max)).trim();
}

/** 改行区切りの画像 URL（https のみ・最大24枚） */
export function parseImageUrls(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/\s+/)
        .map((s) => s.trim())
        .filter((s) => /^https:\/\/\S+$/i.test(s)),
    ),
  ].slice(0, 24);
}

export type Aspect = { name: string; value: string };

/** [{name, value}] → eBay の形 { name: [value, ...] } */
export function aspectsToRecord(list: Aspect[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const a of list) {
    const n = a.name.trim();
    const v = a.value.trim();
    if (!n || !v) continue;
    const vals = (out[n] ??= []);
    if (!vals.includes(v)) vals.push(v);
  }
  return out;
}

export function parseAspects(json: string): Aspect[] {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v)
      ? v
          .filter((a): a is Aspect => !!a && typeof a.name === "string" && typeof a.value === "string")
          .map((a) => ({ name: a.name, value: a.value }))
      : [];
  } catch {
    return [];
  }
}

/** 名前の配列（JSON）。壊れていれば空 */
export function parseNames(json: string): string[] {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export type DraftCheckInput = {
  titleEn: string;
  descriptionEn: string;
  categoryId: string | null;
  imageUrls: string;
  aspects: Aspect[];
  requiredAspects: string[];
  priceUsd: number;
  quantity: number;
};

/** eBay に下書き保存する前に足りないものを日本語で返す（空なら OK） */
export function draftProblems(d: DraftCheckInput): string[] {
  const p: string[] = [];
  if (!d.titleEn.trim()) p.push("英語タイトルを入れてください");
  else if (d.titleEn.length > 80) p.push(`英語タイトルは80文字までです（今 ${d.titleEn.length} 文字）`);
  if (!d.descriptionEn.trim()) p.push("説明文を入れてください");
  if (!d.categoryId) p.push("カテゴリを選んでください");
  if (!parseImageUrls(d.imageUrls).length) p.push("画像の URL（https://…）を1つ以上入れてください");
  if (!(d.priceUsd > 0)) p.push("eBay の販売価格が入っていません");
  if (!(d.quantity >= 1)) p.push("数量は1以上にしてください");
  const filled = new Set(d.aspects.filter((a) => a.value.trim()).map((a) => a.name));
  const missing = d.requiredAspects.filter((n) => !filled.has(n));
  if (missing.length) p.push(`必須の商品情報が空です：${missing.join(", ")}`);
  return p;
}
