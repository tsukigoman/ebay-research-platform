"use server";

import { desc, eq, inArray } from "drizzle-orm";
import { refresh } from "next/cache";
import { backupDatabase, db, schema } from "@/lib/db";
import { PRODUCT_STATUSES, isProductStatus, type ProductStatus } from "@/lib/status";

// 個人のローカル運用（ログインなし）前提。クラウド公開・スタッフ追加時（フェーズ5）に認証チェックを追加すること。

/** 数値入力（空欄は既定値、マイナスは 0 に丸める） */
const num = (fd: FormData, k: string, d = 0) => {
  const v = fd.get(k);
  if (v === null || v === "") return d;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, n) : d;
};
const optNum = (fd: FormData, k: string) => {
  const v = fd.get(k);
  if (v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, n) : null;
};
const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
};
const bool = (fd: FormData, k: string) => fd.get(k) === "on" || fd.get(k) === "true";
const oneOf = <T extends string>(v: string | null, opts: readonly T[], d: T): T =>
  opts.includes(v as T) ? (v as T) : d;

/** 入力エラーは throw せず返す（本番ビルドでは throw したメッセージが画面に届かないため） */
export type ActionResult = { error?: string };

export async function saveProduct(fd: FormData): Promise<ActionResult & { id?: number }> {
  const id = optNum(fd, "id");
  const now = new Date().toISOString();
  const title = str(fd, "title");
  if (!title) return { error: "商品名を入力してください" };

  const product = {
    title,
    condition: oneOf(str(fd, "condition"), ["new", "used"] as const, "new"),
    status: oneOf(str(fd, "status"), PRODUCT_STATUSES, "candidate"),
    feeProfileId: optNum(fd, "feeProfileId"),
    shippingServiceId: optNum(fd, "shippingServiceId"),
    weightG: num(fd, "weightG"),
    lengthCm: num(fd, "lengthCm"),
    widthCm: num(fd, "widthCm"),
    heightCm: num(fd, "heightCm"),
    imageUrl: str(fd, "imageUrl"),
    assignee: str(fd, "assignee"),
    memo: str(fd, "memo"),
    updatedAt: now,
  };
  const listing = {
    url: str(fd, "ebayUrl"),
    imageUrl: str(fd, "ebayImageUrl"),
    priceUsd: num(fd, "priceUsd"),
    shippingUsd: num(fd, "shippingUsd"),
    competitorCount: optNum(fd, "competitorCount"),
    sold30d: optNum(fd, "sold30d"),
    sold90d: optNum(fd, "sold90d"),
    soldSource: "manual" as const,
    fetchedAt: now,
  };
  const offer = {
    platform: oneOf(str(fd, "platform"), ["rakuten", "yahoo", "amazon", "mercari", "other"] as const, "other"),
    url: str(fd, "sourceUrl"),
    priceJpy: num(fd, "sourcePriceJpy"),
    domesticShippingJpy: num(fd, "domesticShippingJpy"),
    inStock: bool(fd, "inStock"),
    taxTreatment: oneOf(str(fd, "taxTreatment"), ["invoice", "none", "kobutsu"] as const, "invoice"),
    fetchedAt: now,
  };

  const match = {
    jan: str(fd, "jan"),
    ebayQuery: str(fd, "ebayQuery"),
    matchMethod: str(fd, "matchMethod"),
    matchConfidence: str(fd, "matchConfidence"),
  };
  const actor = str(fd, "actor") === "research" ? "research" : "user";

  const savedId = db.transaction((tx) => {
    if (id) {
      const before = tx.select({ status: schema.products.status }).from(schema.products).where(eq(schema.products.id, id)).get();
      tx.update(schema.products).set(product).where(eq(schema.products.id, id)).run();
      if (before && before.status !== product.status)
        tx.insert(schema.statusHistory)
          .values({ productId: id, fromStatus: before.status, toStatus: product.status, actor: "user", note: "編集画面で変更", createdAt: now })
          .run();
      const l = tx.select().from(schema.ebayListings).where(eq(schema.ebayListings.productId, id)).get();
      if (l) tx.update(schema.ebayListings).set(listing).where(eq(schema.ebayListings.id, l.id)).run();
      else tx.insert(schema.ebayListings).values({ ...listing, productId: id }).run();
      const o = tx.select().from(schema.sourceOffers).where(eq(schema.sourceOffers.productId, id)).get();
      if (o) tx.update(schema.sourceOffers).set(offer).where(eq(schema.sourceOffers.id, o.id)).run();
      else tx.insert(schema.sourceOffers).values({ ...offer, productId: id }).run();
      return id;
    } else {
      const res = tx.insert(schema.products).values({ ...product, ...match, createdAt: now }).run();
      const pid = Number(res.lastInsertRowid);
      tx.insert(schema.ebayListings).values({ ...listing, productId: pid }).run();
      tx.insert(schema.sourceOffers).values({ ...offer, productId: pid }).run();
      tx.insert(schema.statusHistory)
        .values({ productId: pid, fromStatus: null, toStatus: product.status, actor, note: actor === "research" ? "自動リサーチから保存" : "手で追加", createdAt: now })
        .run();
      return pid;
    }
  });
  refresh();
  return { id: savedId };
}

export async function deleteProduct(id: number) {
  db.transaction((tx) => {
    const offerIds = tx
      .select({ id: schema.sourceOffers.id })
      .from(schema.sourceOffers)
      .where(eq(schema.sourceOffers.productId, id))
      .all()
      .map((o) => o.id);
    const listingIds = tx
      .select({ id: schema.ebayListings.id })
      .from(schema.ebayListings)
      .where(eq(schema.ebayListings.productId, id))
      .all()
      .map((l) => l.id);
    if (offerIds.length) tx.delete(schema.priceHistory).where(inArray(schema.priceHistory.sourceOfferId, offerIds)).run();
    if (listingIds.length)
      tx.delete(schema.priceHistory).where(inArray(schema.priceHistory.ebayListingId, listingIds)).run();
    tx.delete(schema.alerts).where(eq(schema.alerts.productId, id)).run();
    tx.delete(schema.verifications).where(eq(schema.verifications.productId, id)).run();
    tx.delete(schema.profitChecks).where(eq(schema.profitChecks.productId, id)).run();
    tx.delete(schema.statusHistory).where(eq(schema.statusHistory.productId, id)).run();
    tx.delete(schema.ebayListings).where(eq(schema.ebayListings.productId, id)).run();
    tx.delete(schema.sourceOffers).where(eq(schema.sourceOffers.productId, id)).run();
    tx.delete(schema.products).where(eq(schema.products.id, id)).run();
  });
  refresh();
}

export async function setProductStatus(id: number, status: ProductStatus) {
  if (!isProductStatus(status)) return;
  const { setStatus } = await import("@/lib/pipeline");
  setStatus(id, status, "user", "手動で変更");
  refresh();
}

/** 「検証 → 利益計算」を今すぐ実行する */
export async function runPipelineNow(): Promise<{ summary?: import("@/lib/pipeline").StepSummary; error?: string }> {
  const { runPipeline } = await import("@/lib/pipeline");
  const summary = await runPipeline({ trigger: "manual" });
  refresh();
  if (!summary) return { error: "いま自動処理が動いています。少し待ってからもう一度押してください" };
  return { summary };
}

/** 人が「同じ商品です／別の商品です」を押した */
export async function verifyProductManually(id: number, verdict: "same" | "different") {
  if (verdict !== "same" && verdict !== "different") return;
  const { verifyManually } = await import("@/lib/pipeline");
  await verifyManually(id, verdict);
  refresh();
}

export async function savePipelineSettings(fd: FormData): Promise<ActionResult> {
  const interval = Math.round(num(fd, "pipelineIntervalMin", 30));
  if (interval < 5 || interval > 1440) return { error: "間隔は 5〜1440 分で入力してください" };
  db.update(schema.settings)
    .set({
      pipelineAuto: bool(fd, "pipelineAuto"),
      pipelineIntervalMin: interval,
      pipelineAiVerify: bool(fd, "pipelineAiVerify"),
      pipelineAiLimit: Math.min(100, Math.round(num(fd, "pipelineAiLimit", 10))),
    })
    .where(eq(schema.settings.id, 1))
    .run();
  refresh();
  return {};
}

export async function saveSettings(fd: FormData): Promise<ActionResult> {
  const current = db.select().from(schema.settings).where(eq(schema.settings.id, 1)).get()!;
  const fxRate = num(fd, "fxRate", current.fxRate);
  const marketRate = num(fd, "marketRate", current.marketRate);
  if (fxRate <= 0 || marketRate <= 0) return { error: "為替レートを入力してください" };
  const now = new Date().toISOString();
  // 固定レートを変えた or 「見直し済み」にチェック → 見直し日と、その時点の実勢を記録
  const reviewed = fxRate !== current.fxRate || bool(fd, "fxReviewed");
  db.update(schema.settings)
    .set({
      fxRate,
      fxUpdatedAt: reviewed ? now : current.fxUpdatedAt,
      marketRate,
      marketRateUpdatedAt: marketRate !== current.marketRate ? now : current.marketRateUpdatedAt,
      marketRateAtReview: reviewed ? marketRate : current.marketRateAtReview,
      fxMarginYen: num(fd, "fxMarginYen", 5),
      fxReviewThresholdYen: num(fd, "fxReviewThresholdYen", 5) || 5,
      fxReviewDays: Math.round(num(fd, "fxReviewDays", 30)) || 30,
      salesTaxRate: num(fd, "salesTaxRate"),
      nonInvoiceCreditRate: Math.min(100, num(fd, "nonInvoiceCreditRate")),
      adRate: num(fd, "adRate"),
      payoneerRate: num(fd, "payoneerRate"),
      feeTaxRate: Math.min(100, Math.max(0, num(fd, "feeTaxRate", 10))),
      packagingJpy: num(fd, "packagingJpy"),
      volumetricDivisor: num(fd, "volumetricDivisor", 5000) || 5000,
      taxRefundEnabled: bool(fd, "taxRefundEnabled"),
      ddpEnabled: bool(fd, "ddpEnabled"),
      dutyRate: num(fd, "dutyRate"),
      ddpFeeJpy: num(fd, "ddpFeeJpy"),
      targetMinProfit: num(fd, "targetMinProfit"),
      targetMinMargin: num(fd, "targetMinMargin"),
      defaultFeeProfileId: optNum(fd, "defaultFeeProfileId"),
      defaultShippingServiceId: optNum(fd, "defaultShippingServiceId"),
    })
    .where(eq(schema.settings.id, 1))
    .run();
  refresh();
  return {};
}

export async function saveFeeProfile(fd: FormData) {
  const id = optNum(fd, "id");
  const values = {
    name: str(fd, "name") ?? "名称未設定",
    fvfRate: num(fd, "fvfRate"),
    fixedFeeLowUsd: num(fd, "fixedFeeLowUsd"),
    fixedFeeHighUsd: num(fd, "fixedFeeHighUsd"),
    intlFeeRate: num(fd, "intlFeeRate"),
  };
  if (id) db.update(schema.feeProfiles).set(values).where(eq(schema.feeProfiles.id, id)).run();
  else db.insert(schema.feeProfiles).values(values).run();
  refresh();
}

export async function deleteFeeProfile(id: number) {
  const count = db.select().from(schema.feeProfiles).all().length;
  if (count <= 1) return; // 最低1つは残す
  db.delete(schema.feeProfiles).where(eq(schema.feeProfiles.id, id)).run();
  refresh();
}

/** 送料サービスと料金表をまとめて保存。tiers は "重量g,料金円" を1行ずつ */
export async function saveShippingService(fd: FormData) {
  const id = optNum(fd, "id");
  const values = {
    carrier: str(fd, "carrier") ?? "未設定",
    name: str(fd, "name") ?? "未設定",
    destination: str(fd, "destination") ?? "US",
    note: str(fd, "note"),
  };
  const tiers = String(fd.get("tiers") ?? "")
    .split(/\r?\n/)
    .map((line) => line.split(/[,\t\s]+/).map(Number))
    .filter(([w, p]) => Number.isFinite(w) && Number.isFinite(p) && w > 0 && p >= 0);

  db.transaction((tx) => {
    let sid = id;
    if (sid) tx.update(schema.shippingServices).set(values).where(eq(schema.shippingServices.id, sid)).run();
    else sid = Number(tx.insert(schema.shippingServices).values(values).run().lastInsertRowid);
    tx.delete(schema.shippingRates).where(eq(schema.shippingRates.serviceId, sid)).run();
    for (const [w, p] of tiers)
      tx.insert(schema.shippingRates).values({ serviceId: sid, weightToG: w, priceJpy: p }).run();
  });
  refresh();
}

export async function deleteShippingService(id: number) {
  const count = db.select().from(schema.shippingServices).all().length;
  if (count <= 1) return; // 最低1つは残す
  db.transaction((tx) => {
    tx.delete(schema.shippingRates).where(eq(schema.shippingRates.serviceId, id)).run();
    tx.delete(schema.shippingServices).where(eq(schema.shippingServices.id, id)).run();
  });
  refresh();
}

/** DB のバックアップを data/backups に作成し、保存先パスを返す */
export async function createBackup(): Promise<string> {
  return backupDatabase();
}

// ---------- 自動リサーチ ----------

export async function saveApiCredentials(fd: FormData): Promise<ActionResult> {
  const { CREDENTIAL_KEYS, setCredential } = await import("@/lib/credentials");
  for (const k of CREDENTIAL_KEYS) {
    if (fd.get(`clear_${k}`) === "on") {
      setCredential(k, null);
      continue;
    }
    const v = str(fd, k);
    if (v) {
      if (k === "rakutenReferer" && !/^https?:\/\//.test(v))
        return { error: "楽天に登録したサイトURL は https:// から始めてください" };
      if (k === "anthropicApiKey" && !v.startsWith("sk-ant-"))
        return { error: "Anthropic の API キーは「sk-ant-」から始まります" };
      if (k === "amazonPartnerTag" && !/^[\w.-]+-\d{2}$/.test(v))
        return { error: "Amazon のトラッキングID は「xxxx-22」の形で入力してください" };
      setCredential(k, v);
    }
  }
  refresh();
  return {};
}

export async function testApiConnection(kind: "ebay" | "rakuten" | "yahoo" | "amazon" | "anthropic"): Promise<{ ok: boolean; message: string }> {
  const { getCredentials } = await import("@/lib/credentials");
  const c = getCredentials();
  try {
    if (kind === "ebay") {
      if (!c.ebayAppId || !c.ebayCertId) return { ok: false, message: "App ID と Cert ID を入力してください" };
      const { getEbayToken, searchEbay } = await import("@/lib/integrations/ebay");
      const token = await getEbayToken(c.ebayAppId, c.ebayCertId);
      const r = await searchEbay({ token, query: "pokemon card", limit: 1 });
      return { ok: true, message: `接続できました（"pokemon card" の出品 ${r.total.toLocaleString()} 件）` };
    }
    if (kind === "rakuten") {
      if (!c.rakutenAppId || !c.rakutenAccessKey || !c.rakutenReferer)
        return { ok: false, message: "アプリID・アクセスキー・登録したサイトURL を入力してください" };
      const { searchRakuten } = await import("@/lib/integrations/japan");
      const r = await searchRakuten({
        appId: c.rakutenAppId,
        accessKey: c.rakutenAccessKey,
        referer: c.rakutenReferer,
        keyword: "ポケモンカード",
        hits: 1,
      });
      return { ok: true, message: `接続できました（${r.length} 件取得）` };
    }
    if (kind === "anthropic") {
      if (!c.anthropicApiKey) return { ok: false, message: "Anthropic の API キーを入力してください" };
      const { default: Anthropic } = await import("@anthropic-ai/sdk");
      const { getSettingsBundle } = await import("@/lib/data");
      const model = getSettingsBundle().settings.aiVerifyModel;
      try {
        // モデル情報の取得だけなので料金はかかりません
        const m = await new Anthropic({ apiKey: c.anthropicApiKey }).models.retrieve(model);
        return { ok: true, message: `接続できました（${m.display_name} を使えます）` };
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError) return { ok: false, message: "API キーが正しくありません" };
        if (e instanceof Anthropic.NotFoundError) return { ok: false, message: `この API キーでは ${model} を使えません` };
        throw e;
      }
    }
    if (kind === "amazon") {
      if (!c.amazonCredentialId || !c.amazonCredentialSecret || !c.amazonPartnerTag)
        return { ok: false, message: "Credential ID・Credential Secret・トラッキングID を入力してください" };
      const { getAmazonToken, searchAmazon } = await import("@/lib/integrations/amazon");
      const token = await getAmazonToken(c.amazonCredentialId, c.amazonCredentialSecret);
      const r = await searchAmazon({ token, partnerTag: c.amazonPartnerTag, keyword: "ポケモンカード", pages: 1 });
      return { ok: true, message: `接続できました（${r.length} 件取得）` };
    }
    if (!c.yahooClientId) return { ok: false, message: "Client ID を入力してください" };
    const { searchYahoo } = await import("@/lib/integrations/japan");
    const r = await searchYahoo({ clientId: c.yahooClientId, keyword: "ポケモンカード", results: 1 });
    return { ok: true, message: `接続できました（${r.length} 件取得）` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "接続に失敗しました" };
  }
}

export async function runKeywordResearch(input: import("@/lib/research").ResearchInput) {
  const { runResearch } = await import("@/lib/research");
  if (!input.jpKeyword.trim() && !input.enKeyword.trim())
    return {
      ebay: null,
      offers: [],
      errors: ["キーワードを入力してください"],
      weightG: input.weightG,
      minPriceJpy: 0,
      excluded: 0,
      estimatedShippingJpy: 0,
      matchedEach: false,
      matchedCount: 0,
      aiChecked: 0,
    };
  return runResearch(input);
}

/** 日本発の売れ筋ベスト20を調べる（eBay・楽天・Yahoo! の公式 API） */
export async function runBestsellerResearch(input: import("@/lib/bestsellers").BestsellerInput) {
  const { runBestsellers } = await import("@/lib/bestsellers");
  try {
    return await runBestsellers(input);
  } catch (e) {
    return {
      ranAt: new Date().toISOString(),
      condition: input.condition,
      genres: input.genres,
      items: [],
      checked: 0,
      errors: [e instanceof Error ? e.message : "売れ筋を調べられませんでした"],
      weightG: 0,
    } satisfies import("@/lib/bestseller-rules").BestsellerRun;
  }
}

export type SaveResearchItemInput = {
  title: string;
  condition: "new" | "used";
  platform: "rakuten" | "yahoo" | "amazon";
  sourceUrl: string;
  sourceImageUrl: string | null;
  sourcePriceJpy: number;
  domesticShippingJpy: number;
  inStock: boolean;
  ebayPriceUsd: number;
  ebayUrl: string | null;
  ebayImageUrl: string | null;
  competitorCount: number | null;
  /** 売れた実績（仕入れ判断で入れた数字から。ひと月・90日あたりに直した数） */
  sold30d?: number | null;
  sold90d?: number | null;
  weightG: number;
  memo: string;
  jan?: string | null;
  ebayQuery?: string | null;
  matchMethod?: string | null;
  matchConfidence?: string | null;
  /** リサーチ時の AI 判定（チェックしていれば） */
  ai?: { verdict: "same" | "different" | "unsure" | "error"; reason: string } | null;
};

export async function saveResearchItem(
  i: SaveResearchItemInput,
): Promise<ActionResult & { status?: ProductStatus; note?: string }> {
  const fd = new FormData();
  const set = (k: string, v: string | number | boolean | null) => {
    if (v === null || v === undefined) return;
    fd.set(k, typeof v === "boolean" ? (v ? "on" : "") : String(v));
  };
  set("title", i.title.slice(0, 200));
  set("condition", i.condition);
  set("status", "candidate");
  set("platform", i.platform);
  set("sourceUrl", i.sourceUrl);
  set("imageUrl", i.sourceImageUrl);
  set("sourcePriceJpy", i.sourcePriceJpy);
  set("domesticShippingJpy", i.domesticShippingJpy);
  set("inStock", i.inStock);
  set("taxTreatment", "invoice");
  set("priceUsd", i.ebayPriceUsd);
  set("shippingUsd", 0);
  set("ebayUrl", i.ebayUrl);
  set("ebayImageUrl", i.ebayImageUrl);
  set("competitorCount", i.competitorCount);
  set("sold30d", i.sold30d ?? null);
  set("sold90d", i.sold90d ?? null);
  set("weightG", i.weightG);
  set("memo", i.memo);
  set("jan", i.jan ?? null);
  set("ebayQuery", i.ebayQuery ?? null);
  set("matchMethod", i.matchMethod ?? null);
  set("matchConfidence", i.matchConfidence ?? null);
  set("actor", "research");
  const res = await saveProduct(fd);
  if (res.error || !res.id) return res;
  // 保存したらすぐ、この商品だけ「検証 → 利益計算」を通す
  const { recordVerification, runPipeline } = await import("@/lib/pipeline");
  if (i.ai && i.ai.verdict !== "error")
    recordVerification(res.id, { verdict: i.ai.verdict, method: "ai", reason: i.ai.reason, model: null });
  await runPipeline({ productIds: [res.id], trigger: "save" });
  const p = db.select().from(schema.products).where(eq(schema.products.id, res.id)).get();
  const ck = db
    .select()
    .from(schema.profitChecks)
    .where(eq(schema.profitChecks.productId, res.id))
    .orderBy(desc(schema.profitChecks.id))
    .get();
  refresh();
  return {
    status: p?.status,
    note: p?.status === "candidate" ? "同じ商品かの確認待ち" : p?.status === "verified" ? ck?.reason : undefined,
  };
}

export async function saveResearchDefaults(fd: FormData): Promise<ActionResult> {
  db.update(schema.settings)
    .set({
      defaultWeightG: num(fd, "defaultWeightG", 500) || 500,
      defaultDomesticShippingJpy: Math.max(0, num(fd, "defaultDomesticShippingJpy", 600)),
      excludeWords: (str(fd, "excludeWords") ?? "").slice(0, 500),
      aiVerifyModel: oneOf(
        str(fd, "aiVerifyModel"),
        ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"] as const,
        "claude-opus-5-5",
      ),
      ebayPriceBasis: str(fd, "ebayPriceBasis") === "median" ? "median" : "p25",
    })
    .where(eq(schema.settings.id, 1))
    .run();
  refresh();
  return {};
}

export type AmazonLookup =
  | { ok: true; url: string; asin: string; title: string; priceJpy: number; imageUrl: string | null; inStock: boolean }
  | { ok: false; url: string | null; asin: string | null; message: string };

/**
 * Amazon の商品URL（または ASIN）から商品情報を取る。
 * API が使えない間は、URL をきれいな形（/dp/ASIN）に直すだけにして、価格は手入力してもらう（ページの読み取りはしない）
 */
export async function lookupAmazonUrl(input: string): Promise<AmazonLookup> {
  const { extractAsin, canonicalAmazonUrl, getAmazonToken, getAmazonItem } = await import("@/lib/integrations/amazon");
  const asin = extractAsin(input);
  if (!asin)
    return {
      ok: false,
      url: null,
      asin: null,
      message:
        "URL から商品（ASIN）を読み取れませんでした。商品ページの URL（amazon.co.jp/…/dp/XXXXXXXXXX）を貼ってください。amzn.asia の短縮URLは、一度ブラウザで開いてから表示された URL を貼ってください",
    };
  const url = canonicalAmazonUrl(asin);
  const { getCredentials } = await import("@/lib/credentials");
  const c = getCredentials();
  if (!c.amazonCredentialId || !c.amazonCredentialSecret || !c.amazonPartnerTag)
    return {
      ok: false,
      url,
      asin,
      message: `ASIN ${asin} を読み取りました。Amazon の API が未設定のため、価格と在庫は商品ページを見て手入力してください`,
    };
  try {
    const token = await getAmazonToken(c.amazonCredentialId, c.amazonCredentialSecret);
    const item = await getAmazonItem({ token, partnerTag: c.amazonPartnerTag, asin });
    if (!item) return { ok: false, url, asin, message: `ASIN ${asin} の価格が取れませんでした（出品者がいない可能性）。手入力してください` };
    return { ok: true, url, asin, title: item.title, priceJpy: item.priceJpy, imageUrl: item.imageUrl, inStock: item.inStock };
  } catch (e) {
    return { ok: false, url, asin, message: `${e instanceof Error ? e.message : "取得に失敗しました"}。価格は手入力してください` };
  }
}

/**
 * リサーチ画面で国内送料を直す。remember が true なら、そのストアの送料として覚えて次回から自動で使う。
 * 戻り値は計算し直した行（同じストアの行をまとめて渡す）
 */
export async function updateShopShipping(input: {
  rows: import("@/lib/research").ResearchRow[];
  shippingJpy: number;
  weightG: number;
  remember: boolean;
}): Promise<{ rows: import("@/lib/research").ResearchRow[] } | { error: string }> {
  const yenVal = Math.round(Number(input.shippingJpy));
  if (!Number.isFinite(yenVal) || yenVal < 0 || yenVal > 100000) return { error: "送料は 0〜100,000 円で入力してください" };
  const { recalcRowsWithShipping } = await import("@/lib/research");
  const { setStoreShipping } = await import("@/lib/store-shipping");
  const first = input.rows[0];
  if (input.remember && first?.shop) setStoreShipping(first.platform, first.shop, yenVal);
  return { rows: recalcRowsWithShipping(input.rows, yenVal, input.weightG) };
}

export async function deleteStoreShipping(platform: string, shop: string) {
  const { setStoreShipping } = await import("@/lib/store-shipping");
  setStoreShipping(platform, shop, null);
  refresh();
}

/** 1時間以内に「承認されていない」と分かった App ID は、もう一度問い合わせない */
let insightsDeniedUntil = 0;

/** eBay で同じ商品が過去にいつ・いくらで売れたか（取れる範囲で） */
export async function getSalesHistory(input: {
  query: string;
  itemIds: string[];
  condition: "new" | "used" | "any";
}): Promise<import("@/lib/sales-history").SalesHistory | { error: string }> {
  const { getCredentials } = await import("@/lib/credentials");
  const { EbayScopeError, SCOPE_INSIGHTS, getEbayItem, getEbayToken, searchEbaySales } = await import("@/lib/integrations/ebay");
  const c = getCredentials();
  if (!c.ebayAppId || !c.ebayCertId) return { error: "eBay の App ID と Cert ID を「API キー」に入れてください" };
  const query = input.query.trim();
  const errors: string[] = [];

  type Insights = import("@/lib/sales-history").SalesInsights;
  const insightsTask = async (): Promise<Insights> => {
    if (!query) return { status: "error", message: "検索する語がありません" };
    if (Date.now() < insightsDeniedUntil) return { status: "not_approved" };
    try {
      const token = await getEbayToken(c.ebayAppId!, c.ebayCertId!, fetch, SCOPE_INSIGHTS);
      const r = await searchEbaySales({ token, query, condition: input.condition, limit: 50 });
      return { status: "ok", ...r };
    } catch (e) {
      if (e instanceof EbayScopeError) {
        insightsDeniedUntil = Date.now() + 3_600_000;
        return { status: "not_approved" };
      }
      return { status: "error", message: e instanceof Error ? e.message : "販売履歴を取得できませんでした" };
    }
  };

  const itemsTask = async () => {
    const ids = [...new Set(input.itemIds.filter(Boolean))].slice(0, 5);
    if (!ids.length) return [];
    try {
      const token = await getEbayToken(c.ebayAppId!, c.ebayCertId!);
      const got = await Promise.all(ids.map((id) => getEbayItem({ token, itemId: id }).catch(() => null)));
      if (got.some((g) => g === null)) errors.push("一部の出品は情報を取得できませんでした（終了した出品など）");
      return got.filter((g) => g !== null);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : "eBay の出品情報を取得できませんでした");
      return [];
    }
  };

  const [insights, items] = await Promise.all([insightsTask(), itemsTask()]);
  return { query, insights, items, errors };
}

// ───────────── 出品（英語の出品文 → eBay に下書き保存 → 人が「出品OK」） ─────────────

export async function generateListingDraft(productId: number): Promise<ActionResult> {
  const { generateDraft } = await import("@/lib/listing");
  const r = await generateDraft(Number(productId));
  refresh();
  return r;
}

export async function saveListingDraft(productId: number, f: import("@/lib/listing").DraftForm): Promise<ActionResult> {
  const { saveDraftForm } = await import("@/lib/listing");
  saveDraftForm(Number(productId), {
    titleEn: String(f.titleEn ?? ""),
    descriptionEn: String(f.descriptionEn ?? ""),
    aspects: (Array.isArray(f.aspects) ? f.aspects : [])
      .filter((a) => a && typeof a.name === "string" && typeof a.value === "string")
      .map((a) => ({ name: a.name.trim().slice(0, 65), value: a.value.trim().slice(0, 65) }))
      .filter((a) => a.name),
    categoryId: f.categoryId ? String(f.categoryId).replace(/\D/g, "") || null : null,
    categoryName: f.categoryName ? String(f.categoryName).slice(0, 300) : null,
    conditionNote: f.conditionNote ? String(f.conditionNote).slice(0, 1000) : null,
    imageUrls: String(f.imageUrls ?? ""),
    quantity: Number(f.quantity) || 1,
  });
  refresh();
  return {};
}

export async function pushListingDraft(productId: number): Promise<ActionResult> {
  const { pushDraft } = await import("@/lib/listing");
  const r = await pushDraft(Number(productId));
  refresh();
  return r;
}

export async function publishListing(productId: number): Promise<ActionResult & { listingId?: string }> {
  const { publishDraft } = await import("@/lib/listing");
  const r = await publishDraft(Number(productId));
  refresh();
  return r;
}

export async function searchEbayCategories(q: string): Promise<{ items?: import("@/lib/integrations/ebay-sell").CategorySuggestion[]; error?: string }> {
  const query = String(q ?? "").trim();
  if (!query) return { items: [] };
  const { getCredentials } = await import("@/lib/credentials");
  const c = getCredentials();
  if (!c.ebayAppId || !c.ebayCertId) return { error: "eBay の App ID と Cert ID を設定してください" };
  try {
    const { getEbayToken } = await import("@/lib/integrations/ebay");
    const { suggestCategories } = await import("@/lib/integrations/ebay-sell");
    return { items: await suggestCategories(await getEbayToken(c.ebayAppId, c.ebayCertId), query) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "カテゴリを探せませんでした" };
  }
}

/** eBay 出品の連携：RuName を保存して、ログイン画面の URL を返す */
export async function startEbayConnect(ruName: string): Promise<{ url?: string; error?: string }> {
  const { getCredentials, setCredential } = await import("@/lib/credentials");
  const r = String(ruName ?? "").trim();
  if (r) {
    if (!/^[\w.-]{5,100}$/.test(r)) return { error: "RuName の形が正しくありません（例：Taro_Yamada-TaroYama-ebayre-abcdefg）" };
    setCredential("ebayRuName", r);
  }
  const c = getCredentials();
  if (!c.ebayAppId || !c.ebayCertId) return { error: "先に「API キー」で eBay の App ID と Cert ID を保存してください" };
  if (!c.ebayRuName) return { error: "RuName を入れてください" };
  const { consentUrl } = await import("@/lib/integrations/ebay-sell");
  refresh();
  return { url: consentUrl(c.ebayAppId, c.ebayRuName) };
}

/** ログイン後に表示されたページの URL を貼ってもらい、連携を完了する */
export async function finishEbayConnect(pasted: string): Promise<ActionResult> {
  const { getCredentials, setCredential } = await import("@/lib/credentials");
  const { exchangeAuthCode, extractAuthCode } = await import("@/lib/integrations/ebay-sell");
  const code = extractAuthCode(String(pasted ?? ""));
  if (!code) return { error: "URL に「code=」が見つかりません。ログイン後に表示されたページの URL をそのまま貼ってください" };
  const c = getCredentials();
  if (!c.ebayAppId || !c.ebayCertId || !c.ebayRuName) return { error: "App ID・Cert ID・RuName を先に保存してください" };
  try {
    const r = await exchangeAuthCode({ appId: c.ebayAppId, certId: c.ebayCertId, ruName: c.ebayRuName, code });
    setCredential("ebayRefreshToken", r.refreshToken);
    db.update(schema.settings)
      .set({ ebayUserConnectedAt: new Date().toISOString(), ebayRefreshExpiresAt: r.refreshExpiresAt })
      .where(eq(schema.settings.id, 1))
      .run();
    refresh();
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "連携に失敗しました" };
  }
}

export async function disconnectEbay() {
  const { setCredential } = await import("@/lib/credentials");
  setCredential("ebayRefreshToken", null);
  db.update(schema.settings).set({ ebayUserConnectedAt: null, ebayRefreshExpiresAt: null }).where(eq(schema.settings.id, 1)).run();
  refresh();
}

export async function loadEbayPolicies(): Promise<{ policies?: import("@/lib/integrations/ebay-sell").Policies; error?: string }> {
  const { getCredentials } = await import("@/lib/credentials");
  const c = getCredentials();
  if (!c.ebayAppId || !c.ebayCertId || !c.ebayRefreshToken) return { error: "先に eBay アカウントを連携してください" };
  try {
    const { getPolicies, getUserToken } = await import("@/lib/integrations/ebay-sell");
    const token = await getUserToken({ appId: c.ebayAppId, certId: c.ebayCertId, refreshToken: c.ebayRefreshToken });
    return { policies: await getPolicies(token) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "ポリシーを読み込めませんでした";
    return {
      error: /20403|not eligible|opted/i.test(msg)
        ? `${msg}（eBay の「ビジネスポリシー」を有効にする必要があります。手順は API キーの登録手順をご覧ください）`
        : msg,
    };
  }
}

export async function saveEbaySellSettings(fd: FormData): Promise<ActionResult> {
  const postalCode = str(fd, "postalCode");
  const state = str(fd, "stateOrProvince");
  const city = str(fd, "city");
  const policies = {
    ebayFulfillmentPolicyId: str(fd, "fulfillmentPolicyId"),
    ebayPaymentPolicyId: str(fd, "paymentPolicyId"),
    ebayReturnPolicyId: str(fd, "returnPolicyId"),
  };
  const s = db.select().from(schema.settings).where(eq(schema.settings.id, 1)).get()!;
  let locationKey = s.ebayLocationKey;
  let locationJson = s.ebayLocationJson;
  if (postalCode || state || city) {
    if (!postalCode || !state || !city) return { error: "発送元は 郵便番号・都道府県・市区町村 をすべて入れてください" };
    if (!/^\d{3}-?\d{4}$/.test(postalCode)) return { error: "郵便番号は 123-4567 の形で入れてください" };
    const addr = { postalCode, stateOrProvince: state, city };
    const json = JSON.stringify(addr);
    if (json !== s.ebayLocationJson || !s.ebayLocationKey) {
      const { getCredentials } = await import("@/lib/credentials");
      const c = getCredentials();
      if (!c.ebayAppId || !c.ebayCertId || !c.ebayRefreshToken) return { error: "発送元の登録には、先に eBay アカウントの連携が必要です" };
      try {
        const { ensureLocation, getUserToken } = await import("@/lib/integrations/ebay-sell");
        const token = await getUserToken({ appId: c.ebayAppId, certId: c.ebayCertId, refreshToken: c.ebayRefreshToken });
        // 住所を変えたときは別の名前で登録する（eBay 側の住所は上書きしない）
        const key = `jp-${postalCode.replace(/\D/g, "")}`;
        await ensureLocation(token, key, addr);
        locationKey = key;
        locationJson = json;
      } catch (e) {
        return { error: e instanceof Error ? e.message : "発送元を登録できませんでした" };
      }
    }
  }
  db.update(schema.settings)
    .set({
      ...Object.fromEntries(Object.entries(policies).filter(([, v]) => v)),
      ebayLocationKey: locationKey,
      ebayLocationJson: locationJson,
    })
    .where(eq(schema.settings.id, 1))
    .run();
  refresh();
  return {};
}

// ───────────── 売れ行きチェック・通知 ─────────────

export async function checkSalesNow(): Promise<import("@/lib/sales-watch").SalesResult> {
  const { checkSales } = await import("@/lib/sales-watch");
  const r = await checkSales("manual");
  refresh();
  return r;
}

export async function saveNotifySettings(fd: FormData): Promise<ActionResult> {
  const { setCredential } = await import("@/lib/credentials");
  const { isDiscordWebhook } = await import("@/lib/notify");
  const interval = Math.round(num(fd, "salesIntervalMin", 15));
  if (interval < 5 || interval > 1440) return { error: "確認の間隔は 5〜1440 分で入力してください" };
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const user = str(fd, "smtpUser");
  const to = str(fd, "notifyEmailTo");
  const hook = str(fd, "discordWebhookUrl");
  if (user && !email.test(user)) return { error: "送信元の Gmail アドレスの形が正しくありません" };
  if (to && !email.test(to)) return { error: "通知を受け取るメールアドレスの形が正しくありません" };
  if (hook && !isDiscordWebhook(hook)) return { error: "Discord の Webhook URL は https://discord.com/api/webhooks/… の形です" };
  if (fd.get("clear_smtp") === "on") {
    setCredential("smtpUser", null);
    setCredential("smtpPass", null);
  } else {
    if (user) setCredential("smtpUser", user);
    const pass = str(fd, "smtpPass");
    if (pass) setCredential("smtpPass", pass);
  }
  if (fd.get("clear_discordWebhookUrl") === "on") setCredential("discordWebhookUrl", null);
  else if (hook) setCredential("discordWebhookUrl", hook);
  db.update(schema.settings)
    .set({ salesWatch: bool(fd, "salesWatch"), salesIntervalMin: interval, notifyEmailTo: to })
    .where(eq(schema.settings.id, 1))
    .run();
  refresh();
  return {};
}

export async function testNotify(): Promise<{ ok: boolean; message: string }> {
  const { notifyAll } = await import("@/lib/notify");
  const r = await notifyAll("【eBay リサーチ】通知のテスト", "この通知が届いていれば、売れたときのお知らせも届きます。");
  if (!r.sent.length && !r.errors.length) return { ok: false, message: "通知先が未設定です。Gmail か Discord を入れて保存してください" };
  return { ok: r.errors.length === 0, message: [r.sent.length ? `送信しました：${r.sent.join("・")}` : null, ...r.errors].filter(Boolean).join(" / ") };
}

// ───────────── 仕入れの準備（購入は人が行う） ─────────────

export async function recheckSupplierNow(productId: number) {
  const { recheckSupplier } = await import("@/lib/purchase");
  const r = await recheckSupplier(Number(productId));
  refresh();
  return r;
}

export async function markPurchasedAction(
  productId: number,
  i: { priceJpy: number; shippingJpy: number; supplierOrderNo: string; memo: string; supplierUrl: string },
): Promise<ActionResult & { profitJpy?: number | null }> {
  const { markPurchased } = await import("@/lib/purchase");
  const url = String(i.supplierUrl ?? "").trim();
  if (url && !/^https:\/\//.test(url)) return { error: "仕入れ先の URL は https:// から始めてください" };
  const r = markPurchased(Number(productId), {
    priceJpy: Math.round(Number(i.priceJpy)),
    shippingJpy: Math.max(0, Math.round(Number(i.shippingJpy) || 0)),
    supplierOrderNo: String(i.supplierOrderNo ?? "").trim().slice(0, 100) || null,
    memo: String(i.memo ?? "").trim().slice(0, 500) || null,
    supplierUrl: url || null,
  });
  refresh();
  return r;
}

// ───────────── 入荷・発送 ─────────────

export async function setInboundAction(productId: number, carrier: string, tracking: string): Promise<ActionResult> {
  const { setInbound } = await import("@/lib/shipping");
  const r = setInbound(Number(productId), String(carrier ?? ""), String(tracking ?? ""));
  refresh();
  return r;
}

export async function markReceivedAction(productId: number): Promise<ActionResult> {
  const { markReceived } = await import("@/lib/shipping");
  const r = markReceived(Number(productId));
  refresh();
  return r;
}

export async function markShippedAction(productId: number, method: string, tracking: string): Promise<ActionResult & { uploaded?: boolean }> {
  const { markShipped } = await import("@/lib/shipping");
  const r = await markShipped(Number(productId), String(method ?? ""), String(tracking ?? ""));
  refresh();
  return r;
}

export async function saveSenderSettings(fd: FormData): Promise<ActionResult> {
  const name = str(fd, "senderName");
  const address = (typeof fd.get("senderAddress") === "string" ? String(fd.get("senderAddress")).trim() : "") || null;
  const phone = str(fd, "senderPhone");
  if ([name, address].some((v) => v && /[^\x00-\x7F]/.test(v))) return { error: "差出人の名前と住所はローマ字（英語）で入れてください" };
  db.update(schema.settings)
    .set({ senderName: name?.slice(0, 100) ?? null, senderAddress: address?.slice(0, 400) ?? null, senderPhone: phone?.slice(0, 30) ?? null })
    .where(eq(schema.settings.id, 1))
    .run();
  refresh();
  return {};
}
