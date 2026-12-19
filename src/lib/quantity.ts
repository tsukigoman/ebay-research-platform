/**
 * 国内の商品と eBay の出品で「数量・セット内容」が違いそうなところを見つける（API を呼ばない純粋な処理）
 *
 * 例：国内「【10パック】拡張パック」⇔ eBay「Booster Box」→ BOX（まとめ売り）の可能性
 *     国内「バラ」「シングル」「PSA10」（カード1枚）⇔ eBay「Booster Box」→ 別の商品
 *     国内「2BOX セット」⇔ eBay「1 box」、国内「1カートン」⇔ eBay「box」など
 *
 * 商品名から「単位（カートン／BOX／パック）」と「数」を読み取り、どちらも読めたときだけ比べる。
 * BOX の商品名にある「30パック入り」は中身の数なので、数量としては数えない。
 */
export type QtyUnit = "carton" | "box" | "pack" | "single";
export type Quantity = { unit: QtyUnit; count: number; label: string };

const UNIT_LABEL: Record<QtyUnit, string> = { carton: "カートン", box: "BOX", pack: "パック", single: "枚（カードのバラ）" };

const N = "(?<![\\d.])(\\d{1,2})";
const SP = "\\s*";

function firstNumber(t: string, patterns: string[]): number | null {
  for (const p of patterns) {
    const m = t.match(new RegExp(p, "i"));
    if (m) {
      const n = Number(m[1]);
      if (n > 0 && n < 100) return n;
    }
  }
  return null;
}

/** 「2個セット」「x2」「Lot of 3」「set of 2」などのまとめ数 */
function lotCount(t: string): number | null {
  return firstNumber(t, [
    `${N}${SP}(?:個|点|コ)${SP}セット`,
    `(?:lot|set)${SP}of${SP}${N}\\b`,
    `(?:^|[\\s【\\[(（])[x×]${SP}${N}(?![\\d])`,
    `(?:^|[\\s【\\[(（])${N}${SP}[x×](?=\\s|$|[】\\])）])`,
  ]);
}

// カードをバラで売っている印（BOX の字があっても、これがあれば中身のバラ売り）。「未開封」は除く
const LOOSE = /バラ|シングル|(?<!未)開封|まとめ売り|オリパ|\bsingles?\b|\b(?:PSA|BGS|CGC)\s?\d|graded|\bloose\b/i;
// 「15枚」のような枚数（「5枚入り」は中身の数なので除く）
const CARDS = /(?<![\d.])(\d{1,3})\s*枚(?!\s*入)/;

export function readQuantity(title: string): Quantity | null {
  const t = title.normalize("NFKC").replace(/\s+/g, " ");
  const lot = lotCount(t);

  if (LOOSE.test(t)) {
    const n = Number(t.match(CARDS)?.[1] ?? 1) || 1;
    return { unit: "single", count: n, label: `${n}${UNIT_LABEL.single}` };
  }

  if (/カートン|carton|\bcase\b/i.test(t)) {
    const n = firstNumber(t, [`${N}${SP}(?:カートン|cartons?|cases?)`]) ?? lot ?? 1;
    return { unit: "carton", count: n, label: `${n}${UNIT_LABEL.carton}` };
  }
  if (/box|ボックス/i.test(t)) {
    const n = firstNumber(t, [`${N}${SP}(?:box(?:es)?|ボックス)`, `(?:box|ボックス)${SP}[x×]${SP}${N}(?!\\d)`]) ?? lot ?? 1;
    return { unit: "box", count: n, label: `${n}${UNIT_LABEL.box}` };
  }
  if (/パック|packs?\b/i.test(t)) {
    const n =
      firstNumber(t, [
        `${N}${SP}(?:パック|packs?\\b|pk\\b)`,
        `(?:パック|packs?)${SP}[x×]${SP}${N}(?!\\d)`,
      ]) ?? lot ?? 1;
    return { unit: "pack", count: n, label: `${n}${UNIT_LABEL.pack}` };
  }
  // 「15枚」など枚数だけ書いてあるもの（BOX・パックの字がないとき）はカードのバラ
  const cards = t.match(CARDS);
  if (cards) {
    const n = Number(cards[1]);
    return { unit: "single", count: n, label: `${n}${UNIT_LABEL.single}` };
  }
  return null;
}

export type QtyWarning = {
  /** 画面に出す短い注意（日本語） */
  message: string;
  /** 違いがあった eBay 出品の件数／数量が読めた件数 */
  differing: number;
  compared: number;
};

/**
 * 国内の商品名と、照合に使った eBay の出品タイトルを比べる。
 * 数量が読めた出品のうち半分以上が違うときに注意を出す。
 */
export function compareQuantity(jpTitle: string, ebayTitles: string[]): QtyWarning | null {
  const jp = readQuantity(jpTitle);
  if (!jp) return null;
  const read = ebayTitles.map(readQuantity).filter((q): q is Quantity => q !== null);
  if (read.length === 0) return null;
  const diff = read.filter((q) => q.unit !== jp.unit || q.count !== jp.count);
  if (diff.length * 2 < read.length) return null;
  // いちばん多い eBay 側の数量を代表として表示
  const counts = new Map<string, number>();
  for (const q of diff) counts.set(q.label, (counts.get(q.label) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const of = read.length > 1 ? `（eBay ${read.length}件中${diff.length}件）` : "";
  return {
    message: `数量が違う可能性：国内は「${jp.label}」、eBay は「${top}」${of}。eBay の価格は別の数量の値段かもしれません`,
    differing: diff.length,
    compared: read.length,
  };
}

/** これ以上の利益率は「うますぎる」ので要確認とする（%） */
export const SUSPICIOUS_MARGIN_PCT = 40;
