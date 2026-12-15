import "server-only";
import { getCredentials } from "./credentials";
import { getSettingsBundle } from "./data";
import { getEbayToken, quantile, searchEbay, type EbayListing } from "./integrations/ebay";
import { getAmazonToken, searchAmazon } from "./integrations/amazon";
import { matchesAllWords, searchRakuten, searchYahoo, type JapanOffer } from "./integrations/japan";
import { calculateProfit, isTarget, type ProfitResult } from "./profit";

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

export type ResearchRow = JapanOffer & {
  /** 計算に使った国内送料（送料別で金額が分からないときは概算） */
  shippingUsedJpy: number;
  /** 国内送料が概算かどうか */
  shippingEstimated: boolean;
  /** 本当の仕入れ値（商品代金＋国内送料） */
  totalCostJpy: number;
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
  const shipOf = (o: JapanOffer) => o.shippingJpy ?? estShip;
  const kept = offers.filter(
    (o) =>
      o.priceJpy > 0 &&
      o.priceJpy + shipOf(o) >= minPriceJpy &&
      (!freeOnly || o.shippingJpy === 0) &&
      (input.condition === "any" || o.condition === input.condition) &&
      (input.requireAllWords === false || matchesAllWords(o.title, jp)),
  );
  const rows: ResearchRow[] = kept
    .map((o) => {
      const shippingUsedJpy = shipOf(o);
      const result = calculateProfit(
        {
          priceUsd: ebay?.basisUsd ?? 0,
          shippingChargedUsd: 0,
          sourcePriceJpy: o.priceJpy,
          domesticShippingJpy: shippingUsedJpy,
          weightG,
          lengthCm: 0,
          widthCm: 0,
          heightCm: 0,
          taxCreditRatio: 1,
        },
        fee,
        settings,
        svc?.tiers ?? [],
      );
      return {
        ...o,
        shippingUsedJpy,
        shippingEstimated: o.shippingJpy === null,
        totalCostJpy: o.priceJpy + shippingUsedJpy,
        result,
        isTarget:
          ebay?.basisUsd != null &&
          o.inStock &&
          isTarget(result.profitJpy, result.marginPct, settings.targetMinProfit, settings.targetMinMargin),
      };
    })
    // 利益が出せないとき（eBay 相場なし）は、仕入れ値（送料込み）の高い順＝本命の商品が上に来るようにする
    .sort(
      (a, b) =>
        (b.result.profitJpy ?? -Infinity) - (a.result.profitJpy ?? -Infinity) || b.totalCostJpy - a.totalCostJpy,
    );

  return {
    ebay,
    offers: rows,
    errors,
    weightG,
    minPriceJpy,
    excluded: offers.length - kept.length,
    estimatedShippingJpy: estShip,
  };
}
