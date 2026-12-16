/**
 * eBay の出品用 API（公式）。あなたの eBay アカウントで出品するため、ユーザー認証（OAuth の認可コード）を使う。
 * - 連携（同意画面 → 認可コード → リフレッシュトークン）
 *   https://developer.ebay.com/api-docs/static/oauth-authorization-code-grant.html
 * - ビジネスポリシー（送料・支払い・返品）：Account API
 *   https://developer.ebay.com/api-docs/sell/account/resources/methods
 * - 発送元・商品・オファー：Inventory API
 *   https://developer.ebay.com/api-docs/sell/inventory/resources/methods
 *   商品（inventory_item）とオファー（offer）を作った時点では公開されない＝下書き。
 *   publishOffer を呼んだときだけ eBay に公開される（アプリでは人が「出品OK」を押したときだけ呼ぶ）。
 * - カテゴリと必須の商品情報（Item specifics）：Taxonomy API
 *   https://developer.ebay.com/api-docs/commerce/taxonomy/resources/methods
 */

type Fetch = typeof fetch;
const API = process.env.EBAY_API_BASE ?? "https://api.ebay.com";
const AUTH = process.env.EBAY_AUTH_BASE ?? "https://auth.ebay.com";

/** 出品・ポリシー・（あとで使う）注文確認に必要な権限 */
export const SELL_SCOPES = [
  "https://api.ebay.com/oauth/api_scope",
  "https://api.ebay.com/oauth/api_scope/sell.inventory",
  "https://api.ebay.com/oauth/api_scope/sell.account",
  "https://api.ebay.com/oauth/api_scope/sell.fulfillment",
];

/** eBay の同意画面（ログイン画面）の URL */
export function consentUrl(appId: string, ruName: string): string {
  const qs = new URLSearchParams({
    client_id: appId,
    redirect_uri: ruName,
    response_type: "code",
    scope: SELL_SCOPES.join(" "),
    prompt: "login",
  });
  return `${AUTH}/oauth2/authorize?${qs}`;
}

/** 同意後に表示されたページの URL（またはコードそのもの）から認可コードを取り出す */
export function extractAuthCode(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    const code = u.searchParams.get("code");
    return code && code.length <= 1024 ? code : null;
  } catch {
    // URL でなければ、コードそのものを貼ったとみなす（URL エンコードされていれば戻す）
    if (/\s/.test(s) || s.length > 2048) return null;
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  }
}

const basic = (appId: string, certId: string) => `Basic ${Buffer.from(`${appId}:${certId}`).toString("base64")}`;

type TokenJson = {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
  error?: string;
  error_description?: string;
};

/** 認可コードをリフレッシュトークン（約18か月有効）に交換する */
export async function exchangeAuthCode(
  opts: { appId: string; certId: string; ruName: string; code: string },
  f: Fetch = fetch,
): Promise<{ refreshToken: string; refreshExpiresAt: string; accessToken: string; expiresIn: number }> {
  const res = await f(`${API}/identity/v1/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: basic(opts.appId, opts.certId) },
    body: new URLSearchParams({ grant_type: "authorization_code", code: opts.code, redirect_uri: opts.ruName }),
  });
  const j = (await res.json().catch(() => ({}))) as TokenJson;
  if (!res.ok || !j.refresh_token || !j.access_token)
    throw new Error(
      `eBay との連携に失敗しました（${res.status}）：${j.error_description ?? j.error ?? "コードの期限（5分）が切れた可能性があります。もう一度ログインからやり直してください"}`,
    );
  userTokenCache.set(j.refresh_token, { token: j.access_token, expiresAt: Date.now() + (j.expires_in ?? 7200) * 1000 });
  return {
    refreshToken: j.refresh_token,
    refreshExpiresAt: new Date(Date.now() + (j.refresh_token_expires_in ?? 47_304_000) * 1000).toISOString(),
    accessToken: j.access_token,
    expiresIn: j.expires_in ?? 7200,
  };
}

const userTokenCache = new Map<string, { token: string; expiresAt: number }>();

/** リフレッシュトークンから、出品に使うアクセストークン（2時間有効）をもらう */
export async function getUserToken(
  opts: { appId: string; certId: string; refreshToken: string },
  f: Fetch = fetch,
): Promise<string> {
  const cached = userTokenCache.get(opts.refreshToken);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const res = await f(`${API}/identity/v1/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: basic(opts.appId, opts.certId) },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: opts.refreshToken, scope: SELL_SCOPES.join(" ") }),
  });
  const j = (await res.json().catch(() => ({}))) as TokenJson;
  if (!res.ok || !j.access_token)
    throw new Error(
      `eBay の連携が切れています（${res.status}）。設定 → 「eBay 出品の連携」でもう一度ログインしてください${j.error_description ? `：${j.error_description}` : ""}`,
    );
  userTokenCache.set(opts.refreshToken, { token: j.access_token, expiresAt: Date.now() + (j.expires_in ?? 7200) * 1000 });
  return j.access_token;
}

type EbayErrorJson = { errors?: { errorId?: number; message?: string; longMessage?: string; parameters?: { name?: string; value?: string }[] }[] };

export class EbayApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly errorIds: number[],
  ) {
    super(message);
  }
}

async function call<T>(
  f: Fetch,
  token: string,
  method: string,
  path: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<T> {
  const res = await f(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json", "Content-Language": "en-US" } : {}),
      ...extraHeaders,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? (JSON.parse(text) as unknown) : {};
  if (!res.ok) {
    const errs = (json as EbayErrorJson).errors ?? [];
    const msg = errs.map((e) => e.longMessage || e.message).filter(Boolean).join(" / ");
    throw new EbayApiError(`eBay のエラー（${res.status}）：${msg || "不明なエラー"}`, res.status, errs.map((e) => e.errorId ?? 0));
  }
  return json as T;
}

export type Policy = { id: string; name: string; summary: string };
export type Policies = { fulfillment: Policy[]; payment: Policy[]; return: Policy[] };

/** ビジネスポリシー（送料・支払い・返品）の一覧 */
export async function getPolicies(token: string, f: Fetch = fetch): Promise<Policies> {
  type Raw = {
    fulfillmentPolicyId?: string;
    paymentPolicyId?: string;
    returnPolicyId?: string;
    name?: string;
    description?: string;
    handlingTime?: { value?: number };
    shippingOptions?: { shippingServices?: { freeShipping?: boolean }[] }[];
    returnsAccepted?: boolean;
    returnPeriod?: { value?: number; unit?: string };
  };
  const q = "?marketplace_id=EBAY_US";
  const [ful, pay, ret] = await Promise.all([
    call<{ fulfillmentPolicies?: Raw[] }>(f, token, "GET", `/sell/account/v1/fulfillment_policy${q}`),
    call<{ paymentPolicies?: Raw[] }>(f, token, "GET", `/sell/account/v1/payment_policy${q}`),
    call<{ returnPolicies?: Raw[] }>(f, token, "GET", `/sell/account/v1/return_policy${q}`),
  ]);
  return {
    fulfillment: (ful.fulfillmentPolicies ?? []).map((p) => ({
      id: p.fulfillmentPolicyId ?? "",
      name: p.name ?? "",
      summary: [
        p.handlingTime?.value !== undefined ? `発送まで ${p.handlingTime.value} 日` : null,
        p.shippingOptions?.some((o) => o.shippingServices?.some((s) => s.freeShipping)) ? "送料無料あり" : null,
      ]
        .filter(Boolean)
        .join("・"),
    })),
    payment: (pay.paymentPolicies ?? []).map((p) => ({ id: p.paymentPolicyId ?? "", name: p.name ?? "", summary: p.description ?? "" })),
    return: (ret.returnPolicies ?? []).map((p) => ({
      id: p.returnPolicyId ?? "",
      name: p.name ?? "",
      summary: p.returnsAccepted ? `返品可 ${p.returnPeriod?.value ?? ""}${p.returnPeriod?.unit === "DAY" ? "日" : ""}` : "返品不可",
    })),
  };
}

export type JpAddress = { postalCode: string; stateOrProvince: string; city: string; addressLine1?: string };

/** 発送元（日本の自宅など）を登録する。すでにあれば何もしない */
export async function ensureLocation(token: string, key: string, a: JpAddress, f: Fetch = fetch): Promise<"created" | "exists"> {
  try {
    await call(f, token, "GET", `/sell/inventory/v1/location/${encodeURIComponent(key)}`);
    return "exists";
  } catch (e) {
    if (!(e instanceof EbayApiError) || e.status !== 404) throw e;
  }
  await call(f, token, "POST", `/sell/inventory/v1/location/${encodeURIComponent(key)}`, {
    location: {
      address: {
        ...(a.addressLine1 ? { addressLine1: a.addressLine1 } : {}),
        city: a.city,
        stateOrProvince: a.stateOrProvince,
        postalCode: a.postalCode,
        country: "JP",
      },
    },
    locationTypes: ["WAREHOUSE"],
    merchantLocationStatus: "ENABLED",
    name: "Japan",
  });
  return "created";
}

export type CategorySuggestion = { id: string; name: string; path: string };

/** キーワードから eBay のカテゴリ候補を出す（アプリのトークンで使える） */
export async function suggestCategories(appToken: string, q: string, f: Fetch = fetch): Promise<CategorySuggestion[]> {
  type Raw = {
    categorySuggestions?: {
      category?: { categoryId?: string; categoryName?: string };
      categoryTreeNodeAncestors?: { categoryName?: string }[];
    }[];
  };
  const j = await call<Raw>(f, appToken, "GET", `/commerce/taxonomy/v1/category_tree/0/get_category_suggestions?q=${encodeURIComponent(q.slice(0, 350))}`);
  return (j.categorySuggestions ?? [])
    .filter((s) => s.category?.categoryId)
    .slice(0, 8)
    .map((s) => ({
      id: s.category!.categoryId!,
      name: s.category!.categoryName ?? "",
      path: [...(s.categoryTreeNodeAncestors ?? []).map((a) => a.categoryName).reverse(), s.category!.categoryName].filter(Boolean).join(" > "),
    }));
}

export type AspectSpec = { name: string; required: boolean; values: string[]; freeText: boolean };

/** カテゴリで入力が必要な商品情報（Brand・MPN など） */
export async function getCategoryAspects(appToken: string, categoryId: string, f: Fetch = fetch): Promise<AspectSpec[]> {
  type Raw = {
    aspects?: {
      localizedAspectName?: string;
      aspectConstraint?: { aspectRequired?: boolean; aspectUsage?: string; aspectMode?: string };
      aspectValues?: { localizedValue?: string }[];
    }[];
  };
  const j = await call<Raw>(
    f,
    appToken,
    "GET",
    `/commerce/taxonomy/v1/category_tree/0/get_item_aspects_for_category?category_id=${encodeURIComponent(categoryId)}`,
  );
  return (j.aspects ?? [])
    .filter((a) => a.localizedAspectName && (a.aspectConstraint?.aspectRequired || a.aspectConstraint?.aspectUsage === "RECOMMENDED"))
    .slice(0, 25)
    .map((a) => ({
      name: a.localizedAspectName!,
      required: !!a.aspectConstraint?.aspectRequired,
      values: (a.aspectValues ?? []).map((v) => v.localizedValue ?? "").filter(Boolean).slice(0, 40),
      freeText: a.aspectConstraint?.aspectMode !== "SELECTION_ONLY",
    }));
}

export type DraftInput = {
  sku: string;
  title: string;
  descriptionHtml: string;
  aspects: Record<string, string[]>;
  imageUrls: string[];
  condition: "NEW" | "USED_EXCELLENT";
  conditionDescription?: string;
  ean?: string | null;
  quantity: number;
  priceUsd: number;
  categoryId: string;
  policies: { fulfillmentPolicyId: string; paymentPolicyId: string; returnPolicyId: string };
  merchantLocationKey: string;
};

/**
 * eBay に下書き（公開前の商品＋オファー）を保存する。offerId があれば上書き。
 * 公開はしない（publishOffer は別）。
 */
export async function saveDraft(token: string, d: DraftInput, offerId: string | null, f: Fetch = fetch): Promise<{ offerId: string }> {
  await call(f, token, "PUT", `/sell/inventory/v1/inventory_item/${encodeURIComponent(d.sku)}`, {
    availability: { shipToLocationAvailability: { quantity: d.quantity } },
    condition: d.condition,
    ...(d.conditionDescription ? { conditionDescription: d.conditionDescription } : {}),
    product: {
      title: d.title,
      description: d.descriptionHtml,
      aspects: d.aspects,
      imageUrls: d.imageUrls,
      ...(d.ean ? { ean: [d.ean] } : {}),
    },
  });
  const offer = {
    sku: d.sku,
    marketplaceId: "EBAY_US",
    format: "FIXED_PRICE",
    availableQuantity: d.quantity,
    categoryId: d.categoryId,
    listingDescription: d.descriptionHtml,
    listingPolicies: d.policies,
    pricingSummary: { price: { value: d.priceUsd.toFixed(2), currency: "USD" } },
    merchantLocationKey: d.merchantLocationKey,
  };
  let id = offerId;
  if (!id) {
    // 以前に作ったオファーが残っていれば、それを使う
    const existing = await call<{ offers?: { offerId?: string }[] }>(
      f,
      token,
      "GET",
      `/sell/inventory/v1/offer?sku=${encodeURIComponent(d.sku)}&marketplace_id=EBAY_US`,
    ).catch(() => ({ offers: [] as { offerId?: string }[] }));
    id = existing.offers?.[0]?.offerId ?? null;
  }
  if (id) {
    await call(f, token, "PUT", `/sell/inventory/v1/offer/${encodeURIComponent(id)}`, offer);
    return { offerId: id };
  }
  const created = await call<{ offerId?: string }>(f, token, "POST", "/sell/inventory/v1/offer", offer);
  if (!created.offerId) throw new Error("eBay から下書きの番号（offerId）が返ってきませんでした");
  return { offerId: created.offerId };
}

/** 下書きを eBay に公開する（人が「出品OK」を押したときだけ呼ぶ） */
export async function publishOffer(token: string, offerId: string, f: Fetch = fetch): Promise<{ listingId: string }> {
  const r = await call<{ listingId?: string }>(f, token, "POST", `/sell/inventory/v1/offer/${encodeURIComponent(offerId)}/publish`, {});
  if (!r.listingId) throw new Error("eBay から出品番号が返ってきませんでした");
  return { listingId: r.listingId };
}

/** 説明文（プレーンテキスト）を eBay 用の安全な HTML にする */
export function descriptionToHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const lines = p.split("\n").map((l) => l.trim());
      if (lines.every((l) => /^[-•*]\s+/.test(l)))
        return `<ul>${lines.map((l) => `<li>${esc(l.replace(/^[-•*]\s+/, ""))}</li>`).join("")}</ul>`;
      return `<p>${lines.map(esc).join("<br>")}</p>`;
    })
    .join("\n");
}

export type EbayOrderLine = {
  orderId: string;
  lineItemId: string;
  legacyItemId: string | null;
  sku: string | null;
  title: string;
  quantity: number;
  totalUsd: number;
  buyerUsername: string | null;
  createdAt: string;
  cancelled: boolean;
};

/**
 * 注文（売れたもの）の一覧：Fulfillment API getOrders
 * https://developer.ebay.com/api-docs/sell/fulfillment/resources/order/methods/getOrders
 * 買い手の住所などの個人情報はここでは使わない（発送準備の段階で必要なときだけ取る）
 */
export async function getOrdersSince(token: string, sinceIso: string, f: Fetch = fetch): Promise<EbayOrderLine[]> {
  type Raw = {
    orders?: {
      orderId?: string;
      creationDate?: string;
      cancelStatus?: { cancelState?: string };
      buyer?: { username?: string };
      lineItems?: { lineItemId?: string; legacyItemId?: string; sku?: string; title?: string; quantity?: number; total?: { value?: string } }[];
    }[];
    next?: string;
  };
  const out: EbayOrderLine[] = [];
  const filter = `creationdate:[${sinceIso}..]`;
  for (let offset = 0, page = 0; page < 10; page++, offset += 50) {
    const j = await call<Raw>(f, token, "GET", `/sell/fulfillment/v1/order?filter=${encodeURIComponent(filter)}&limit=50&offset=${offset}`);
    for (const o of j.orders ?? []) {
      const cancelled = !!o.cancelStatus?.cancelState && o.cancelStatus.cancelState !== "NONE_REQUESTED";
      for (const li of o.lineItems ?? []) {
        if (!o.orderId || !li.lineItemId) continue;
        out.push({
          orderId: o.orderId,
          lineItemId: li.lineItemId,
          legacyItemId: li.legacyItemId ?? null,
          sku: li.sku ?? null,
          title: li.title ?? "",
          quantity: li.quantity ?? 1,
          totalUsd: Number(li.total?.value ?? 0),
          buyerUsername: o.buyer?.username ?? null,
          createdAt: o.creationDate ?? new Date().toISOString(),
          cancelled,
        });
      }
    }
    if (!j.next || !(j.orders ?? []).length) break;
  }
  return out;
}

export type ShipTo = {
  fullName: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  stateOrProvince: string | null;
  postalCode: string | null;
  countryCode: string;
  phone: string | null;
};

export type OrderDetail = {
  orderId: string;
  shipTo: ShipTo | null;
  lineItems: { lineItemId: string; title: string; quantity: number; sku: string | null; totalUsd: number }[];
  totalUsd: number;
};

/**
 * 1件の注文（宛名を含む）：Fulfillment API getOrder
 * https://developer.ebay.com/api-docs/sell/fulfillment/resources/order/methods/getOrder
 * 宛名は印刷のときだけ取得し、アプリには保存しない
 */
export async function getOrderDetail(token: string, orderId: string, f: Fetch = fetch): Promise<OrderDetail> {
  type Raw = {
    orderId?: string;
    pricingSummary?: { total?: { value?: string } };
    lineItems?: { lineItemId?: string; title?: string; quantity?: number; sku?: string; total?: { value?: string } }[];
    fulfillmentStartInstructions?: {
      shippingStep?: {
        shipTo?: {
          fullName?: string;
          contactAddress?: { addressLine1?: string; addressLine2?: string; city?: string; stateOrProvince?: string; postalCode?: string; countryCode?: string };
          primaryPhone?: { phoneNumber?: string };
        };
      };
    }[];
  };
  const j = await call<Raw>(f, token, "GET", `/sell/fulfillment/v1/order/${encodeURIComponent(orderId)}`);
  const st = j.fulfillmentStartInstructions?.[0]?.shippingStep?.shipTo;
  const a = st?.contactAddress;
  return {
    orderId: j.orderId ?? orderId,
    shipTo:
      st && a
        ? {
            fullName: st.fullName ?? "",
            addressLine1: a.addressLine1 ?? "",
            addressLine2: a.addressLine2 || null,
            city: a.city ?? "",
            stateOrProvince: a.stateOrProvince || null,
            postalCode: a.postalCode || null,
            countryCode: a.countryCode ?? "",
            phone: st.primaryPhone?.phoneNumber || null,
          }
        : null,
    lineItems: (j.lineItems ?? []).map((l) => ({
      lineItemId: l.lineItemId ?? "",
      title: l.title ?? "",
      quantity: l.quantity ?? 1,
      sku: l.sku ?? null,
      totalUsd: Number(l.total?.value ?? 0),
    })),
    totalUsd: Number(j.pricingSummary?.total?.value ?? 0),
  };
}

/** eBay が受け付ける配送会社コード（Trading API の ShippingCarrierCodeType と同じ） */
export const CARRIER_CODES = ["JapanPost", "FedEx", "DHL", "UPS", "USPS", "Other"] as const;
export type CarrierCode = (typeof CARRIER_CODES)[number];

/**
 * 発送済みにして追跡番号を登録する：Fulfillment API createShippingFulfillment
 * https://developer.ebay.com/api-docs/sell/fulfillment/resources/order/shipping_fulfillment/methods/createShippingFulfillment
 */
export async function createShippingFulfillment(
  token: string,
  o: { orderId: string; lineItems: { lineItemId: string; quantity: number }[]; carrier: CarrierCode; trackingNumber: string; shippedAt: string },
  f: Fetch = fetch,
): Promise<{ fulfillmentId: string | null }> {
  const res = await f(`${API}/sell/fulfillment/v1/order/${encodeURIComponent(o.orderId)}/shipping_fulfillment`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      lineItems: o.lineItems,
      shippedDate: o.shippedAt,
      shippingCarrierCode: o.carrier,
      trackingNumber: o.trackingNumber,
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    const errs = ((text ? JSON.parse(text) : {}) as EbayErrorJson).errors ?? [];
    throw new EbayApiError(
      `eBay への発送登録に失敗しました（${res.status}）：${errs.map((e) => e.longMessage || e.message).join(" / ") || "不明なエラー"}`,
      res.status,
      errs.map((e) => e.errorId ?? 0),
    );
  }
  const loc = res.headers.get("location");
  return { fulfillmentId: loc ? decodeURIComponent(loc.split("/").pop() ?? "") || null : null };
}
