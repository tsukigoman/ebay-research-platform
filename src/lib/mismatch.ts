/**
 * 別の商品の取り違えを、お金をかけずにルールで見つける（API を呼ばない純粋な処理）
 *
 * 1. 付属品・周辺機器：国内の商品名が「ケース」「SSD」「専用」など付属品らしいのに、eBay 側は本体
 *    （例：Switch 2 本体の出品 ⇔ Switch 2 対応 SSD）
 * 2. 数量・セット内容：BOX ⇔ パック・バラ・シングル、1BOX ⇔ 2BOX、BOX ⇔ カートンなど（トレカで多い）
 * 3. 価格が安すぎる：国内の仕入れ値（送料込み）が eBay の販売価格の 30% 未満
 *    （まともな商品なら、ここまでの差はまずない。付属品・ソフト・1パックなど別の商品のことが多い）
 */

import { compareQuantity } from "./quantity";

// 付属品・周辺機器・中身なしを表す語（日本語の商品名）
const JP_ACCESSORY =
  /(ケース|カバー|フィルム|保護|スリーブ|ローダー|空箱|箱のみ|外箱のみ|説明書のみ|ケーブル|充電器|充電スタンド|アダプタ|SSD|micro ?SD|マイクロSD|SDカード|SDXC|SDHC|SD ?Express|メモリー?カード|ストレージ|スタンド|専用|互換|交換用|替え|ストラップ|パーツ|部品|ポーチ|収納|スキンシール|グリップ)/i;
// 「キャリングケース付き」「専用ケース同梱」のように、本体に付いてくるものは除く
const INCLUDED = /\S*?(付き|付属|同梱|セット)/g;
// eBay の英語タイトルで、付属品そのものを売っていることを表す語
const EN_ACCESSORY =
  /\b(case|cover|film|protector|sleeves?|loader|empty box|box only|cable|charger|adapter|ssd|micro ?sd|sd ?card|sdxc|memory card|storage|stand|compatible|replacement|strap|parts?|pouch|skin|grip)\b/i;

/** 国内の商品が付属品・周辺機器なのに、eBay は本体らしいとき、その理由（違わなければ null） */
export function accessoryMismatch(jpTitle: string, ebayTitles: string[]): string | null {
  const jp = jpTitle.normalize("NFKC").replace(INCLUDED, " ");
  const m = jp.match(JP_ACCESSORY);
  if (!m || !ebayTitles.length) return null;
  if (ebayTitles.some((t) => EN_ACCESSORY.test(t.normalize("NFKC")))) return null;
  return `国内の商品は「${m[1]}」（付属品・周辺機器）のようですが、eBay は本体の出品です`;
}

/** 仕入れ値（送料込み）が eBay の販売価格の何割未満なら「安すぎる」とするか */
export const TOO_CHEAP_RATIO = 0.3;

/** 仕入れ値が eBay の販売価格に比べて安すぎるとき、その理由（問題なければ null） */
export function tooCheap(costJpy: number, ebayUsd: number | null, fxRate: number): string | null {
  if (!ebayUsd || ebayUsd <= 0 || !(costJpy > 0) || !(fxRate > 0)) return null;
  const ratio = costJpy / (ebayUsd * fxRate);
  if (ratio >= TOO_CHEAP_RATIO) return null;
  return `仕入れ値が eBay の販売価格の ${Math.round(ratio * 100)}% しかありません。付属品・ソフト・小分けなど別の商品の可能性が高いです`;
}

/** BOX とパック・バラなど、数量・セット内容が違うとき、その理由（違わなければ null） */
export function packMismatch(jpTitle: string, ebayTitles: string[]): string | null {
  return compareQuantity(jpTitle, ebayTitles)?.message ?? null;
}

/** ルールをまとめて確認（最初に見つかった理由）。価格が分からないときは価格のルールは使わない */
export function ruleMismatch(o: {
  jpTitle: string;
  costJpy: number;
  ebayTitles: string[];
  ebayUsd: number | null;
  fxRate: number;
}): string | null {
  return (
    accessoryMismatch(o.jpTitle, o.ebayTitles) ?? packMismatch(o.jpTitle, o.ebayTitles) ?? tooCheap(o.costJpy, o.ebayUsd, o.fxRate)
  );
}
