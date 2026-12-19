import "server-only";
import { VERIFY_MODEL, verifyMatch, type AiVerdict } from "./ai-verify";
import { ruleMismatch } from "./mismatch";
import { getCredentials } from "./credentials";
import { getStoreShippingMap, lookupStoreShipping } from "./store-shipping";
import { getSettingsBundle } from "./data";
import { getEbayToken, quantile, searchEbay, type EbayListing } from "./integrations/ebay";
import { getAmazonToken, searchAmazon } from "./integrations/amazon";
import { hasExcludedWord, looksLikeSingleCard, matchesAllWords, searchRakuten, searchYahoo, type JapanOffer } from "./integrations/japan";
import {
  extractModelNumbers,
  findJanInText,
  marketFrom,
  titleHasModel,
  type MatchConfidence,
  type MatchMethod,
} from "./matching";
import { calculateProfit, isTarget, type ProfitResult } from "./profit";
import type { EbayListing as Listing } from "./integrations/ebay";

export type ResearchInput = {
  /** 国内の仕入れ先を探すキーワード（日本語） */
  jpKeyword: string;
  /** eBay を探すキーワード（英語。空なら jpKeyword を使う） */
  enKeyword: string;
  condition: "new" | "used" | "any";
  useRakuten: boolean;
  useYahoo: boolean;
  /** Amazon（Creators API。売上条件を満たしたアソシエイトのみ） */
  useAmazon?: boolean;
  weightG: number;
  /** eBay 相場の手入力（USD・送料込み）。入っていれば API の値より優先する */
  manualEbayUsd?: number;
  /** 仕入れ値の下限（円）。未指定なら eBay 相場の25%を自動で使う */
  minPriceJpy?: number;
  /** キーワードの語をすべて含む商品だけにする */
  requireAllWords?: boolean;
  /** 送料無料（送料込み）の商品だけにする */
  freeShippingOnly?: boolean;
  /** 国内の商品1つずつ、eBay で同じ商品（JAN・型番）を探して価格を比べる */
  matchEach?: boolean;
  /** AI（Claude）で本当に同じ商品か二重チェックする */
  aiVerify?: boolean;
  /** 除外ワード（スペース区切り）。未指定なら設定の値 */
  excludeWords?: string;
  /** 「030/049」のようなカード番号付き（シングルカード）を除く */
  excludeSingleCards?: boolean;
  /** 訳あり・箱傷み・アウトレット品を除く */
  excludeDamaged?: boolean;
};

/** 1回のリサーチで1商品ずつ照合する上限（eBay API の回数を使いすぎないため） */
export const MATCH_LIMIT = 20;

export type EbayMatch = {
  method: MatchMethod;
  confidence: MatchConfidence;
  /** eBay で検索した語（JAN・型番・キーワード） */
  query: string | null;
  /** 利益計算に使う eBay 価格（送料込み USD） */
  basisUsd: number | null;
  /** 照合に使った出品数 */
  count: number;
  /** いちばん近い出品（確認用リンク） */
  sample: Listing | null;
  /** 照合に使った出品（AI の二重チェック用。最大5件） */
  listings: Listing[];
};

/** eBay の相場が分からず自動の下限を計算できないときの最低ライン（1円の関連グッズよけ） */
export const FALLBACK_MIN_PRICE_JPY = 1000;

export type EbayMarket = {
  query: string;
  /** 利益計算に使う販売価格（送料込み USD） */
  basisUsd: number | null;
  basisLabel: string;
  p25: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
  /** 検索に一致した出品数（全世界） */
  total: number;
  /** 日本から出品している競合の数 */
  jpCompetitors: number | null;
  samples: EbayListing[];
};

/** 国内送料の出どころ：API（送料無料・込み）／ストアごとに覚えた値／概算 */
export type ShippingSource = "api" | "store" | "estimate";

/** 新品として eBay に出せない可能性がある「訳あり・箱傷み」などの言葉 */
const DAMAGED =
  /外箱(?:傷|キズ|潰|つぶれ|ダメージ|難|凹|へこみ|破れ|汚れ)|箱(?:傷み|潰れ|つぶれ|ダメージ|破れ|へこみ|凹み)|訳あり|わけあり|ワケあり|訳アリ|アウトレット|難あり|難有|展示品|開封済|開封品|ジャンク|B級品|傷あり|キズあり|汚れあり|現状品/;
export function looksDamaged(title: string): boolean {
  return DAMAGED.test(title.normalize("NFKC"));
}

export type ResearchRow = JapanOffer & {
  /** 計算に使った国内送料（送料別で金額が分からないときは概算） */
  shippingUsedJpy: number;
  /** 国内送料が概算かどうか */
  shippingEstimated: boolean;
  shippingSource: ShippingSource;
  /** 訳あり・箱傷み・アウトレットなど（新品で出せない可能性） */
  damaged: boolean;
  /** 本当の仕入れ値（商品代金＋国内送料） */
  totalCostJpy: number;
  /** eBay の同じ商品との照合結果 */
  match: EbayMatch;
  /** AI 調査員の判定（チェックしていなければ null） */
  ai: AiVerdict | null;
  /** ルール（無料）で見つけた「別の商品かも」の理由（付属品・安すぎる）。なければ null */
  mismatch: string | null;
  result: ProfitResult;
  isTarget: boolean;
};

export type ResearchResponse = {
  ebay: EbayMarket | null;
  offers: ResearchRow[];
  errors: string[];
  weightG: number;
  /** 実際に使った仕入れ値の下限（円） */
  minPriceJpy: number;
  /** 条件に合わず除外した件数 */
  excluded: number;
  /** 送料が分からない商品に使った概算送料（円） */
  estimatedShippingJpy: number;
  /** 1商品ずつ照合したか・何件照合したか */
  matchedEach: boolean;
  matchedCount: number;
  /** AI で二重チェックした件数 */
  aiChecked: number;
};

export async function runResearch(input: ResearchInput): Promise<ResearchResponse> {
  const c = getCredentials();
  const bundle = getSettingsBundle();
  const { settings } = bundle;
  const errors: string[] = [];
  const jp = input.jpKeyword.trim();
  const en = input.enKeyword.trim() || jp;
  const weightG = input.weightG > 0 ? input.weightG : settings.defaultWeightG;

  // ---- eBay 相場 ----
  let ebay: EbayMarket | null = null;
  const manual = input.manualEbayUsd && input.manualEbayUsd > 0 ? input.manualEbayUsd : null;
  if (!c.ebayAppId || !c.ebayCertId) {
    if (!manual)
      errors.push(
        "eBay の API キーが未設定のため、eBay 相場の自動取得をスキップしました。「eBay 相場（手入力）」に価格を入れると利益を計算できます",
      );
  } else if (en) {
    try {
      const token = await getEbayToken(c.ebayAppId, c.ebayCertId);
      const all = await searchEbay({ token, query: en, condition: input.condition });
      const jpOnly = await searchEbay({ token, query: en, condition: input.condition, jpOnly: true, limit: 1 }).catch(
        () => null,
      );
      const totals = all.listings.map((l) => l.priceUsd + (l.shippingUsd ?? 0));
      const p25 = quantile(totals, 0.25);
      const median = quantile(totals, 0.5);
      const basis = settings.ebayPriceBasis === "median" ? median : p25;
      ebay = {
        query: en,
        basisUsd: basis === null ? null : Math.round(basis * 100) / 100,
        basisLabel: settings.ebayPriceBasis === "median" ? "中央値" : "安い方から25%",
        p25,
        median,
        min: totals.length ? Math.min(...totals) : null,
        max: totals.length ? Math.max(...totals) : null,
        total: all.total,
        jpCompetitors: jpOnly?.total ?? null,
        samples: all.listings.slice(0, 12),
      };
      if (!all.listings.length) errors.push(`eBay で「${en}」に一致する出品が見つかりませんでした。英語のキーワードを試してください`);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : "eBay の検索に失敗しました");
    }
  }

  if (manual) {
    ebay = {
      ...(ebay ?? {
        query: en,
        p25: null,
        median: null,
        min: null,
        max: null,
        total: 0,
        jpCompetitors: null,
        samples: [],
      }),
      basisUsd: manual,
      basisLabel: "手入力",
    };
  }

  // ---- 国内の仕入れ先 ----
  // 1円の付属品・関連グッズが並ばないよう、仕入れ値の下限を決める（手入力 > eBay 相場の25%）
  const autoMin = ebay?.basisUsd
    ? Math.max(FALLBACK_MIN_PRICE_JPY, Math.floor((ebay.basisUsd * settings.fxRate * 0.25) / 100) * 100)
    : FALLBACK_MIN_PRICE_JPY;
  const freeOnly = input.freeShippingOnly === true;
  const minPriceJpy = input.minPriceJpy && input.minPriceJpy > 0 ? input.minPriceJpy : autoMin;
  const offers: JapanOffer[] = [];
  if (input.useRakuten && jp) {
    if (!c.rakutenAppId || !c.rakutenAccessKey || !c.rakutenReferer) {
      errors.push("楽天の API キーが未設定です（アプリID・アクセスキー・登録したサイトURL の3つが必要です）");
    } else {
      try {
        offers.push(
          ...(await searchRakuten({
            appId: c.rakutenAppId,
            accessKey: c.rakutenAccessKey,
            referer: c.rakutenReferer,
            keyword: jp,
            minPriceJpy,
            freeShippingOnly: freeOnly,
          })),
        );
      } catch (e) {
        errors.push(e instanceof Error ? e.message : "楽天の検索に失敗しました");
      }
    }
  }
  if (input.useYahoo && jp) {
    if (!c.yahooClientId) {
      errors.push("Yahoo! の Client ID が未設定です");
    } else {
      try {
        offers.push(
          ...(await searchYahoo({
            clientId: c.yahooClientId,
            keyword: jp,
            condition: input.condition,
            minPriceJpy,
            freeShippingOnly: freeOnly,
          })),
        );
      } catch (e) {
        errors.push(e instanceof Error ? e.message : "Yahoo! の検索に失敗しました");
      }
    }
  }

  if (input.useAmazon && jp) {
    if (!c.amazonCredentialId || !c.amazonCredentialSecret || !c.amazonPartnerTag) {
      errors.push("Amazon の API キーが未設定です（Credential ID・Secret・トラッキングID の3つが必要です）");
    } else {
      try {
        const token = await getAmazonToken(c.amazonCredentialId, c.amazonCredentialSecret);
        offers.push(
          ...(await searchAmazon({
            token,
            partnerTag: c.amazonPartnerTag,
            keyword: jp,
            condition: input.condition,
            minPriceJpy,
          })),
        );
      } catch (e) {
        errors.push(e instanceof Error ? e.message : "Amazon の検索に失敗しました");
      }
    }
  }

  // ---- 利益計算 ----
  const fee =
    bundle.feeProfiles.find((f) => f.id === settings.defaultFeeProfileId) ?? bundle.feeProfiles[0];
  const svc =
    bundle.shippingServices.find((s) => s.id === settings.defaultShippingServiceId) ?? bundle.shippingServices[0];
  // 送料別で金額が分からない商品は、0円ではなく設定の概算送料を足して計算する
  const estShip = settings.defaultDomesticShippingJpy;
  const excludeWords = input.excludeWords ?? settings.excludeWords;
  const storeShip = getStoreShippingMap();
  const shippingFor = (o: JapanOffer): { jpy: number; source: ShippingSource } => {
    if (o.shippingJpy !== null) return { jpy: o.shippingJpy, source: "api" };
    const s = lookupStoreShipping(storeShip, o.platform, o.shop);
    return s !== null ? { jpy: s, source: "store" } : { jpy: estShip, source: "estimate" };
  };
  const shipOf = (o: JapanOffer) => shippingFor(o).jpy;
  const kept = offers.filter(
    (o) =>
      o.priceJpy > 0 &&
      o.priceJpy + shipOf(o) >= minPriceJpy &&
      (!freeOnly || o.shippingJpy === 0) &&
      !hasExcludedWord(o.title, excludeWords) &&
      !(input.excludeSingleCards && looksLikeSingleCard(o.title)) &&
      !(input.excludeDamaged && looksDamaged(o.title)) &&
      (input.condition === "any" || o.condition === input.condition) &&
      (input.requireAllWords === false || matchesAllWords(o.title, jp)),
  );
  // ---- eBay の同じ商品を1つずつ探す（JAN → 型番 → キーワード相場） ----
  const keywordMatch = (): EbayMatch =>
    manual
      ? { method: "manual", confidence: "mid", query: null, basisUsd: manual, count: 0, sample: null, listings: [] }
      : ebay?.basisUsd != null
        ? {
            method: "keyword",
            confidence: "low",
            query: ebay.query,
            basisUsd: ebay.basisUsd,
            count: ebay.samples.length,
            sample: ebay.samples[0] ?? null,
            listings: ebay.samples.slice(0, 5),
          }
        : { method: "none", confidence: "none", query: null, basisUsd: null, count: 0, sample: null, listings: [] };

  const matches = new Map<JapanOffer, EbayMatch>();
  const canMatch = !manual && input.matchEach !== false && !!c.ebayAppId && !!c.ebayCertId;
  let matchedCount = 0;
  if (canMatch) {
    const token = await getEbayToken(c.ebayAppId!, c.ebayCertId!).catch(() => null);
    if (token) {
      const cache = new Map<string, Promise<Listing[]>>();
      const search = (q: string) => {
        if (!cache.has(q))
          cache.set(
            q,
            searchEbay({ token, query: q, condition: input.condition, limit: 50 })
              .then((r) => r.listings)
              .catch(() => []),
          );
        return cache.get(q)!;
      };
      const targets = kept.slice(0, MATCH_LIMIT);
      const findOne = async (o: JapanOffer): Promise<EbayMatch | null> => {
        const jan = o.jan ?? findJanInText(o.title);
        if (jan) {
          const ls = await search(jan);
          if (ls.length) {
            const m = marketFrom(ls, settings.ebayPriceBasis);
            return {
              method: "jan",
              confidence: "high",
              query: jan,
              basisUsd: m.basisUsd,
              count: m.count,
              sample: ls[0],
              listings: ls.slice(0, 5),
            };
          }
        }
        for (const model of extractModelNumbers(o.title).slice(0, 2)) {
          const ls = (await search(model)).filter((l) => titleHasModel(l.title, model));
          if (ls.length) {
            const m = marketFrom(ls, settings.ebayPriceBasis);
            return {
              method: "model",
              confidence: ls.length >= 3 ? "mid" : "low",
              query: model,
              basisUsd: m.basisUsd,
              count: m.count,
              sample: ls[0],
              listings: ls.slice(0, 5),
            };
          }
        }
        return null;
      };
      // 同時に4件ずつ（eBay の回数制限にかからない程度）
      for (let i = 0; i < targets.length; i += 4) {
        const batch = targets.slice(i, i + 4);
        const found = await Promise.all(batch.map(findOne));
        batch.forEach((o, j) => {
          if (found[j]) matches.set(o, found[j]!);
        });
      }
      matchedCount = targets.length;
    }
  }

  const ctx: RowContext = { fee, tiers: svc?.tiers ?? [], settings, weightG };
  const buildRow = (o: JapanOffer, match: EbayMatch, ai: AiVerdict | null = null): ResearchRow =>
    makeRow(o, match, ai, shippingFor(o), ctx);
  // AI で「別商品」と判定されたものは下へ。それ以外は利益順、利益が出せないときは仕入れ値の高い順
  const sortRows = (rows: ResearchRow[]) =>
    rows.sort(
      (a, b) =>
        Number(a.ai?.verdict === "different" || !!a.mismatch) - Number(b.ai?.verdict === "different" || !!b.mismatch) ||
        (b.result.profitJpy ?? -Infinity) - (a.result.profitJpy ?? -Infinity) ||
        b.totalCostJpy - a.totalCostJpy,
    );

  let rows = sortRows(kept.map((o) => buildRow(o, matches.get(o) ?? keywordMatch())));

  // ---- AI 調査員のチェック（Anthropic の API キーがあるときだけ） ----
  let aiChecked = 0;
  const aiReady = !!c.anthropicApiKey;
  if (input.aiVerify && !aiReady)
    errors.push("AI のチェックには Anthropic の API キーが必要です（設定画面の「AI 調査員」）");
  if (input.aiVerify && aiReady) {
    // 料金を抑えるため：JAN で一致したものは AI を使わない。判定は安い Haiku で1件1回
    const sameMatch = (r: ResearchRow, idx: number[]): EbayMatch => {
      const same = idx.map((k) => r.match.listings[k]).filter(Boolean);
      const m = marketFrom(same, settings.ebayPriceBasis);
      return { ...r.match, basisUsd: m.basisUsd ?? r.match.basisUsd, count: same.length, sample: same[0] ?? r.match.sample, listings: same };
    };
    // さらに、無料のルールで別の商品と分かったものと、利益の目標に届かないもの（仕入れない商品）にも使わない
    const targets = rows
      .filter(
        (r) =>
          r.match.listings.length > 0 &&
          r.match.method !== "manual" &&
          r.match.method !== "jan" &&
          !r.mismatch &&
          r.isTarget,
      )
      .slice(0, MATCH_LIMIT);
    const verdicts = new Map<ResearchRow, AiVerdict>();
    for (let i = 0; i < targets.length; i += 4) {
      const batch = targets.slice(i, i + 4);
      const vs = await Promise.all(
        batch.map((r) =>
          verifyMatch({
            apiKey: c.anthropicApiKey!,
            model: VERIFY_MODEL,
            jp: { title: r.title, priceJpy: r.priceJpy, condition: r.condition, shop: r.shop, jan: r.jan },
            listings: r.match.listings,
            fxRate: settings.fxRate,
          }),
        ),
      );
      batch.forEach((r, j) => verdicts.set(r, vs[j]));
    }
    aiChecked = targets.length;
    const authError = [...verdicts.values()].find((v) => v.verdict === "error");
    if (authError) errors.push(authError.reason);
    rows = sortRows(
      rows.map((r) => {
        const v = verdicts.get(r);
        if (!v) return r;
        // 同じ商品と判定された出品だけで eBay 価格を計算し直す
        if (v.verdict === "same") return buildRow(r, sameMatch(r, v.sameIndices), v);
        return buildRow(r, r.match, v);
      }),
    );
  }

  return {
    ebay,
    offers: rows,
    errors,
    weightG,
    minPriceJpy,
    excluded: offers.length - kept.length,
    estimatedShippingJpy: estShip,
    matchedEach: canMatch,
    matchedCount,
    aiChecked,
  };
}

type RowContext = {
  fee: Parameters<typeof calculateProfit>[1];
  tiers: Parameters<typeof calculateProfit>[3];
  settings: ReturnType<typeof getSettingsBundle>["settings"];
  weightG: number;
};

function makeRow(
  o: JapanOffer,
  match: EbayMatch,
  ai: AiVerdict | null,
  shipping: { jpy: number; source: ShippingSource },
  ctx: RowContext,
): ResearchRow {
  const { settings } = ctx;
  const result = calculateProfit(
    {
      priceUsd: match.basisUsd ?? 0,
      shippingChargedUsd: 0,
      sourcePriceJpy: o.priceJpy,
      domesticShippingJpy: shipping.jpy,
      weightG: ctx.weightG,
      lengthCm: 0,
      widthCm: 0,
      heightCm: 0,
      taxCreditRatio: 1,
    },
    ctx.fee,
    settings,
    ctx.tiers,
  );
  const damaged = looksDamaged(o.title);
  // 無料のルールで別の商品を見つける（AI が「同じ」と言ったものは AI を優先）
  const mismatch =
    ai?.verdict === "same" || match.basisUsd == null
      ? null
      : ruleMismatch({
          jpTitle: o.title,
          costJpy: o.priceJpy + shipping.jpy,
          ebayTitles: match.listings.length ? match.listings.map((l) => l.title) : match.sample ? [match.sample.title] : [],
          ebayUsd: match.basisUsd,
          fxRate: settings.fxRate,
        });
  const rejected = ai?.verdict === "different" || !!mismatch;
  return {
    ...o,
    shippingUsedJpy: shipping.jpy,
    shippingEstimated: shipping.source === "estimate",
    shippingSource: shipping.source,
    damaged,
    totalCostJpy: o.priceJpy + shipping.jpy,
    match,
    ai,
    mismatch,
    result: match.basisUsd == null ? { ...result, profitJpy: null, marginPct: null, roiPct: null } : result,
    isTarget:
      !rejected &&
      !damaged &&
      match.basisUsd != null &&
      o.inStock &&
      isTarget(result.profitJpy, result.marginPct, settings.targetMinProfit, settings.targetMinMargin),
  };
}

/**
 * リサーチ画面で国内送料を直したときに、その行（と同じストアの行）を計算し直す。
 * 送料は API では取れないため、ユーザーが商品ページで見た金額を入れてもらう。
 */
export function recalcRowsWithShipping(rows: ResearchRow[], shippingJpy: number, weightG: number): ResearchRow[] {
  const bundle = getSettingsBundle();
  const { settings } = bundle;
  const fee = bundle.feeProfiles.find((f) => f.id === settings.defaultFeeProfileId) ?? bundle.feeProfiles[0];
  const svc =
    bundle.shippingServices.find((s) => s.id === settings.defaultShippingServiceId) ?? bundle.shippingServices[0];
  const ctx: RowContext = { fee, tiers: svc?.tiers ?? [], settings, weightG: weightG > 0 ? weightG : settings.defaultWeightG };
  return rows.map((r) => {
    if (r.shippingSource === "api") return r; // 送料無料・送料込みはそのまま
    return makeRow(r, r.match, r.ai, { jpy: shippingJpy, source: "store" }, ctx);
  });
}
