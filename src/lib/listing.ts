import "server-only";
/**
 * 出品担当：「利益OK」の商品を
 *   1. AI で英語の出品文を作る（サブエージェント役）
 *   2. eBay に下書き保存する（決まった処理。公開はしない）
 *   3. 人が「出品OK」を押したときだけ eBay に公開し、状態を「出品中」にする
 */
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { getCredentials } from "./credentials";
import { getProductRows, getSettingsBundle } from "./data";
import { aspectsToRecord, draftProblems, parseAspects, parseImageUrls, parseNames, type Aspect } from "./listing-rules";
import { runProfitStep, setStatus } from "./pipeline";

const now = () => new Date().toISOString();

export type DraftRow = typeof schema.listingDrafts.$inferSelect;

export function getDraft(productId: number): DraftRow | undefined {
  return db.select().from(schema.listingDrafts).where(eq(schema.listingDrafts.productId, productId)).get();
}

export function getAllDrafts(): DraftRow[] {
  return db.select().from(schema.listingDrafts).all();
}

function ensureDraft(productId: number): DraftRow {
  const d = getDraft(productId);
  if (d) return d;
  const at = now();
  db.insert(schema.listingDrafts).values({ productId, sku: `JP-${productId}`, createdAt: at, updatedAt: at }).run();
  return getDraft(productId)!;
}

function updateDraft(productId: number, v: Partial<typeof schema.listingDrafts.$inferInsert>) {
  db.update(schema.listingDrafts)
    .set({ ...v, updatedAt: now() })
    .where(eq(schema.listingDrafts.productId, productId))
    .run();
}

function productRow(productId: number) {
  const bundle = getSettingsBundle();
  return { bundle, row: getProductRows(bundle).find((r) => r.id === productId) };
}

/** いちばん多いカテゴリ */
function mostCommon(ids: (string | null | undefined)[]): string | null {
  const m = new Map<string, number>();
  for (const id of ids) if (id) m.set(id, (m.get(id) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** 1. AI で英語の出品文を作る */
export async function generateDraft(productId: number): Promise<{ error?: string }> {
  const c = getCredentials();
  if (!c.anthropicApiKey) return { error: "英語の出品文を AI で作るには、Anthropic の API キーが必要です（設定 → API キー）" };
  if (!c.ebayAppId || !c.ebayCertId) return { error: "eBay の App ID と Cert ID を設定してください" };
  const p = db.select().from(schema.products).where(eq(schema.products.id, productId)).get();
  if (!p) return { error: "商品が見つかりません" };
  ensureDraft(productId);
  const { getEbayToken, searchEbay } = await import("./integrations/ebay");
  const { getCategoryAspects, suggestCategories } = await import("./integrations/ebay-sell");
  const { generateListingText } = await import("./listing-ai");
  const { AI_MODELS, DEFAULT_AI_MODEL } = await import("./ai-models");
  const settings = getSettingsBundle().settings;
  const model = AI_MODELS.find((m) => m.id === settings.aiVerifyModel)?.id ?? DEFAULT_AI_MODEL;
  try {
    const appToken = await getEbayToken(c.ebayAppId, c.ebayCertId);
    // 同じ商品の出品（タイトルの言い回しとカテゴリの参考にする）
    const competitors = p.ebayQuery
      ? (await searchEbay({ token: appToken, query: p.ebayQuery, condition: p.condition, limit: 10 }).catch(() => null))?.listings ?? []
      : [];
    let categoryId = mostCommon(competitors.map((l) => l.categoryId));
    let categoryName: string | null = null;
    if (competitors[0]) {
      const sug = await suggestCategories(appToken, competitors[0].title).catch(() => []);
      const hit = sug.find((s) => s.id === categoryId) ?? (categoryId ? null : sug[0]);
      if (hit) {
        categoryId = hit.id;
        categoryName = hit.path;
      }
    }
    const aspects = categoryId ? await getCategoryAspects(appToken, categoryId).catch(() => []) : [];
    const text = await generateListingText({
      apiKey: c.anthropicApiKey,
      model,
      jp: { title: p.title, condition: p.condition, jan: p.jan, memo: p.memo },
      competitorTitles: competitors.map((l) => l.title),
      categoryName,
      aspects,
    });
    // 同じ出品が見つからずカテゴリが決まらなかったときは、英語タイトルから候補を出す
    let required = aspects.filter((a) => a.required).map((a) => a.name);
    if (!categoryId) {
      const sug = await suggestCategories(appToken, text.title).catch(() => []);
      if (sug[0]) {
        categoryId = sug[0].id;
        categoryName = sug[0].path;
        required = (await getCategoryAspects(appToken, categoryId).catch(() => [])).filter((a) => a.required).map((a) => a.name);
      }
    }
    // 必須の項目は空欄でも並べておき、人が埋められるようにする
    const list: Aspect[] = [...text.aspects];
    for (const n of required) if (!list.some((a) => a.name === n)) list.push({ name: n, value: "" });
    if (p.jan && !list.some((a) => a.name === "EAN")) list.push({ name: "EAN", value: p.jan });
    updateDraft(productId, {
      titleEn: text.title,
      descriptionEn: text.description,
      aspectsJson: JSON.stringify(list),
      requiredAspectsJson: JSON.stringify(required),
      categoryId,
      categoryName,
      conditionNote: text.conditionNote || null,
      aiModel: model,
      lastError: null,
    });
    return {};
  } catch (e) {
    const msg = e instanceof Error ? e.message : "出品文の作成に失敗しました";
    updateDraft(productId, { lastError: msg });
    return { error: msg };
  }
}

export type DraftForm = {
  titleEn: string;
  descriptionEn: string;
  aspects: Aspect[];
  categoryId: string | null;
  categoryName: string | null;
  conditionNote: string | null;
  imageUrls: string;
  quantity: number;
};

/** 画面で直した内容を保存（eBay にはまだ送らない） */
export function saveDraftForm(productId: number, f: DraftForm) {
  const d = ensureDraft(productId);
  updateDraft(productId, {
    titleEn: f.titleEn.trim().slice(0, 200),
    descriptionEn: f.descriptionEn.slice(0, 8000),
    aspectsJson: JSON.stringify(f.aspects.slice(0, 40)),
    categoryId: f.categoryId?.trim() || null,
    categoryName: f.categoryName,
    conditionNote: f.conditionNote,
    imageUrls: parseImageUrls(f.imageUrls).join("\n"),
    quantity: Math.max(1, Math.min(10, Math.round(f.quantity) || 1)),
    // 公開済みでなければ、直したら「作成中」に戻す（eBay に送り直しが必要）
    ...(d.state === "published" ? {} : { state: "editing" as const }),
  });
}

/** 出品に必要な eBay の設定（連携・ポリシー・発送元）がそろっているか */
export function sellSetupProblems(): string[] {
  const c = getCredentials();
  const s = db.select().from(schema.settings).where(eq(schema.settings.id, 1)).get()!;
  const p: string[] = [];
  if (!c.ebayAppId || !c.ebayCertId) p.push("eBay の App ID・Cert ID");
  if (!c.ebayRefreshToken) p.push("eBay アカウントの連携（ログイン）");
  if (!s.ebayFulfillmentPolicyId || !s.ebayPaymentPolicyId || !s.ebayReturnPolicyId) p.push("ビジネスポリシー（送料・支払い・返品）");
  if (!s.ebayLocationKey) p.push("発送元の住所");
  return p;
}

async function userToken() {
  const c = getCredentials();
  const { getUserToken } = await import("./integrations/ebay-sell");
  return getUserToken({ appId: c.ebayAppId!, certId: c.ebayCertId!, refreshToken: c.ebayRefreshToken! });
}

/** 2. eBay に下書き保存（公開はしない） */
export async function pushDraft(productId: number): Promise<{ error?: string }> {
  const setup = sellSetupProblems();
  if (setup.length) return { error: `設定 → 「eBay 出品の連携」で次を済ませてください：${setup.join("・")}` };
  const { row } = productRow(productId);
  const d = getDraft(productId);
  if (!row || !d) return { error: "先に出品文を作ってください" };
  if (row.status !== "profit_ok") return { error: "「利益OK」の商品だけ下書き保存できます" };
  const aspects = parseAspects(d.aspectsJson);
  const priceUsd = row.ebay.priceUsd + row.ebay.shippingUsd;
  const problems = draftProblems({
    titleEn: d.titleEn,
    descriptionEn: d.descriptionEn,
    categoryId: d.categoryId,
    imageUrls: d.imageUrls,
    aspects,
    requiredAspects: parseNames(d.requiredAspectsJson),
    priceUsd,
    quantity: d.quantity,
  });
  if (problems.length) return { error: problems.join("／") };
  const s = db.select().from(schema.settings).where(eq(schema.settings.id, 1)).get()!;
  const { descriptionToHtml, saveDraft } = await import("./integrations/ebay-sell");
  try {
    const token = await userToken();
    const r = await saveDraft(
      token,
      {
        sku: d.sku,
        title: d.titleEn,
        descriptionHtml: descriptionToHtml(d.descriptionEn),
        aspects: aspectsToRecord(aspects.filter((a) => a.name !== "EAN")),
        imageUrls: parseImageUrls(d.imageUrls),
        condition: row.condition === "new" ? "NEW" : "USED_EXCELLENT",
        conditionDescription: row.condition === "used" ? (d.conditionNote ?? undefined) : undefined,
        ean: aspects.find((a) => a.name === "EAN")?.value || null,
        quantity: d.quantity,
        priceUsd,
        categoryId: d.categoryId!,
        policies: {
          fulfillmentPolicyId: s.ebayFulfillmentPolicyId!,
          paymentPolicyId: s.ebayPaymentPolicyId!,
          returnPolicyId: s.ebayReturnPolicyId!,
        },
        merchantLocationKey: s.ebayLocationKey!,
      },
      d.offerId,
    );
    updateDraft(productId, { offerId: r.offerId, state: "drafted", draftedAt: now(), lastError: null });
    return {};
  } catch (e) {
    const msg = e instanceof Error ? e.message : "eBay への下書き保存に失敗しました";
    updateDraft(productId, { lastError: msg });
    return { error: msg };
  }
}

/** 3. 人が「出品OK」を押した：利益を計算し直してから eBay に公開し、状態を「出品中」にする */
export async function publishDraft(productId: number): Promise<{ error?: string; listingId?: string }> {
  const d = getDraft(productId);
  if (!d?.offerId || d.state !== "drafted") return { error: "先に「eBay に下書き保存」を押してください（直した後も保存し直しが必要です）" };
  runProfitStep({ productIds: [productId] }, { verified: 0, excluded: 0, needsReview: 0, aiChecked: 0, profitOk: 0, profitNg: 0, errors: [] });
  const { row } = productRow(productId);
  if (!row || row.status !== "profit_ok")
    return { error: "今の為替・価格で計算し直したら利益の基準を下回りました。価格を見直してください" };
  const { publishOffer } = await import("./integrations/ebay-sell");
  try {
    const token = await userToken();
    const { listingId } = await publishOffer(token, d.offerId);
    updateDraft(productId, { listingId, state: "published", publishedAt: now(), lastError: null });
    setStatus(productId, "listed", "user", `出品OK（eBay 出品番号 ${listingId}）`);
    return { listingId };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "eBay への公開に失敗しました";
    updateDraft(productId, { lastError: msg });
    return { error: msg };
  }
}
