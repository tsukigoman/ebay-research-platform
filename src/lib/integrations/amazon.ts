/**
 * Amazon.co.jp の商品情報（公式 Creators API）
 * - PA-API 5.0 は 2026年5月15日で停止し、後継の Creators API に移行済み
 * - 利用条件：アソシエイトの本承認済み、かつ直近30日で売上（発送済み）10件以上。下回ると一時停止される
 * - 認証：Login with Amazon の client credentials（日本は Credential Version 3.3 → api.amazon.co.jp）
 *   https://affiliate-program.amazon.com/creatorsapi/docs/en-us/get-started/using-curl
 * - スクレイピングは規約違反になるため使わない。API が使えないときは URL から ASIN を読み取り、価格は手入力にする
 */
import type { JapanOffer } from "./japan";

type Fetch = typeof fetch;

// テスト用に差し替え可能（通常は設定不要）
const AUTH_BASE = process.env.AMAZON_AUTH_BASE ?? "https://api.amazon.co.jp";
const API_BASE = process.env.AMAZON_API_BASE ?? "https://creatorsapi.amazon";
export const AMAZON_MARKETPLACE = "www.amazon.co.jp";

const RESOURCES = [
  "itemInfo.title",
  "itemInfo.externalIds",
  "images.primary.medium",
  "offersV2.listings.price",
  "offersV2.listings.availability",
  "offersV2.listings.condition",
  "offersV2.listings.merchantInfo",
  "offersV2.listings.isBuyBoxWinner",
];

// ---------- URL → ASIN ----------

/** Amazon の商品URL（/dp/、/gp/product/、/gp/aw/d/、短縮前の各種形式）から ASIN を取り出す。ASIN そのものも受け付ける */
export function extractAsin(input: string): string | null {
  const s = input.trim();
  if (/^[A-Z0-9]{10}$/i.test(s)) return s.toUpperCase();
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (!/(^|\.)amazon\.(co\.jp|com|jp)$/i.test(u.hostname)) return null;
  const m = u.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d|exec\/obidos\/ASIN|o\/ASIN)\/([A-Z0-9]{10})(?:[/?]|$)/i);
  return m ? m[1].toUpperCase() : null;
}

export function isAmazonUrl(input: string): boolean {
  try {
    return /(^|\.)amazon\.(co\.jp|com|jp)$|^amzn\.(to|asia)$/i.test(new URL(input.trim()).hostname);
  } catch {
    return false;
  }
}

/** 追跡パラメータやアソシエイトタグを外した、きれいな商品URL */
export function canonicalAmazonUrl(asin: string): string {
  return `https://www.amazon.co.jp/dp/${asin}`;
}

// ---------- 認証 ----------

let cached: { key: string; token: string; expiresAt: number } | null = null;

export async function getAmazonToken(credentialId: string, credentialSecret: string, f: Fetch = fetch): Promise<string> {
  const key = credentialId;
  if (cached && cached.key === key && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const res = await f(`${AUTH_BASE}/auth/o2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      grant_type: "client_credentials",
      client_id: credentialId,
      client_secret: credentialSecret,
      scope: "creatorsapi::default",
    }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !json.access_token) {
    const why = json.error_description ?? json.error ?? "";
    throw new Error(
      `Amazon の認証に失敗しました（${res.status}）${why ? `：${why}` : ""}。Credential ID / Secret を確認してください`,
    );
  }
  cached = { key, token: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return json.access_token;
}

// ---------- レスポンスの読み取り ----------

type Obj = Record<string, unknown>;

/** Creators API は lowerCamelCase。念のため大文字始まり（旧 PA-API 形式）でも読めるようにする */
function pick(o: unknown, name: string): unknown {
  if (!o || typeof o !== "object") return undefined;
  const r = o as Obj;
  if (name in r) return r[name];
  const alt = name[0].toUpperCase() + name.slice(1);
  return r[alt];
}
const path = (o: unknown, ...names: string[]) => names.reduce<unknown>((acc, n) => pick(acc, n), o);

type Listing = {
  priceJpy: number | null;
  inStock: boolean;
  condition: "new" | "used";
  merchant: string | null;
  buyBox: boolean;
};

function parseListing(l: unknown): Listing {
  const amount = Number(path(l, "price", "money", "amount"));
  const availType = String(path(l, "availability", "type") ?? "");
  const cond = String(path(l, "condition", "value") ?? "New");
  return {
    priceJpy: Number.isFinite(amount) && amount > 0 ? Math.round(amount) : null,
    // OUT_OF_STOCK / UNAVAILABLE などは在庫なし。不明なら価格がある＝買えるとみなす
    inStock: availType ? !/OUT_OF_STOCK|UNAVAILABLE|DISCONTINUED/i.test(availType) : Number.isFinite(amount) && amount > 0,
    condition: /^new$/i.test(cond) ? "new" : "used",
    merchant: (path(l, "merchantInfo", "name") as string | undefined) ?? null,
    buyBox: path(l, "isBuyBoxWinner") === true || path(l, "isBuyboxWinner") === true,
  };
}

function firstEan(it: unknown): string | null {
  const ids = path(it, "itemInfo", "externalIds");
  const eans = pick(ids, "eans") ?? pick(ids, "EANs") ?? pick(ids, "eaNs");
  const vals = pick(eans, "displayValues");
  const v = Array.isArray(vals) ? String(vals[0] ?? "") : "";
  return /^\d{8,14}$/.test(v) ? v : null;
}

/** SearchItems / GetItems の結果を共通形式に。カート獲得中の出品を優先し、なければ最安を使う */
export function parseAmazonItems(json: unknown): JapanOffer[] {
  const items = (path(json, "searchResult", "items") ?? path(json, "itemsResult", "items") ?? []) as unknown[];
  if (!Array.isArray(items)) return [];
  const out: JapanOffer[] = [];
  for (const it of items) {
    const asin = String(pick(it, "asin") ?? "");
    const title = String(path(it, "itemInfo", "title", "displayValue") ?? "");
    const listingsRaw = path(it, "offersV2", "listings");
    const listings = (Array.isArray(listingsRaw) ? listingsRaw : []).map(parseListing).filter((l) => l.priceJpy !== null);
    if (!asin || !title || !listings.length) continue;
    const best =
      listings.find((l) => l.buyBox) ?? [...listings].sort((a, b) => (a.priceJpy ?? 0) - (b.priceJpy ?? 0))[0];
    out.push({
      platform: "amazon",
      title,
      priceJpy: best.priceJpy!,
      // 送料は API では取れないため不明扱い（Prime などで無料のことが多いが、計算上は 0 円にしない）
      shippingJpy: null,
      shippingLabel: "送料不明",
      jan: firstEan(it),
      url: canonicalAmazonUrl(asin),
      imageUrl: (path(it, "images", "primary", "medium", "url") as string | undefined) ?? null,
      inStock: best.inStock,
      shop: best.merchant,
      condition: best.condition,
    });
  }
  return out;
}

async function call(op: "searchItems" | "getItems", token: string, body: Obj, f: Fetch): Promise<unknown> {
  const res = await f(`${API_BASE}/catalog/v1/${op}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "x-marketplace": AMAZON_MARKETPLACE,
    },
    body: JSON.stringify({ marketplace: AMAZON_MARKETPLACE, partnerType: "Associates", ...body }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errs = (pick(json, "errors") as { message?: string; Message?: string; code?: string; Code?: string }[]) ?? [];
    const msg = errs[0]?.message ?? errs[0]?.Message ?? (pick(json, "message") as string | undefined) ?? "";
    const code = errs[0]?.code ?? errs[0]?.Code ?? "";
    let hint = "";
    if (res.status === 401 || res.status === 403 || /AssociateNotEligible|Unauthorized|AccessDenied/i.test(code + msg))
      hint =
        "。Creators API は「直近30日で売上10件以上」のアソシエイトしか使えません。条件を満たしているか、トラッキングID（〜-22）が正しいか確認してください";
    if (res.status === 429) hint = "。リクエストが多すぎます（1秒に1回まで）。少し待ってから試してください";
    throw new Error(`Amazon の検索に失敗しました（${res.status}）${msg ? `：${msg}` : ""}${hint}`);
  }
  return json;
}

export async function searchAmazon(
  opts: {
    token: string;
    partnerTag: string;
    keyword: string;
    condition?: "new" | "used" | "any";
    minPriceJpy?: number;
    /** 1ページ最大10件。2ページ以上は1秒あけて取る */
    pages?: number;
  },
  f: Fetch = fetch,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<JapanOffer[]> {
  const out: JapanOffer[] = [];
  const pages = Math.min(Math.max(opts.pages ?? 2, 1), 10);
  for (let page = 1; page <= pages; page++) {
    if (page > 1) await wait(1100);
    const body: Obj = {
      partnerTag: opts.partnerTag,
      keywords: opts.keyword,
      searchIndex: "All",
      itemCount: 10,
      itemPage: page,
      resources: RESOURCES,
    };
    // 日本円は最小単位が1円なので、そのままの金額を渡す
    if (opts.minPriceJpy && opts.minPriceJpy > 0) body.minPrice = Math.floor(opts.minPriceJpy);
    if (opts.condition === "new") body.condition = "New";
    if (opts.condition === "used") body.condition = "Used";
    const items = parseAmazonItems(await call("searchItems", opts.token, body, f));
    out.push(...items);
    if (items.length < 10) break;
  }
  return out;
}

export async function getAmazonItem(
  opts: { token: string; partnerTag: string; asin: string },
  f: Fetch = fetch,
): Promise<JapanOffer | null> {
  const json = await call(
    "getItems",
    opts.token,
    { partnerTag: opts.partnerTag, itemIds: [opts.asin], itemIdType: "ASIN", resources: RESOURCES },
    f,
  );
  return parseAmazonItems(json)[0] ?? null;
}
