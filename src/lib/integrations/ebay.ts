/**
 * eBay Browse API（公式）
 * - アクセストークン：Client Credentials（App ID + Cert ID）
 *   https://developer.ebay.com/api-docs/static/oauth-client-credentials-grant.html
 * - 出品検索：GET /buy/browse/v1/item_summary/search
 *   https://developer.ebay.com/api-docs/buy/browse/resources/item_summary/methods/search
 * 売れた履歴（Sold）はこの API では取れないため、出品中の価格から相場を推定する。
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
};

export type EbaySearchResult = { total: number; listings: EbayListing[] };

type Fetch = typeof fetch;
// テスト用に差し替え可能（通常は設定不要）
const API = process.env.EBAY_API_BASE ?? "https://api.ebay.com";

let cachedToken: { key: string; token: string; expiresAt: number } | null = null;

export async function getEbayToken(appId: string, certId: string, f: Fetch = fetch): Promise<string> {
  const key = `${appId}:${certId}`;
  if (cachedToken && cachedToken.key === key && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token;
  const res = await f(`${API}/identity/v1/oauth2/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(key).toString("base64")}`,
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      scope: "https://api.ebay.com/oauth/api_scope",
    }),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !json.access_token)
    throw new Error(`eBay の認証に失敗しました（${res.status}）：${json.error_description ?? "App ID / Cert ID を確認してください"}`);
  cachedToken = { key, token: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 7200) * 1000 };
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
      };
    });
  return { total: j.total ?? listings.length, listings };
}

export async function searchEbay(
  opts: { token: string; query: string; condition?: "new" | "used" | "any"; jpOnly?: boolean; limit?: number },
  f: Fetch = fetch,
): Promise<EbaySearchResult> {
  const filters = ["buyingOptions:{FIXED_PRICE}", "priceCurrency:USD", "deliveryCountry:US"];
  if (opts.condition === "new") filters.push("conditions:{NEW}");
  if (opts.condition === "used") filters.push("conditions:{USED}");
  if (opts.jpOnly) filters.push("itemLocationCountry:JP");
  const qs = new URLSearchParams({ q: opts.query, limit: String(opts.limit ?? 50), filter: filters.join(",") });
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
