/**
 * eBay Browse API（公式）
 * - アクセストークン：Client Credentials（App ID + Cert ID）
 *   https://developer.ebay.com/api-docs/static/oauth-client-credentials-grant.html
 * - 出品検索：GET /buy/browse/v1/item_summary/search
 *   https://developer.ebay.com/api-docs/buy/browse/resources/item_summary/methods/search
 * 売れた履歴（Sold）はこの API では取れないため、出品中の価格から相場を推定する。
 * - 出品1件の詳細：GET /buy/browse/v1/item/{item_id}
 *   estimatedAvailabilities[].estimatedSoldQuantity（その出品でこれまでに売れた数）と itemCreationDate（出品日）
 *   https://developer.ebay.com/api-docs/buy/browse/resources/item/methods/getItem
 * - 売れた履歴：Marketplace Insights API（eBay の承認が必要な Limited Release。直近90日）
 *   GET /buy/marketplace_insights/v1_beta/item_sales/search
 *   https://developer.ebay.com/api-docs/buy/marketplace-insights/resources/item_sales/methods/search
 */

export type EbayListing = {
  itemId: string;
  title: string;
  priceUsd: number;
  shippingUsd: number | null;
  imageUrl: string | null;
  url: string;
  condition: string | null;
  country: string | null;
  seller: string | null;
  /** 出品のカテゴリ（いちばん下の階層） */
  categoryId?: string | null;
};

export type EbaySearchResult = { total: number; listings: EbayListing[] };

type Fetch = typeof fetch;
// テスト用に差し替え可能（通常は設定不要）
const API = process.env.EBAY_API_BASE ?? "https://api.ebay.com";

export const SCOPE_PUBLIC = "https://api.ebay.com/oauth/api_scope";
export const SCOPE_INSIGHTS = "https://api.ebay.com/oauth/api_scope/buy.marketplace.insights";

const tokenCache = new Map<string, { token: string; expiresAt: number }>();

/** テスト用：覚えているトークンを消す */
export function clearEbayTokenCache() {
  tokenCache.clear();
}

export async function getEbayToken(appId: string, certId: string, f: Fetch = fetch, scope: string = SCOPE_PUBLIC): Promise<string> {
  const key = `${appId}:${certId}`;
  const cacheKey = `${key} ${scope}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const res = await f(`${API}/identity/v1/oauth2/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(key).toString("base64")}`,
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      scope,
    }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !json.access_token) {
    if (json.error === "invalid_scope") throw new EbayScopeError();
    throw new Error(`eBay の認証に失敗しました（${res.status}）：${json.error_description ?? "App ID / Cert ID を確認してください"}`);
  }
  tokenCache.set(cacheKey, { token: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 7200) * 1000 });
  return json.access_token;
}

type RawSummary = {
  itemId?: string;
  title?: string;
  price?: { value?: string; currency?: string };
  shippingOptions?: { shippingCost?: { value?: string } }[];
  image?: { imageUrl?: string };
  itemWebUrl?: string;
  condition?: string;
  itemLocation?: { country?: string };
  seller?: { username?: string };
  leafCategoryIds?: string[];
  categories?: { categoryId?: string }[];
};

export function parseEbaySearch(json: unknown): EbaySearchResult {
  const j = json as { total?: number; itemSummaries?: RawSummary[] };
  const listings = (j.itemSummaries ?? [])
    .filter((s) => s.price?.currency === "USD" && s.price.value)
    .map((s) => {
      const ship = s.shippingOptions?.[0]?.shippingCost?.value;
      return {
        itemId: s.itemId ?? "",
        title: s.title ?? "",
        priceUsd: Number(s.price!.value),
        shippingUsd: ship === undefined ? null : Number(ship),
        imageUrl: s.image?.imageUrl ?? null,
        url: s.itemWebUrl ?? "",
        condition: s.condition ?? null,
        country: s.itemLocation?.country ?? null,
        seller: s.seller?.username ?? null,
        categoryId: s.leafCategoryIds?.[0] ?? s.categories?.[0]?.categoryId ?? null,
      };
    });
  return { total: j.total ?? listings.length, listings };
}

export async function searchEbay(
  opts: {
    token: string;
    query: string;
    condition?: "new" | "used" | "any";
    jpOnly?: boolean;
    limit?: number;
    /** カテゴリで絞る（カンマ区切りのカテゴリ ID） */
    categoryIds?: string;
  },
  f: Fetch = fetch,
): Promise<EbaySearchResult> {
  const filters = ["buyingOptions:{FIXED_PRICE}", "priceCurrency:USD", "deliveryCountry:US"];
  if (opts.condition === "new") filters.push("conditions:{NEW}");
  if (opts.condition === "used") filters.push("conditions:{USED}");
  if (opts.jpOnly) filters.push("itemLocationCountry:JP");
  const qs = new URLSearchParams({ q: opts.query, limit: String(opts.limit ?? 50), filter: filters.join(",") });
  if (opts.categoryIds) qs.set("category_ids", opts.categoryIds);
  const res = await f(`${API}/buy/browse/v1/item_summary/search?${qs}`, {
    headers: {
      Authorization: `Bearer ${opts.token}`,
      "X-EBAY-C-MARKETPLACE-ID": "EBAY_US",
      "Accept-Language": "en-US",
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (json as { errors?: { message?: string }[] }).errors?.[0]?.message;
    throw new Error(`eBay の検索に失敗しました（${res.status}）${msg ? `：${msg}` : ""}`);
  }
  return parseEbaySearch(json);
}

/** 価格の分位点（0〜1）。外れ値の影響を受けにくい相場の目安に使う */
export function quantile(values: number[], q: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/** このアプリ（App ID）にまだ使う許可が出ていない API を呼ぼうとした */
export class EbayScopeError extends Error {
  constructor() {
    super("この App ID には、まだこの API を使う許可が出ていません");
    this.name = "EbayScopeError";
  }
}

const HEADERS = (token: string) => ({
  Authorization: `Bearer ${token}`,
  "X-EBAY-C-MARKETPLACE-ID": "EBAY_US",
  "Accept-Language": "en-US",
});

/** 出品1件の売れ行き（Browse API の getItem で取れる範囲） */
export type EbayItemSales = {
  itemId: string;
  title: string;
  url: string;
  imageUrl: string | null;
  priceUsd: number | null;
  shippingUsd: number | null;
  /** その出品でこれまでに売れた数（eBay の推定値。1点ものの出品などでは返ってこない） */
  soldQuantity: number | null;
  /** 残りの在庫数（推定） */
  availableQuantity: number | null;
  /** 出品した日（UTC の ISO 文字列） */
  listedAt: string | null;
  country: string | null;
  /** JAN / UPC / EAN（出品者が入れていれば） */
  gtin?: string | null;
  /** 型番（MPN） */
  mpn?: string | null;
  brand?: string | null;
  /** 商品の状態（New / Used など） */
  condition?: string | null;
};

type RawItem = {
  itemId?: string;
  title?: string;
  itemWebUrl?: string;
  image?: { imageUrl?: string };
  price?: { value?: string; currency?: string };
  shippingOptions?: { shippingCost?: { value?: string } }[];
  estimatedAvailabilities?: {
    estimatedSoldQuantity?: number;
    estimatedAvailableQuantity?: number;
    estimatedRemainingQuantity?: number;
  }[];
  itemCreationDate?: string;
  itemLocation?: { country?: string };
  gtin?: string;
  mpn?: string;
  brand?: string;
  condition?: string;
  localizedAspects?: { name?: string; value?: string }[];
};

const numOrNull = (v: unknown) => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

function aspect(j: RawItem, name: RegExp): string | undefined {
  return j.localizedAspects?.find((a) => a.name && name.test(a.name.trim()))?.value;
}

/** 「Does not apply」などの埋め草は捨てる */
function cleanCode(v: string | undefined | null): string | null {
  if (!v) return null;
  const t = v.trim();
  if (!t || /does not apply|not applicable|^n\/?a$|^none$|unbranded/i.test(t)) return null;
  return t;
}

export function parseEbayItem(json: unknown): EbayItemSales {
  const j = json as RawItem;
  const a = j.estimatedAvailabilities?.[0];
  return {
    itemId: j.itemId ?? "",
    title: j.title ?? "",
    url: j.itemWebUrl ?? "",
    imageUrl: j.image?.imageUrl ?? null,
    priceUsd: j.price?.currency === "USD" ? numOrNull(j.price.value) : null,
    shippingUsd: numOrNull(j.shippingOptions?.[0]?.shippingCost?.value),
    soldQuantity: numOrNull(a?.estimatedSoldQuantity),
    availableQuantity: numOrNull(a?.estimatedAvailableQuantity ?? a?.estimatedRemainingQuantity),
    listedAt: j.itemCreationDate ?? null,
    country: j.itemLocation?.country ?? null,
    gtin: cleanCode(j.gtin ?? aspect(j, /^(ean|upc|jan|gtin)$/i)),
    mpn: cleanCode(j.mpn ?? aspect(j, /^(mpn|model|model number)$/i)),
    brand: j.brand ?? aspect(j, /^brand$/i) ?? null,
    condition: j.condition ?? null,
  };
}

export async function getEbayItem(opts: { token: string; itemId: string }, f: Fetch = fetch): Promise<EbayItemSales> {
  const res = await f(`${API}/buy/browse/v1/item/${encodeURIComponent(opts.itemId)}`, { headers: HEADERS(opts.token) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (json as { errors?: { message?: string }[] }).errors?.[0]?.message;
    throw new Error(`eBay の出品情報を取得できませんでした（${res.status}）${msg ? `：${msg}` : ""}`);
  }
  return parseEbayItem(json);
}

/** 売れた1件（Marketplace Insights API） */
export type EbaySale = {
  itemId: string;
  title: string;
  url: string;
  imageUrl: string | null;
  /** 最後に売れた日（UTC の ISO 文字列） */
  soldAt: string | null;
  /** 最後に売れた価格（USD・送料別） */
  priceUsd: number | null;
  /** その出品で売れた合計数 */
  quantity: number | null;
  condition: string | null;
  country: string | null;
};

type RawSale = {
  itemId?: string;
  title?: string;
  itemWebUrl?: string;
  image?: { imageUrl?: string };
  lastSoldDate?: string;
  lastSoldPrice?: { value?: string; currency?: string };
  totalSoldQuantity?: number;
  condition?: string;
  itemLocation?: { country?: string };
};

export function parseEbaySales(json: unknown): { total: number; sales: EbaySale[] } {
  const j = json as { total?: number; itemSales?: RawSale[] };
  const sales = (j.itemSales ?? [])
    .map((s) => ({
      itemId: s.itemId ?? "",
      title: s.title ?? "",
      url: s.itemWebUrl ?? "",
      imageUrl: s.image?.imageUrl ?? null,
      soldAt: s.lastSoldDate ?? null,
      priceUsd: s.lastSoldPrice?.currency === "USD" ? numOrNull(s.lastSoldPrice.value) : null,
      quantity: numOrNull(s.totalSoldQuantity),
      condition: s.condition ?? null,
      country: s.itemLocation?.country ?? null,
    }))
    .sort((a, b) => (b.soldAt ?? "").localeCompare(a.soldAt ?? ""));
  return { total: j.total ?? sales.length, sales };
}

/** 直近90日に売れた商品（Marketplace Insights API・要承認） */
export async function searchEbaySales(
  opts: { token: string; query: string; condition?: "new" | "used" | "any"; limit?: number },
  f: Fetch = fetch,
): Promise<{ total: number; sales: EbaySale[] }> {
  const qs = new URLSearchParams({ q: opts.query, limit: String(opts.limit ?? 50) });
  // 1000 = 新品、3000 = 中古
  if (opts.condition === "new") qs.set("filter", "conditionIds:{1000}");
  if (opts.condition === "used") qs.set("filter", "conditionIds:{3000}");
  const res = await f(`${API}/buy/marketplace_insights/v1_beta/item_sales/search?${qs}`, { headers: HEADERS(opts.token) });
  const json = await res.json().catch(() => ({}));
  if (res.status === 403) throw new EbayScopeError();
  if (!res.ok) {
    const msg = (json as { errors?: { message?: string }[] }).errors?.[0]?.message;
    throw new Error(`eBay の販売履歴を取得できませんでした（${res.status}）${msg ? `：${msg}` : ""}`);
  }
  return parseEbaySales(json);
}
