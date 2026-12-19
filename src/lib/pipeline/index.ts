import "server-only";
/**
 * 商品を状態ごとに次へ進める「担当」たち。担当同士は会話せず、共通の DB（商品の状態）を通じて受け渡す。
 *   検証担当   ：候補 → 検証済（同じ商品）／除外（別商品）。決められないものは候補のまま
 *   利益計算担当：検証済 ⇄ 利益OK（その時点の為替・送料・手数料で計算し直す）
 * 出品・購入は自動で進めない（人が押す）。
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "../db";
import { getProductRows, getSettingsBundle } from "../data";
import { canTransition, type ProductStatus, type StatusActor } from "../status";
import { decideWithoutAi, judgeProfit, needsAi, statusAfterVerify, type Verdict, type VerifyInput, type VerifyMethod } from "./rules";

const now = () => new Date().toISOString();

/** 状態を変えて履歴に残す。担当に許されていない変更は行わない（false を返す） */
export function setStatus(productId: number, to: ProductStatus, actor: StatusActor, note?: string): boolean {
  const p = db.select({ status: schema.products.status }).from(schema.products).where(eq(schema.products.id, productId)).get();
  if (!p || !canTransition(p.status, to, actor)) return false;
  const at = now();
  db.transaction((tx) => {
    tx.update(schema.products).set({ status: to, updatedAt: at }).where(eq(schema.products.id, productId)).run();
    tx.insert(schema.statusHistory)
      .values({ productId, fromStatus: p.status, toStatus: to, actor, note: note?.slice(0, 300) ?? null, createdAt: at })
      .run();
  });
  return true;
}

export function recordVerification(productId: number, v: { verdict: Verdict; method: VerifyMethod; reason: string; model?: string | null }) {
  db.insert(schema.verifications)
    .values({ productId, verdict: v.verdict, method: v.method, reason: v.reason.slice(0, 300), model: v.model ?? null, createdAt: now() })
    .run();
}

function verifyHistory(productId: number) {
  return db
    .select({ verdict: schema.verifications.verdict, method: schema.verifications.method })
    .from(schema.verifications)
    .where(eq(schema.verifications.productId, productId))
    .orderBy(desc(schema.verifications.id))
    .all();
}

export type StepSummary = {
  verified: number;
  excluded: number;
  needsReview: number;
  aiChecked: number;
  profitOk: number;
  profitNg: number;
  errors: string[];
};
const emptySummary = (): StepSummary => ({ verified: 0, excluded: 0, needsReview: 0, aiChecked: 0, profitOk: 0, profitNg: 0, errors: [] });

/** 検証担当：「候補」の商品が eBay の出品と同じ商品かを確かめる */
export async function runVerifyStep(opts: { productIds?: number[]; useAi: boolean; aiLimit: number }, s: StepSummary) {
  const where = opts.productIds?.length
    ? and(eq(schema.products.status, "candidate"), inArray(schema.products.id, opts.productIds))
    : eq(schema.products.status, "candidate");
  const products = db.select().from(schema.products).where(where).all();
  let aiLeft = opts.aiLimit;
  let ai: Awaited<ReturnType<typeof aiContext>> | undefined;

  for (const p of products) {
    const input: VerifyInput = { matchMethod: p.matchMethod, jan: p.jan, ebayQuery: p.ebayQuery, history: verifyHistory(p.id) };
    const rule = decideWithoutAi(input);
    if (rule) {
      // ルールで決まった結果は、新しく判定したときだけ記録する
      if (rule.method === "jan") recordVerification(p.id, rule);
      applyVerdict(p.id, rule.verdict, rule.reason, s);
      continue;
    }
    if (!opts.useAi || aiLeft <= 0 || !needsAi(input)) {
      s.needsReview++;
      continue;
    }
    ai ??= await aiContext();
    if ("error" in ai) {
      s.errors.push(ai.error);
      s.needsReview++;
      opts.useAi = false;
      continue;
    }
    aiLeft--;
    s.aiChecked++;
    const { searchEbay } = await import("../integrations/ebay");
    const { verifyMatch, VERIFY_MODEL } = await import("../ai-verify");
    try {
      const listings = (await searchEbay({ token: ai.token, query: p.ebayQuery!, condition: p.condition, limit: 5 })).listings;
      const offer = db.select().from(schema.sourceOffers).where(eq(schema.sourceOffers.productId, p.id)).get();
      // 無料のルール（付属品・BOX とバラ・シュリンクなど）で別の商品と分かれば、AI は使わない
      const { accessoryMismatch, packMismatch, shrinkMismatch } = await import("../mismatch");
      const titles = listings.map((l) => l.title);
      const rule = accessoryMismatch(p.title, titles) ?? packMismatch(p.title, titles) ?? shrinkMismatch(p.title, titles);
      if (rule) {
        aiLeft++;
        s.aiChecked--;
        recordVerification(p.id, { verdict: "different", method: "rule", reason: rule });
        applyVerdict(p.id, "different", `ルール：${rule}`, s);
        continue;
      }
      const r = await verifyMatch({
        apiKey: ai.apiKey,
        model: VERIFY_MODEL,
        jp: { title: p.title, priceJpy: offer?.priceJpy ?? 0, condition: p.condition, shop: null, jan: p.jan },
        listings,
        fxRate: getSettingsBundle().settings.fxRate,
      });
      if (r.verdict === "error") {
        s.errors.push(r.reason);
        s.needsReview++;
        continue;
      }
      recordVerification(p.id, { verdict: r.verdict, method: "ai", reason: r.reason, model: VERIFY_MODEL });
      applyVerdict(p.id, r.verdict, `AI：${r.reason}`, s);
    } catch (e) {
      s.errors.push(e instanceof Error ? e.message : "eBay の検索に失敗しました");
      s.needsReview++;
    }
  }
}

function applyVerdict(productId: number, verdict: Verdict, reason: string, s: StepSummary) {
  const to = statusAfterVerify(verdict);
  if (to && setStatus(productId, to, "verify", reason)) {
    if (to === "verified") s.verified++;
    else s.excluded++;
  } else if (!to) s.needsReview++;
}

async function aiContext(): Promise<{ apiKey: string; token: string; model: import("../ai-verify").AiModelId } | { error: string }> {
  const { getCredentials } = await import("../credentials");
  const { AI_MODELS, DEFAULT_AI_MODEL } = await import("../ai-models");
  const { getEbayToken } = await import("../integrations/ebay");
  const c = getCredentials();
  if (!c.anthropicApiKey) return { error: "AI の検証には Anthropic の API キーが必要です（設定 → API キー）" };
  if (!c.ebayAppId || !c.ebayCertId) return { error: "AI の検証には eBay の API キーが必要です" };
  const s = getSettingsBundle().settings;
  const model = AI_MODELS.find((m) => m.id === s.aiVerifyModel)?.id ?? DEFAULT_AI_MODEL;
  try {
    return { apiKey: c.anthropicApiKey, token: await getEbayToken(c.ebayAppId, c.ebayCertId), model };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "eBay に接続できませんでした" };
  }
}

/** 利益計算担当：「検証済」「利益OK」の商品の純利益を、今の為替・送料・手数料で計算し直す */
export function runProfitStep(opts: { productIds?: number[] }, s: StepSummary) {
  const bundle = getSettingsBundle();
  const { settings } = bundle;
  const rows = getProductRows(bundle).filter(
    (r) => (r.status === "verified" || r.status === "profit_ok") && (!opts.productIds?.length || opts.productIds.includes(r.id)),
  );
  for (const r of rows) {
    const j = judgeProfit({
      profitJpy: r.result.profitJpy,
      marginPct: r.result.marginPct,
      inStock: r.source.inStock,
      shippingOutOfRange: r.result.shippingOutOfRange,
      priceUsd: r.ebay.priceUsd,
      sourcePriceJpy: r.source.priceJpy,
      minProfit: settings.targetMinProfit,
      minMargin: settings.targetMinMargin,
    });
    const last = db
      .select()
      .from(schema.profitChecks)
      .where(eq(schema.profitChecks.productId, r.id))
      .orderBy(desc(schema.profitChecks.id))
      .get();
    // 結果が前回と同じなら記録を増やさない（定期実行で DB が膨らまないように）
    const changed =
      !last || last.passed !== j.passed || last.profitJpy !== r.result.profitJpy || last.fxRate !== settings.fxRate;
    if (changed)
      db.insert(schema.profitChecks)
        .values({
          productId: r.id,
          fxRate: settings.fxRate,
          priceUsd: r.ebay.priceUsd + r.ebay.shippingUsd,
          sourcePriceJpy: r.source.priceJpy,
          profitJpy: r.result.profitJpy,
          marginPct: r.result.marginPct,
          passed: j.passed,
          reason: j.reason,
          createdAt: now(),
        })
        .run();
    if (j.passed) {
      s.profitOk++;
      if (r.status === "verified") setStatus(r.id, "profit_ok", "profit", j.reason);
    } else {
      s.profitNg++;
      if (r.status === "profit_ok") setStatus(r.id, "verified", "profit", j.reason);
    }
  }
}

const g = globalThis as unknown as { __pipelineRunning?: boolean };

/**
 * 検証 → 利益計算 を続けて実行する。productIds を渡すとその商品だけ（保存した直後など）。
 * 同時に2つ動かないようにしている。
 */
export async function runPipeline(opts: { productIds?: number[]; trigger: "manual" | "auto" | "save" }): Promise<StepSummary | null> {
  if (g.__pipelineRunning) return null;
  g.__pipelineRunning = true;
  const s = emptySummary();
  try {
    const settings = db.select().from(schema.settings).where(eq(schema.settings.id, 1)).get()!;
    await runVerifyStep(
      { productIds: opts.productIds, useAi: settings.pipelineAiVerify, aiLimit: Math.max(0, settings.pipelineAiLimit) },
      s,
    );
    runProfitStep({ productIds: opts.productIds }, s);
    s.errors = [...new Set(s.errors)].slice(0, 5);
    if (!opts.productIds?.length)
      db.update(schema.settings)
        .set({ pipelineLastRunAt: now(), pipelineLastSummary: JSON.stringify({ ...s, trigger: opts.trigger }) })
        .where(eq(schema.settings.id, 1))
        .run();
    return s;
  } finally {
    g.__pipelineRunning = false;
  }
}

/** 画面の「同じ商品です／別の商品です」ボタン（人の確認は最優先） */
export async function verifyManually(productId: number, verdict: "same" | "different") {
  recordVerification(productId, {
    verdict,
    method: "manual",
    reason: verdict === "same" ? "人が同じ商品と確認" : "人が別の商品と判断",
  });
  if (verdict === "different") {
    setStatus(productId, "excluded", "user", "人が別の商品と判断");
    return;
  }
  const p = db.select({ status: schema.products.status }).from(schema.products).where(eq(schema.products.id, productId)).get();
  // 候補・除外の商品だけ検証済へ進める（出品中などの商品の状態は変えない）
  if (p && (p.status === "candidate" || p.status === "excluded")) setStatus(productId, "verified", "user", "人が同じ商品と確認");
  runProfitStep({ productIds: [productId] }, emptySummary());
}

export type ProductPipelineInfo = {
  verifications: { verdict: Verdict; method: VerifyMethod; reason: string; createdAt: string }[];
  profitChecks: { passed: boolean; reason: string; profitJpy: number | null; marginPct: number | null; fxRate: number; createdAt: string }[];
  history: { fromStatus: string | null; toStatus: string; actor: string; note: string | null; createdAt: string }[];
};

/** 商品ごとの最新の検証・利益計算の結果（一覧表示用） */
export function getPipelineInfo(): Map<number, ProductPipelineInfo> {
  const map = new Map<number, ProductPipelineInfo>();
  const get = (id: number) => {
    let v = map.get(id);
    if (!v) map.set(id, (v = { verifications: [], profitChecks: [], history: [] }));
    return v;
  };
  for (const v of db.select().from(schema.verifications).orderBy(desc(schema.verifications.id)).all())
    if (get(v.productId).verifications.length < 5) get(v.productId).verifications.push(v);
  for (const c of db.select().from(schema.profitChecks).orderBy(desc(schema.profitChecks.id)).all())
    if (get(c.productId).profitChecks.length < 5) get(c.productId).profitChecks.push(c);
  for (const h of db.select().from(schema.statusHistory).orderBy(desc(schema.statusHistory.id)).all())
    if (get(h.productId).history.length < 10) get(h.productId).history.push(h);
  return map;
}
