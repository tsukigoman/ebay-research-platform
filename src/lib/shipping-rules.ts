/** 入荷・発送の決まったルール（API・DB を使わない純粋な処理） */

export const INBOUND_CARRIERS = {
  yamato: "ヤマト運輸",
  sagawa: "佐川急便",
  japanpost: "日本郵便",
  other: "その他",
} as const;
export type InboundCarrier = keyof typeof INBOUND_CARRIERS;

/** 追跡番号から数字・英字以外（ハイフン・空白）を取る */
export function normalizeTracking(s: string): string {
  return s.normalize("NFKC").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
}

/** 配送会社の公式の追跡ページ（状況はページで確認する。自動で読み取りはしない） */
export function inboundTrackingUrl(carrier: string | null, tracking: string | null): string | null {
  const t = tracking ? normalizeTracking(tracking) : "";
  if (!t) return null;
  switch (carrier) {
    case "yamato":
      return `https://jizen.kuronekoyamato.co.jp/jizen/servlet/crjz.b.NQ0010?id=${t}`;
    case "sagawa":
      return `https://k2k.sagawa-exp.co.jp/p/web/okurijosearch.do?okurijoNo=${t}`;
    case "japanpost":
      return `https://trackings.post.japanpost.jp/services/srv/search/direct?reqCodeNo1=${t}&locale=ja`;
    default:
      return null;
  }
}

/**
 * 発送方法。upload=アプリから eBay に追跡番号を登録する / auto=配送サービス（SpeedPAK・eLogi など）が自動で登録する
 * code は eBay の配送会社コード
 */
export const SHIP_METHODS = [
  { id: "auto", label: "SpeedPAK・eLogi など（追跡番号はサービスが自動で eBay に登録）", code: null },
  { id: "JapanPost", label: "日本郵便（国際郵便・EMS など）", code: "JapanPost" },
  { id: "FedEx", label: "FedEx", code: "FedEx" },
  { id: "DHL", label: "DHL", code: "DHL" },
  { id: "UPS", label: "UPS", code: "UPS" },
  { id: "Other", label: "その他", code: "Other" },
] as const;
export type ShipMethodId = (typeof SHIP_METHODS)[number]["id"];

export function shipMethod(id: string) {
  return SHIP_METHODS.find((m) => m.id === id) ?? null;
}

/** 国コード → 英語の国名（インボイス用。よく使う国だけ。ほかはコードのまま） */
const COUNTRIES: Record<string, string> = {
  US: "United States",
  GB: "United Kingdom",
  CA: "Canada",
  AU: "Australia",
  DE: "Germany",
  FR: "France",
  IT: "Italy",
  ES: "Spain",
  NL: "Netherlands",
  SG: "Singapore",
  HK: "Hong Kong",
  TW: "Taiwan",
  KR: "South Korea",
  NZ: "New Zealand",
  JP: "Japan",
};
export function countryName(code: string): string {
  return COUNTRIES[code] ?? code;
}

/** 宛名（英語の住所の並び） */
export function addressLines(a: {
  fullName: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  stateOrProvince: string | null;
  postalCode: string | null;
  countryCode: string;
}): string[] {
  return [
    a.fullName,
    a.addressLine1,
    a.addressLine2,
    [a.city, a.stateOrProvince, a.postalCode].filter(Boolean).join(", "),
    countryName(a.countryCode).toUpperCase(),
  ].filter((x): x is string => !!x && x.trim() !== "");
}
