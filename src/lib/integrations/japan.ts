/**
 * 国内の仕入れ先検索（公式 API）
 * - 楽天市場 商品検索 API（2026年の新仕様：applicationId + accessKey、許可サイトの Referer/Origin が必要）
 * - Yahoo!ショッピング 商品検索 API v3（appid = Client ID、1秒に1回まで）
 *   https://developer.yahoo.co.jp/webapi/shopping/v3/itemsearch.html
 */

export type JapanOffer = {
  platform: "rakuten" | "yahoo" | "amazon";
  title: string;
  priceJpy: number;
  /** 送料無料なら 0、送料別・不明なら null */
  shippingJpy: number | null;
  /** 送料の状態（画面表示用）。例：送料別・条件付き送料無料 */
  shippingLabel?: string;
  /** JAN コード（取れる場合のみ） */
  jan?: string | null;
  url: string;
  imageUrl: string | null;
  inStock: boolean;
  shop: string | null;
  condition: "new" | "used";
};

type Fetch = typeof fetch;

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** API が返す「&amp;amp;」のような二重・三重にエスケープされた文字を元に戻す */
export function decodeEntities(s: string): string {
  let prev = "";
  let cur = s;
  for (let i = 0; i < 4 && cur !== prev; i++) {
    prev = cur;
    cur = cur.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
      }
      return NAMED[e.toLowerCase()] ?? m;
    });
  }
  return cur;
}

/** 除外ワード（スペース・読点区切り）のどれかを商品名に含むか */
export function hasExcludedWord(title: string, words: string): boolean {
  const t = normalizeForMatch(title).replace(/\s/g, "");
  return normalizeForMatch(words)
    .split(/[\s,、]+/)
    .filter(Boolean)
    .some((w) => t.includes(w));
}

/** トレカのシングルカードによくある「030/049」のようなカード番号を含むか */
export function looksLikeSingleCard(title: string): boolean {
  return /(?<!\d)\d{3}\/\d{3}(?!\d)/.test(title.normalize("NFKC"));
}

// テスト用に差し替え可能（通常は設定不要）
const RAKUTEN_BASE = process.env.RAKUTEN_API_BASE ?? "https://openapi.rakuten.co.jp";
const YAHOO_BASE = process.env.YAHOO_API_BASE ?? "https://shopping.yahooapis.jp";

// ---------- 楽天 ----------

export const RAKUTEN_DEFAULT_VERSION = "20260701";

type RakutenItem = {
  itemName?: string;
  itemPrice?: number | string;
  itemUrl?: string;
  availability?: number;
  postageFlag?: number;
  shopName?: string;
  mediumImageUrls?: (string | { imageUrl?: string })[];
};

/** formatVersion 1（Items[].Item）と 2（Items[]）、小文字の items のどれでも読めるようにする */
export function parseRakuten(json: unknown): JapanOffer[] {
  const j = json as { Items?: unknown[]; items?: unknown[] };
  const list = (j.Items ?? j.items ?? []) as (RakutenItem | { Item?: RakutenItem })[];
  return list
    .map((x) => ("Item" in x && x.Item ? x.Item : (x as RakutenItem)))
    .filter((it) => it.itemName && it.itemPrice !== undefined)
    .map((it) => {
      const img = it.mediumImageUrls?.[0];
      return {
        platform: "rakuten" as const,
        title: decodeEntities(it.itemName!),
        priceJpy: Number(it.itemPrice),
        // postageFlag: 0 = 送料込み、1 = 送料別
        shippingJpy: it.postageFlag === 0 ? 0 : null,
        shippingLabel: it.postageFlag === 0 ? "送料込み" : "送料別",
        url: it.itemUrl ?? "",
        imageUrl: typeof img === "string" ? img : (img?.imageUrl ?? null),
        inStock: it.availability !== 0,
        shop: it.shopName ? decodeEntities(it.shopName) : null,
        condition: "new" as const,
      };
    });
}

export async function searchRakuten(
  opts: {
    appId: string;
    accessKey: string;
    referer: string;
    keyword: string;
    version?: string;
    hits?: number;
    minPriceJpy?: number;
    freeShippingOnly?: boolean;
  },
  f: Fetch = fetch,
): Promise<JapanOffer[]> {
  const version = opts.version || RAKUTEN_DEFAULT_VERSION;
  const qs = new URLSearchParams({
    applicationId: opts.appId,
    accessKey: opts.accessKey,
    keyword: opts.keyword,
    hits: String(opts.hits ?? 30),
    sort: "standard",
    availability: "1",
    format: "json",
    formatVersion: "2",
  });
  if (opts.minPriceJpy && opts.minPriceJpy > 0) qs.set("minPrice", String(Math.floor(opts.minPriceJpy)));
  if (opts.freeShippingOnly) qs.set("postageFlag", "1");
  const origin = new URL(opts.referer).origin;
  const res = await f(`${RAKUTEN_BASE}/ichibams/api/IchibaItem/Search/${version}?${qs}`, {
    headers: { accessKey: opts.accessKey, Referer: opts.referer, Origin: origin },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`楽天の検索に失敗しました（${res.status}）：${rakutenError(json)}`);
  return parseRakuten(json);
}

function rakutenError(json: unknown): string {
  const j = json as {
    error?: string;
    error_description?: string;
    errors?: { errorMessage?: string };
  };
  const msg = j.errors?.errorMessage ?? j.error_description ?? j.error ?? "不明なエラー";
  if (msg.includes("REFERRER") || msg.includes("REFERER") || msg.toLowerCase().includes("authentication"))
    return `${msg}（楽天のアプリ設定の「許可されたWebサイト」と、この画面の「楽天に登録したサイトURL」を一致させてください）`;
  return msg;
}

// ---------- Yahoo! ----------

type YahooHit = {
  name?: string;
  price?: number;
  url?: string;
  inStock?: boolean;
  image?: { medium?: string; small?: string };
  condition?: string;
  shipping?: { code?: number; name?: string };
  janCode?: string;
  seller?: { name?: string };
};

export function parseYahoo(json: unknown): JapanOffer[] {
  const hits = ((json as { hits?: YahooHit[] }).hits ?? []).filter((h) => h.name && h.price !== undefined);
  return hits.map((h) => ({
    platform: "yahoo" as const,
    title: decodeEntities(h.name!),
    priceJpy: Number(h.price),
    // shipping.code: 1 = 設定なし（送料別）、2 = 送料無料、3 = 条件付き送料無料。送料の金額は API では取れない
    shippingJpy: h.shipping?.code === 2 ? 0 : null,
    shippingLabel: h.shipping?.code === 2 ? "送料無料" : h.shipping?.code === 3 ? "条件付き送料無料" : "送料別",
    jan: h.janCode && /^\d{8,14}$/.test(h.janCode) ? h.janCode : null,
    url: h.url ?? "",
    imageUrl: h.image?.medium ?? h.image?.small ?? null,
    inStock: h.inStock !== false,
    shop: h.seller?.name ? decodeEntities(h.seller.name) : null,
    condition: h.condition === "used" ? ("used" as const) : ("new" as const),
  }));
}

export async function searchYahoo(
  opts: {
    clientId: string;
    keyword: string;
    condition?: "new" | "used" | "any";
    results?: number;
    minPriceJpy?: number;
    /** 送料無料の商品だけ */
    freeShippingOnly?: boolean;
  },
  f: Fetch = fetch,
): Promise<JapanOffer[]> {
  const qs = new URLSearchParams({
    appid: opts.clientId,
    query: opts.keyword,
    results: String(opts.results ?? 50),
    // 安い順だと 1円の関連グッズ（スリーブ・シングルカード等）ばかりになるため、関連度順で取って後で利益順に並べる
    sort: "-score",
    in_stock: "true",
  });
  if (opts.minPriceJpy && opts.minPriceJpy > 0) qs.set("price_from", String(Math.floor(opts.minPriceJpy)));
  if (opts.condition === "new" || opts.condition === "used") qs.set("condition", opts.condition);
  if (opts.freeShippingOnly) qs.set("shipping", "free");
  const res = await f(`${YAHOO_BASE}/ShoppingWebService/V3/itemSearch?${qs}`);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (json as { Error?: { Message?: string } }).Error?.Message;
    throw new Error(`Yahoo! の検索に失敗しました（${res.status}）${msg ? `：${msg}` : ""}`);
  }
  return parseYahoo(json);
}

/** 全角英数・記号を半角に、カタカナはそのまま、大文字小文字を無視して比べるための正規化 */
export function normalizeForMatch(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s　]+/g, " ")
    .trim();
}

/** キーワードをスペースで区切った語が、すべて商品名に含まれるか */
export function matchesAllWords(title: string, keyword: string): boolean {
  const t = normalizeForMatch(title).replace(/\s/g, "");
  return normalizeForMatch(keyword)
    .split(" ")
    .filter(Boolean)
    .every((w) => t.includes(w.replace(/\s/g, "")));
}
