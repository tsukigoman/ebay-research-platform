import "server-only";
import { getCredentials } from "./credentials";
import { getSettingsBundle } from "./data";
import { getEbayToken, quantile, searchEbay, type EbayListing } from "./integrations/ebay";
import { searchRakuten, searchYahoo, type JapanOffer } from "./integrations/japan";
import { calculateProfit, isTarget, type ProfitResult } from "./profit";

export type ResearchInput = {
  /** 国内の仕入れ先を探すキーワード（日本語） */
  jpKeyword: string;
  /** eBay を探すキーワード（英語。空なら jpKeyword を使う） */
  enKeyword: string;
  condition: "new" | "used" | "any";
  useRakuten: boolean;
  useYahoo: boolean;
  weightG: number;
  /** eBay 相場の手入力（USD・送料込み）。入っていれば API の値より優先する */
  manualEbayUsd?: number;
};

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

export type ResearchRow = JapanOffer & { result: ProfitResult; isTarget: boolean };

export type ResearchResponse = {
  ebay: EbayMarket | null;
  offers: ResearchRow[];
  errors: string[];
  weightG: number;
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
        offers.push(...(await searchYahoo({ clientId: c.yahooClientId, keyword: jp, condition: input.condition })));
      } catch (e) {
        errors.push(e instanceof Error ? e.message : "Yahoo! の検索に失敗しました");
      }
    }
  }

  // ---- 利益計算 ----
  const fee =
    bundle.feeProfiles.find((f) => f.id === settings.defaultFeeProfileId) ?? bundle.feeProfiles[0];
  const svc =
    bundle.shippingServices.find((s) => s.id === settings.defaultShippingServiceId) ?? bundle.shippingServices[0];
  const rows: ResearchRow[] = offers
    .filter((o) => o.priceJpy > 0 && (input.condition === "any" || o.condition === input.condition))
    .map((o) => {
      const result = calculateProfit(
        {
          priceUsd: ebay?.basisUsd ?? 0,
          shippingChargedUsd: 0,
          sourcePriceJpy: o.priceJpy,
          domesticShippingJpy: o.shippingJpy ?? 0,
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
        result,
        isTarget:
          ebay?.basisUsd != null &&
          o.inStock &&
          isTarget(result.profitJpy, result.marginPct, settings.targetMinProfit, settings.targetMinMargin),
      };
    })
    .sort((a, b) => (b.result.profitJpy ?? -Infinity) - (a.result.profitJpy ?? -Infinity));

  return { ebay, offers: rows, errors, weightG };
}
