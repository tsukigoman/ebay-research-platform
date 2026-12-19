"use client";

import { createContext, Fragment, useContext, useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Bot, Check, ExternalLink, Loader2, Search, Sparkles, TriangleAlert } from "lucide-react";
import { runKeywordResearch, saveResearchItem, updateShopShipping } from "@/app/actions";
import { ProfitBreakdown } from "@/components/profit-breakdown";
import { SalesHistoryButton } from "@/components/sales-history";
import { BuyScoreBadge } from "@/components/buy-score";
import { buyScore, monthlyPace, type BuyScore, type SoldData } from "@/lib/buy-score";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import type { ResearchResponse, ResearchRow } from "@/lib/research";
import { CONFIDENCE_LABEL, MATCH_LABEL } from "@/lib/matching";
import { pickSameProducts } from "@/lib/pickup";
import { compareQuantity, SUSPICIOUS_MARGIN_PCT } from "@/lib/quantity";
import { VERIFY_YEN_PER_CALL } from "@/lib/ai-models";
import type { AiVerdict } from "@/lib/ai-verify";
import type { AppSettings } from "@/lib/types";
import { cn, intFmt, pctFmt, usd, yen } from "@/lib/utils";
import { STATUS_LABEL, type ProductStatus } from "@/lib/status";

/** 保存した直後の状態（保存と同時に「検証 → 利益計算」を通す） */
type SavedInfo = { status: ProductStatus | null; note: string | null };

/** 仕入れ判断（100点満点）：行ごとの点数と、Product Research の数字の入れ物 */
type ScoreCtx = {
  scoreFor: (o: ResearchRow) => BuyScore;
  soldFor: (o: ResearchRow) => SoldData | null;
  setSold: (o: ResearchRow, d: SoldData | null) => void;
};
const ScoreContext = createContext<ScoreCtx | null>(null);
const useScore = () => useContext(ScoreContext)!;
const SOLD_KEY = "buy-score-sold";

/** 同じ eBay の検索語なら、前に入れた売れた実績を使い回す（このパソコンのブラウザに保存） */
function useSoldStore() {
  const [map, setMap] = useState<Record<string, SoldData>>({});
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(SOLD_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 保存済みの値は画面を開いた後にしか読めない
      if (raw) setMap(JSON.parse(raw));
    } catch {}
  }, []);
  const set = (key: string, d: SoldData | null) =>
    setMap((m) => {
      const next = { ...m };
      if (d) next[key] = d;
      else delete next[key];
      try {
        // API で取れた数字は毎回取り直せるので、手入力のものだけ残す
        const keep = Object.fromEntries(Object.entries(next).filter(([, v]) => v.source === "manual"));
        window.localStorage.setItem(SOLD_KEY, JSON.stringify(keep));
      } catch {}
      return next;
    });
  return [map, set] as const;
}

const soldKey = (o: ResearchRow) => (o.match.query ? o.match.query.trim().toLowerCase() : null);

export function AutoResearch({
  settings,
  configured,
}: {
  settings: AppSettings;
  configured: { ebay: boolean; rakuten: boolean; yahoo: boolean; amazon: boolean; anthropic: boolean };
}) {
  const [jp, setJp] = useState("");
  const [en, setEn] = useState("");
  const [condition, setCondition] = useState<"new" | "used" | "any">("new");
  const [useRakuten, setUseRakuten] = useState(configured.rakuten);
  const [useYahoo, setUseYahoo] = useState(configured.yahoo);
  const [useAmazon, setUseAmazon] = useState(configured.amazon);
  const [weight, setWeight] = useState(String(settings.defaultWeightG));
  const [manualUsd, setManualUsd] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [allWords, setAllWords] = useState(true);
  const [freeOnly, setFreeOnly] = useState(false);
  const [excludeWords, setExcludeWords] = useState(settings.excludeWords);
  const [noSingles, setNoSingles] = useState(true);
  const [noDamaged, setNoDamaged] = useState(false);
  const [matchEach, setMatchEach] = useState(true);
  // AI の二重チェックは料金がかかるので、毎回オフから始めて確認してからオンにする
  const [aiVerify, setAiVerify] = useState(false);
  const [aiConfirm, setAiConfirm] = useState(false);
  const [data, setData] = useState<ResearchResponse | null>(null);
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState<Map<string, SavedInfo>>(new Map());
  const [soldMap, setSoldMap] = useSoldStore();
  const [sortBy, setSortBy] = useState<"profit" | "score">("profit");
  const scoreCtx = useMemo<ScoreCtx>(() => {
    const soldFor = (o: ResearchRow) => {
      const k = soldKey(o);
      return k ? (soldMap[k] ?? null) : null;
    };
    return {
      soldFor,
      setSold: (o, d) => {
        const k = soldKey(o);
        if (k) setSoldMap(k, d);
      },
      scoreFor: (o) => {
        const r = o.result;
        const m = o.match;
        return buyScore({
          profitJpy: m.basisUsd == null ? null : r.profitJpy,
          marginPct: r.marginPct,
          basisUsd: m.basisUsd,
          revenueJpy: r.revenueJpy,
          breakEvenPriceUsd: r.breakEvenPriceUsd,
          itemCondition: condition === "used" ? "used" : o.condition,
          sold: soldFor(o),
          competitorCount: m.method === "keyword" && data?.ebay ? data.ebay.total : m.count || null,
          inStock: o.inStock,
          damaged: o.damaged,
          matchConfidence: m.confidence,
          aiVerdict: o.ai?.verdict ?? null,
          quantityMismatch: !!cautionsFor(o).qty || !!o.mismatch,
          mismatch: o.mismatch ?? null,
          targetMinProfit: settings.targetMinProfit,
          targetMinMargin: settings.targetMinMargin,
        });
      },
    };
  }, [soldMap, setSoldMap, condition, data, settings.targetMinProfit, settings.targetMinMargin]);
  const nothingConfigured = !configured.ebay && !configured.rakuten && !configured.yahoo && !configured.amazon;

  const run = () =>
    start(async () => {
      setSaved(new Map());
      setData(
        await runKeywordResearch({
          jpKeyword: jp,
          enKeyword: en,
          condition,
          useRakuten,
          useYahoo,
          useAmazon,
          weightG: Number(weight) || settings.defaultWeightG,
          manualEbayUsd: Number(manualUsd) || undefined,
          minPriceJpy: Number(minPrice) || undefined,
          requireAllWords: allWords,
          freeShippingOnly: freeOnly,
          excludeWords,
          excludeSingleCards: noSingles,
          excludeDamaged: noDamaged,
          matchEach,
          aiVerify: aiVerify && configured.anthropic,
        }),
      );
    });

  return (
    <ScoreContext.Provider value={scoreCtx}>
    <div className="flex flex-col gap-5 p-6">
      {nothingConfigured && (
        <div className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          <div>
            まだ API キーが登録されていません。{" "}
            <Link href="/settings#api" className="font-medium text-accent underline">
              設定画面の「API キー」
            </Link>{" "}
            から eBay・楽天・Yahoo! のキーを登録すると使えるようになります。
          </div>
        </div>
      )}

      <Card className="p-5">
        <form
          className="grid gap-4 md:grid-cols-[1.3fr_1.3fr_0.7fr_0.6fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
        >
          <Field label="日本で探すキーワード" hint="楽天・Yahoo! の検索に使います">
            <Input value={jp} onChange={(e) => setJp(e.target.value)} placeholder="例: ポケモンカード 151 BOX" />
          </Field>
          <Field label="eBay で探すキーワード（英語）" hint="空欄なら左と同じ。英語の方が eBay では多く見つかります">
            <Input value={en} onChange={(e) => setEn(e.target.value)} placeholder="例: pokemon card 151 booster box japanese" />
          </Field>
          <Field label="状態">
            <Select value={condition} onChange={(e) => setCondition(e.target.value as typeof condition)}>
              <option value="new">新品</option>
              <option value="used">中古</option>
              <option value="any">どちらも</option>
            </Select>
          </Field>
          <Field label="重量（g）" hint="送料計算用の目安">
            <Input type="number" value={weight} onChange={(e) => setWeight(e.target.value)} />
          </Field>
          <div className="flex items-start pt-[22px]">
            <Button type="submit" disabled={pending || (!jp.trim() && !en.trim())} className="w-full">
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
              {pending ? "調べています…" : "リサーチ開始"}
            </Button>
          </div>
          <Field
            label="eBay 相場（手入力・USD・送料込み）"
            hint={
              configured.ebay
                ? "任意。入れると自動取得した相場の代わりにこの価格で計算します"
                : "eBay の API が使えるまでは、eBay で調べた価格をここに入れて計算できます"
            }
            className="md:col-span-2"
          >
            <Input type="number" step="0.01" value={manualUsd} onChange={(e) => setManualUsd(e.target.value)} placeholder="例: 95" />
          </Field>
          <Field
            label="仕入れ値の下限（円）"
            hint="送料込みでこれより安い商品（1円の関連グッズなど）を除きます。空欄なら eBay 相場の25%（最低1,000円）を自動で使います"
            className="md:col-span-2"
          >
            <Input type="number" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} placeholder="自動" />
          </Field>
          <Field
            label="除外するワード（スペース区切り）"
            hint="商品名にこの言葉が入っている商品を除きます（オリパ・福袋・付属品など）。いつもの値は設定画面で変えられます"
            className="md:col-span-5"
          >
            <Input value={excludeWords} onChange={(e) => setExcludeWords(e.target.value)} placeholder="例: オリパ 福袋 スリーブ" />
          </Field>
          <div className="flex flex-wrap items-center gap-4 text-sm md:col-span-5">
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={allWords}
                onChange={(e) => setAllWords(e.target.checked)}
                className="size-4 accent-[var(--accent)]"
              />
              キーワードを全部含む商品だけ
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={freeOnly}
                onChange={(e) => setFreeOnly(e.target.checked)}
                className="size-4 accent-[var(--accent)]"
              />
              送料無料の商品だけ
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={noSingles}
                onChange={(e) => setNoSingles(e.target.checked)}
                className="size-4 accent-[var(--accent)]"
              />
              シングルカード（「030/049」のような番号付き）を除く
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={noDamaged}
                onChange={(e) => setNoDamaged(e.target.checked)}
                className="size-4 accent-[var(--accent)]"
              />
              訳あり・外箱傷み・アウトレット品を除く
            </label>
            <label className={cn("flex items-center gap-1.5", !configured.ebay && "text-muted-foreground")}>
              <input
                type="checkbox"
                checked={matchEach && configured.ebay}
                disabled={!configured.ebay}
                onChange={(e) => setMatchEach(e.target.checked)}
                className="size-4 accent-[var(--accent)]"
              />
              商品ごとに eBay で同じ商品を探す（JAN・型番）
              {!configured.ebay && <span className="text-[11px]">（eBay キー登録後）</span>}
            </label>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={aiVerify ? "default" : "outline"}
                disabled={!configured.anthropic}
                aria-pressed={aiVerify}
                onClick={() => (aiVerify ? setAiVerify(false) : setAiConfirm(true))}
              >
                <Bot className="size-4" />
                AI 二重チェック：{aiVerify ? "オン（有料）" : "オフ"}
              </Button>
              {!configured.anthropic && (
                <Link href="/settings#api-anthropic" className="text-[11px] text-accent underline">
                  使うには設定で Claude（Anthropic）の API キーを登録（取り方の手順もそこにあります）
                </Link>
              )}
            </div>
            {aiConfirm && (
              <div
                role="alertdialog"
                aria-label="AI 二重チェックの料金の確認"
                className="w-full rounded-lg border border-warning/50 bg-warning/10 p-4 text-sm"
              >
                <p className="font-semibold">AI 二重チェックをオンにすると料金がかかります</p>
                <p className="mt-1 text-xs leading-relaxed">
                  付属品や安すぎる候補は、オフのままでも無料のルールで見つけます。オンにすると、利益の目標を満たす商品だけを
                  AI（Claude Haiku・安いモデル）が1件1回確認します（最大20件。JAN で一致した商品には使いません）。AI が「同じ商品」と言った出品だけで価格を出します。
                  料金は1件あたり約{VERIFY_YEN_PER_CALL}円、1回のリサーチで最大 約{Math.ceil(VERIFY_YEN_PER_CALL * 20)}
                  円です（為替や商品名の長さで変わります）。Anthropic に登録したお支払い方法に請求されます。
                </p>
                <div className="mt-3 flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setAiVerify(true);
                      setAiConfirm(false);
                    }}
                  >
                    料金がかかることを理解してオンにする
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setAiConfirm(false)}>
                    やめる
                  </Button>
                </div>
              </div>
            )}
            <span className="text-xs text-muted-foreground">仕入れ先：</span>
            <SourceToggle label="楽天市場" checked={useRakuten} onChange={setUseRakuten} ready={configured.rakuten} />
            <SourceToggle label="Yahoo!ショッピング" checked={useYahoo} onChange={setUseYahoo} ready={configured.yahoo} />
            <SourceToggle label="Amazon" checked={useAmazon} onChange={setUseAmazon} ready={configured.amazon} />
            {jp.trim() && (
              <a
                href={`https://www.amazon.co.jp/s?k=${encodeURIComponent(jp.trim())}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 text-xs text-accent hover:underline"
              >
                Amazon で同じキーワードを見る <ExternalLink className="size-3" />
              </a>
            )}
            <span className="text-xs text-muted-foreground">
              eBay：{configured.ebay ? "接続設定済み" : "未設定"}・相場は出品中の価格の「
              {settings.ebayPriceBasis === "median" ? "中央値" : "安い方から25%"}」で計算
            </span>
            {!configured.rakuten && (
              <span className="w-full text-[11px] text-muted-foreground">
                楽天は 2026年11月9日から開発者の管理画面が停止中で、新しい API キーを発行できません（再開時期は未定）。再開したら設定画面から追加できます。
              </span>
            )}
            {!configured.amazon && (
              <span className="w-full text-[11px] text-muted-foreground">
                Amazon の公式 API は、アソシエイトで直近30日に売上10件以上になると使えます。それまでは「Amazon で同じキーワードを見る」で確認し、気になる商品は「保存した商品」から URL を貼って登録してください。
              </span>
            )}
          </div>
        </form>
      </Card>

      {data && data.errors.length > 0 && (
        <div className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-xs">
          <ul className="list-disc space-y-1 pl-4">
            {data.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      {data && (
        <SameProductPickup
          data={data}
          condition={condition}
          fxRate={settings.fxRate}
          saved={saved}
          onSaved={(url, info) => setSaved((s) => new Map(s).set(url, info))}
        />
      )}

      {data?.ebay && <EbayMarketCard m={data.ebay} />}

      {data && (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold">仕入れ候補と eBay の比較（{sortBy === "profit" ? "利益が大きい順" : "仕入れ判断の点数が高い順"}）</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                仕入れ値は「商品代金＋国内送料」です。送料の金額は Yahoo!・楽天の API では取れないため、送料別の商品は概算 {yen(data.estimatedShippingJpy)}{" "}
                で計算しています。商品ページで実際の送料を見て「送料を直す」を押すと、そのストアの送料として覚え、次回から自動で使います。
                <br />
                {data.matchedEach
                  ? `上位 ${data.matchedCount} 件は、商品ごとに eBay で同じ商品（JAN・型番）を探して価格を比べています。見つからない商品はキーワード全体の相場（信頼度「低」）です。`
                  : "eBay の価格はキーワード全体の相場です（信頼度「低」）。"}
                {data.aiChecked > 0 && ` AI 調査員が ${data.aiChecked} 件を二重チェックしました。`}
                型番・セット内容が同じか、必ず「eBay で確認」から確かめてから仕入れてください。
              </p>
            </div>
            <span className="flex flex-col items-end gap-1 text-right text-xs text-muted-foreground">
              <span className="text-[11px]">仕入れ判断の目安：<span className="font-medium text-positive">70点以上で出品OK</span>・80点以上は今すぐ出品</span>
              <span className="inline-flex overflow-hidden rounded-md border text-[11px]">
                {(["profit", "score"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSortBy(k)}
                    className={cn("px-2 py-1", sortBy === k ? "bg-accent text-accent-foreground" : "hover:bg-muted")}
                  >
                    {k === "profit" ? "純利益の大きい順" : "仕入れ判断の点数が高い順"}
                  </button>
                ))}
              </span>
              <span>
              {data.offers.length} 件
              {(data.excluded > 0 || data.minPriceJpy > 0) && (
                <span className="block text-[11px]">
                  {data.minPriceJpy > 0 ? `送料込み ${yen(data.minPriceJpy)} 未満・` : ""}除外ワード・キーワード不一致などで {data.excluded} 件を除外
                </span>
              )}
              </span>
            </span>
          </div>
          {data.offers.length === 0 ? (
            <p className="px-4 py-12 text-center text-sm text-muted-foreground">仕入れ候補が見つかりませんでした。</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/40 text-[11px] text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">国内の商品</th>
                    <th className="px-3 py-2 text-left font-medium">仕入れ判断</th>
                    <th className="px-3 py-2 text-right font-medium">仕入れ値（送料込み）</th>
                    <th className="px-3 py-2 text-left font-medium">eBay の同じ商品</th>
                    <th className="px-3 py-2 text-right font-medium">国際送料</th>
                    <th className="px-3 py-2 text-right font-medium">手数料・経費</th>
                    <th className="px-3 py-2 text-right font-medium">消費税還付</th>
                    <th className="px-3 py-2 text-right font-medium">純利益</th>
                    <th className="px-3 py-2 text-right font-medium">利益率</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(sortBy === "profit"
                    ? data.offers
                    : [...data.offers].sort(
                        (a, b) =>
                          (scoreCtx.scoreFor(b).score === null ? -1 : scoreCtx.scoreFor(b).points) -
                          (scoreCtx.scoreFor(a).score === null ? -1 : scoreCtx.scoreFor(a).points),
                      )
                  ).map((o) => (
                    <OfferRow
                      key={o.url}
                      o={o}
                      data={data}
                      condition={condition}
                      payoneerRate={settings.payoneerRate}
                      fxRate={settings.fxRate}
                      saved={saved.get(o.url) ?? null}
                      onSaved={(info) => setSaved((s) => new Map(s).set(o.url, info))}
                      onRowsUpdated={(updated) =>
                        setData((d) =>
                          d
                            ? { ...d, offers: d.offers.map((x) => updated.find((u) => u.url === x.url) ?? x) }
                            : d,
                        )
                      }
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
    </ScoreContext.Provider>
  );
}

/** eBay にも同じ商品（JAN・型番一致、AI 判定）があったものだけを上にまとめて表示する */
function SameProductPickup({
  data,
  condition,
  fxRate,
  saved,
  onSaved,
}: {
  data: ResearchResponse;
  condition: Cond;
  fxRate: number;
  saved: Map<string, SavedInfo>;
  onSaved: (url: string, info: SavedInfo) => void;
}) {
  const picks = pickSameProducts(data.offers);
  return (
    <Card className="overflow-hidden border-positive/40 bg-positive/[0.03]">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-positive/20 px-4 py-3">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <Sparkles className="size-4 text-positive" />
            eBay にも同じ商品があったもの
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            JAN コードか型番が eBay の出品と一致した商品だけを並べています
            {data.aiChecked > 0 ? "（AI が「別商品の可能性」とした物は除外、「同じ商品」とした物を先頭に）" : ""}
            。仕入れ前に「eBay の出品」で中身・数量が同じか確かめてください。
          </p>
        </div>
        <span className="text-xs font-medium text-positive">{picks.length} 件</span>
      </div>
      {picks.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">
          {data.matchedEach
            ? `今回は、eBay で同じ商品（JAN・型番が一致）は見つかりませんでした（上位 ${data.matchedCount} 件を確認）。下の一覧の価格はキーワード全体の相場です。`
            : "「商品ごとに eBay で同じ商品を探す」がオフのため、同じ商品の確認はしていません。"}
        </p>
      ) : (
        <div className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-3">
          {picks.map((o) => (
            <PickupCard
              key={o.url}
              o={o}
              data={data}
              condition={condition}
              fxRate={fxRate}
              saved={saved.get(o.url) ?? null}
              onSaved={(info) => onSaved(o.url, info)}
            />
          ))}
        </div>
      )}
    </Card>
  );
}

type Cond = "new" | "used" | "any";

function PickupCard({
  o,
  data,
  condition,
  fxRate,
  saved,
  onSaved,
}: {
  o: ResearchRow;
  data: ResearchResponse;
  condition: Cond;
  fxRate: number;
  saved: SavedInfo | null;
  onSaved: (info: SavedInfo) => void;
}) {
  const m = o.match;
  const r = o.result;
  const p = r.profitJpy;
  const score = useScore();
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-card p-3">
      <div className="flex items-center justify-between gap-2 border-b pb-2">
        <BuyScoreBadge s={score.scoreFor(o)} />
        {!score.soldFor(o) && m.query && <span className="text-[10px] text-muted-foreground">売れ行き未入力 →「過去の販売実績」から入れる</span>}
      </div>
      <div className="flex gap-3">
        {o.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={o.imageUrl} alt="" className="size-14 shrink-0 rounded-md border object-cover" referrerPolicy="no-referrer" />
        ) : (
          <div className="size-14 shrink-0 rounded-md border bg-muted" />
        )}
        <div className="min-w-0">
          <a href={o.url} target="_blank" rel="noreferrer" className="line-clamp-2 text-sm hover:text-accent hover:underline" title={o.title}>
            {o.title}
          </a>
          <div className="mt-1 flex flex-wrap gap-1">
            <Badge tone="accent">{o.platform === "rakuten" ? "楽天" : o.platform === "amazon" ? "Amazon" : "Yahoo!"}</Badge>
            <Badge tone={m.confidence === "high" ? "positive" : m.confidence === "mid" ? "accent" : "warning"}>
              {MATCH_LABEL[m.method]}・信頼度{CONFIDENCE_LABEL[m.confidence]}
            </Badge>
            {o.ai && <AiBadge v={o.ai} />}
            {o.damaged && <Badge tone="negative">訳あり・箱傷み？</Badge>}
            {!o.inStock && <Badge tone="negative">在庫切れ</Badge>}
          </div>
          <Cautions o={o} />
        </div>
      </div>
      <dl className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-md bg-muted/50 px-2 py-1.5">
          <dt className="text-[10px] text-muted-foreground">eBay 価格</dt>
          <dd className="font-mono text-sm font-medium tabular-nums">{usd(m.basisUsd)}</dd>
          <dd className="text-[10px] text-muted-foreground tabular-nums">≒ {yen(r.revenueJpy)}</dd>
        </div>
        <div className="rounded-md bg-muted/50 px-2 py-1.5">
          <dt className="text-[10px] text-muted-foreground">仕入れ（送料込）</dt>
          <dd className="font-mono text-sm font-medium tabular-nums">{yen(o.totalCostJpy)}</dd>
          <dd className={cn("text-[10px] tabular-nums", o.shippingSource === "estimate" ? "text-warning" : "text-muted-foreground")}>
            送料 {yen(o.shippingUsedJpy)}
            {o.shippingSource === "estimate" && "（概算）"}
          </dd>
        </div>
        <div className="rounded-md bg-muted/50 px-2 py-1.5">
          <dt className="text-[10px] text-muted-foreground">純利益</dt>
          <dd
            className={cn(
              "font-mono text-sm font-semibold tabular-nums",
              p === null ? "text-muted-foreground" : p >= 0 ? "text-positive" : "text-negative",
            )}
          >
            {yen(p)}
          </dd>
          <dd className="text-[10px] text-muted-foreground tabular-nums">利益率 {pctFmt(r.marginPct)}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] whitespace-nowrap">
        {m.sample?.url && (
          <a href={m.sample.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-accent hover:underline" title={m.sample.title}>
            <ExternalLink className="size-3" />
            eBay の出品
          </a>
        )}
        {m.query && (
          <a
            href={`https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(m.query)}&LH_Sold=1&LH_Complete=1`}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1 text-accent hover:underline"
          >
            <ExternalLink className="size-3" />
            売れた価格（Sold）
          </a>
        )}
        {m.query && (
          <SalesHistoryButton
            title={o.title}
            query={m.query}
            itemIds={m.listings.map((l) => l.itemId)}
            condition={condition}
            fxRate={fxRate}
            basisUsd={m.basisUsd}
            sold={score.soldFor(o)}
            onSold={(d) => score.setSold(o, d)}
            score={score.scoreFor(o)}
          />
        )}
        <span className="ml-auto text-muted-foreground">{m.count}件から計算</span>
      </div>
      <div className="border-t pt-2">
        <SaveButton o={o} data={data} condition={condition} saved={saved} onSaved={onSaved} align="start" />
      </div>
    </div>
  );
}

/** 数量違い（10パック⇔BOX など）と、うますぎる利益率の注意 */
function cautionsFor(o: ResearchRow): { qty: string | null; margin: string | null; mismatch: string | null } {
  const titles = o.match.listings.length ? o.match.listings.map((l) => l.title) : o.match.sample ? [o.match.sample.title] : [];
  const qty = o.match.basisUsd != null ? (compareQuantity(o.title, titles)?.message ?? null) : null;
  const mg = o.result.marginPct;
  const margin =
    o.match.basisUsd != null && mg != null && mg >= SUSPICIOUS_MARGIN_PCT
      ? `利益率 ${mg.toFixed(1)}% は高すぎるかもしれません。数量・セット内容・言語版が同じか必ず確認してください`
      : null;
  // 数量違いが「別の商品」の理由になっているときは、同じ注意を2回出さない
  return { qty: qty && qty === o.mismatch ? null : qty, margin, mismatch: o.mismatch ?? null };
}

function Cautions({ o }: { o: ResearchRow }) {
  const { qty, margin, mismatch } = cautionsFor(o);
  if (!qty && !margin && !mismatch) return null;
  return (
    <div className="mt-1 flex max-w-[460px] flex-col gap-0.5 text-[11px] leading-snug font-medium text-negative">
      {mismatch && (
        <p className="flex items-start gap-1">
          <TriangleAlert className="mt-px size-3 shrink-0" />
          別の商品の可能性：{mismatch}
        </p>
      )}
      {qty && (
        <p className="flex items-start gap-1">
          <TriangleAlert className="mt-px size-3 shrink-0" />
          注意：{qty}
        </p>
      )}
      {margin && (
        <p className="flex items-start gap-1">
          <TriangleAlert className="mt-px size-3 shrink-0" />
          要確認：{margin}
        </p>
      )}
    </div>
  );
}

/** 「保存した商品」に保存するボタン（一覧表の行と、上の緑の欄のカードで共通） */
function SaveButton({
  o,
  data,
  condition,
  saved,
  onSaved,
  align = "end",
}: {
  o: ResearchRow;
  data: ResearchResponse;
  condition: Cond;
  saved: SavedInfo | null;
  onSaved: (info: SavedInfo) => void;
  align?: "start" | "end";
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const m = o.match;
  const sample = m.sample;
  const canSave = m.basisUsd != null;
  const scoreCtx = useScore();
  const sold = scoreCtx.soldFor(o);
  const bs = scoreCtx.scoreFor(o);
  const pace = sold ? monthlyPace(sold) : null;
  return (
    <div className={cn("flex flex-col gap-0.5", align === "end" ? "items-end" : "items-start")}>
    {saved ? (
      <span className={cn("inline-flex flex-col gap-0.5 text-xs", align === "end" ? "items-end" : "items-start")}>
        <span className="inline-flex items-center gap-1 text-positive">
          <Check className="size-3.5" />
          保存済み
        </span>
        {saved.status && (
          <Badge tone={saved.status === "profit_ok" ? "positive" : saved.status === "excluded" ? "negative" : "warning"}>
            {STATUS_LABEL[saved.status]}
          </Badge>
        )}
        {saved.note && <span className="max-w-[160px] text-[10px] whitespace-normal text-muted-foreground">{saved.note}</span>}
      </span>
    ) : (
      <Button
        size="sm"
        variant="outline"
        disabled={pending || !canSave}
        title={canSave ? "「保存した商品」に保存" : "eBay の相場が取れていないため保存できません"}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await saveResearchItem({
              title: o.title,
              condition: condition === "used" ? "used" : o.condition,
              platform: o.platform,
              sourceUrl: o.url,
              sourceImageUrl: o.imageUrl,
              sourcePriceJpy: o.priceJpy,
              domesticShippingJpy: o.shippingUsedJpy,
              inStock: o.inStock,
              ebayPriceUsd: m.basisUsd!,
              ebayUrl: sample?.url || (m.query ? `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(m.query)}` : null),
              ebayImageUrl: sample?.imageUrl ?? null,
              competitorCount: sold?.activeCount ?? (m.method === "keyword" ? (data.ebay?.jpCompetitors ?? null) : null),
              sold30d: pace === null ? null : Math.round(pace),
              sold90d: sold && pace !== null ? (sold.periodDays === 90 ? sold.soldCount : Math.round(pace * 3)) : null,
              weightG: data.weightG,
              jan: o.jan ?? (m.method === "jan" ? m.query : null),
              ebayQuery: m.query,
              matchMethod: m.method,
              matchConfidence: m.confidence,
              ai: o.ai ? { verdict: o.ai.verdict, reason: o.ai.reason } : null,
              memo: `自動リサーチ／eBay ${MATCH_LABEL[m.method]}${m.query ? `「${m.query}」` : ""} ${usd(m.basisUsd)}（${m.count}件・信頼度${CONFIDENCE_LABEL[m.confidence]}）${o.ai ? `／AI：${o.ai.reason}` : ""}${o.shippingEstimated ? `／国内送料は概算 ${yen(o.shippingUsedJpy)}（要確認）` : ""}${o.damaged ? "／訳あり・箱傷みの可能性" : ""}${bs.score !== null ? `／仕入れ判断 ${bs.points}点（${bs.label}）` : ""}${sold ? `／売れた実績 ${sold.periodDays}日で${sold.soldCount}個${sold.avgPriceUsd != null ? `・平均 ${usd(sold.avgPriceUsd)}${sold.avgShippingUsd ? `＋送料 ${usd(sold.avgShippingUsd)}` : ""}` : ""}（${sold.condition === "new" ? "新品" : sold.condition === "used" ? "中古" : "状態指定なし"}）` : ""}${cautionsFor(o).qty ? `／${cautionsFor(o).qty}` : ""}`,
            });
            if (res.error) setError(res.error);
            else onSaved({ status: res.status ?? null, note: res.note ?? null });
          })
        }
      >
        保存
      </Button>
    )}
    {error && <div className="mt-1 text-[11px] text-negative">{error}</div>}
    </div>
  );
}

function SourceToggle({
  label,
  checked,
  onChange,
  ready,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  ready: boolean;
}) {
  return (
    <label className={cn("flex items-center gap-1.5", !ready && "text-muted-foreground")}>
      <input
        type="checkbox"
        checked={checked}
        disabled={!ready}
        onChange={(e) => onChange(e.target.checked)}
        className="size-4 accent-[var(--accent)]"
      />
      {label}
      {!ready && <span className="text-[11px]">（未設定）</span>}
    </label>
  );
}

function EbayMarketCard({ m }: { m: NonNullable<ResearchResponse["ebay"]> }) {
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">eBay の相場（「{m.query}」・出品中・送料込み）</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            売れた価格（Sold）は API では取れないため、出品中の価格から推定しています。売れ行きは Product Research で確認してください。
          </p>
        </div>
        <a
          href={`https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(m.query)}&LH_Sold=1&LH_Complete=1`}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1 text-xs text-accent hover:underline"
        >
          <ExternalLink className="size-3" />
          eBay で売れた商品を見る
        </a>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-6">
        <Stat label={`計算に使う価格（${m.basisLabel}）`} value={usd(m.basisUsd)} strong />
        <Stat label="安い方から25%" value={usd(m.p25)} />
        <Stat label="中央値" value={usd(m.median)} />
        <Stat label="最安〜最高" value={m.min === null ? "—" : `${usd(m.min)}〜${usd(m.max)}`} />
        <Stat label="出品数（全体）" value={intFmt(m.total)} />
        <Stat label="日本からの競合" value={intFmt(m.jpCompetitors)} />
      </div>
      {m.samples.length > 0 && (
        <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
          {m.samples.map((s) => (
            <a
              key={s.itemId}
              href={s.url}
              target="_blank"
              rel="noreferrer"
              className="w-36 shrink-0 overflow-hidden rounded-lg border bg-card hover:border-accent"
              title={s.title}
            >
              {s.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={s.imageUrl} alt="" className="aspect-square w-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <div className="aspect-square bg-muted" />
              )}
              <div className="p-2">
                <div className="line-clamp-2 text-[11px]">{s.title}</div>
                <div className="mt-1 font-mono text-xs font-semibold tabular-nums">
                  {usd(s.priceUsd)}
                  {s.shippingUsd ? <span className="font-normal text-muted-foreground"> +{usd(s.shippingUsd)}</span> : null}
                </div>
                {s.country && <div className="text-[10px] text-muted-foreground">発送元 {s.country}</div>}
              </div>
            </a>
          ))}
        </div>
      )}
    </Card>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("rounded-lg border px-3 py-2", strong && "border-accent/40 bg-accent/5")}>
      <div className="text-[10px] text-muted-foreground">{label}</div>
      <div className={cn("font-mono text-sm tabular-nums", strong && "text-base font-semibold")}>{value}</div>
    </div>
  );
}

function OfferRow({
  o,
  data,
  condition,
  payoneerRate,
  fxRate,
  saved,
  onSaved,
  onRowsUpdated,
}: {
  o: ResearchRow;
  data: ResearchResponse;
  condition: "new" | "used" | "any";
  payoneerRate: number;
  fxRate: number;
  saved: SavedInfo | null;
  onSaved: (info: SavedInfo) => void;
  onRowsUpdated: (rows: ResearchRow[]) => void;
}) {
  const score = useScore();
  const [shipEdit, setShipEdit] = useState<string | null>(null);
  const [showFlow, setShowFlow] = useState(false);
  const [shipPending, startShip] = useTransition();
  const [shipError, setShipError] = useState<string | null>(null);
  const sameShop = (x: ResearchRow) => x.platform === o.platform && !!o.shop && x.shop === o.shop;
  const saveShipping = (remember: boolean) =>
    startShip(async () => {
      setShipError(null);
      const targets = remember && o.shop ? data.offers.filter(sameShop) : [o];
      const res = await updateShopShipping({
        rows: targets,
        shippingJpy: Number(shipEdit),
        weightG: data.weightG,
        remember,
      });
      if ("error" in res) return setShipError(res.error);
      onRowsUpdated(res.rows);
      setShipEdit(null);
    });
  const p = o.result.profitJpy;
  const m = o.match;
  const canSave = m.basisUsd != null;
  const sample = m.sample;
  const r = o.result;
  const feesJpy = r.ebayFeesJpy + r.payoneerFeeJpy + r.packagingJpy + r.dutyJpy;
  const verifyUrl = m.query
    ? `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(m.query)}&LH_Sold=1&LH_Complete=1`
    : null;

  return (
    <Fragment>
    <tr className={cn(o.isTarget && "bg-positive/[0.04]")}>
      <td className="px-3 py-2.5">
        <div className="flex min-w-[320px] items-center gap-3">
          {o.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={o.imageUrl} alt="" className="size-11 shrink-0 rounded-md border object-cover" referrerPolicy="no-referrer" />
          ) : (
            <div className="size-11 shrink-0 rounded-md border bg-muted" />
          )}
          <div className="min-w-0">
            <a href={o.url} target="_blank" rel="noreferrer" className="line-clamp-2 hover:text-accent hover:underline" title={o.title}>
              {o.title}
            </a>
            <div className="mt-1 flex flex-wrap gap-1">
              <Badge tone="accent">{o.platform === "rakuten" ? "楽天" : o.platform === "amazon" ? "Amazon" : "Yahoo!"}</Badge>
              {o.shop && <Badge>{o.shop}</Badge>}
              {o.condition === "used" && <Badge>中古</Badge>}
              {o.shippingSource === "estimate" ? (
                <Badge tone="warning">
                  {o.shippingLabel ?? "送料別"}：概算 {yen(o.shippingUsedJpy)}（要確認）
                </Badge>
              ) : o.shippingSource === "store" ? (
                <Badge>送料 {yen(o.shippingUsedJpy)}（このストアの登録値）</Badge>
              ) : (
                <Badge>{o.shippingLabel ?? "送料無料"}</Badge>
              )}
              {o.damaged && <Badge tone="negative">訳あり・箱傷み？（新品で出品できない可能性）</Badge>}
              {!o.inStock && <Badge tone="negative">在庫切れ</Badge>}
              {o.isTarget && <Badge tone="positive">狙い目</Badge>}
              {o.ai && <AiBadge v={o.ai} />}
            </div>
            {o.ai && o.ai.reason && <p className="mt-1 max-w-[420px] text-[11px] text-muted-foreground">AI：{o.ai.reason}</p>}
            <Cautions o={o} />
          </div>
        </div>
      </td>
      <td className="px-3 py-2.5 align-top">
        <BuyScoreBadge s={score.scoreFor(o)} size="sm" />
      </td>
      <td className="px-3 py-2.5 text-right whitespace-nowrap">
        <div className="font-mono font-medium tabular-nums">{yen(o.totalCostJpy)}</div>
        <div className="text-[11px] text-muted-foreground tabular-nums">
          商品 {yen(o.priceJpy)} ＋ 送料 {yen(o.shippingUsedJpy)}
          {o.shippingSource === "estimate" && <span className="text-warning">（概算）</span>}
          {o.shippingSource === "store" && <span>（登録値）</span>}
        </div>
        {o.shippingSource !== "api" &&
          (shipEdit === null ? (
            <button
              type="button"
              className="text-[11px] text-accent hover:underline"
              onClick={() => setShipEdit(String(o.shippingUsedJpy))}
              title="商品ページで見た送料を入れると、純利益を計算し直します"
            >
              送料を直す
            </button>
          ) : (
            <div className="mt-1 flex flex-col items-end gap-1">
              <div className="flex items-center gap-1">
                <span className="text-[11px] text-muted-foreground">送料</span>
                <Input
                  type="number"
                  value={shipEdit}
                  onChange={(e) => setShipEdit(e.target.value)}
                  className="h-7 w-20 text-right text-xs"
                  autoFocus
                />
                <span className="text-[11px] text-muted-foreground">円</span>
              </div>
              <div className="flex gap-1">
                {o.shop && (
                  <Button type="button" size="sm" disabled={shipPending} onClick={() => saveShipping(true)}>
                    このストアは次回もこの送料
                  </Button>
                )}
                <Button type="button" size="sm" variant="outline" disabled={shipPending} onClick={() => saveShipping(false)}>
                  この商品だけ
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setShipEdit(null)}>
                  やめる
                </Button>
              </div>
              {shipError && <span className="text-[11px] text-negative">{shipError}</span>}
            </div>
          ))}
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap">
        {canSave ? (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-1.5">
              <span className="font-mono font-medium tabular-nums">{usd(m.basisUsd)}</span>
              <span className="text-[11px] text-muted-foreground tabular-nums">≒ {yen(r.revenueJpy)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <Badge tone={m.confidence === "high" ? "positive" : m.confidence === "mid" ? "accent" : "warning"}>
                {MATCH_LABEL[m.method]}・信頼度{CONFIDENCE_LABEL[m.confidence]}
              </Badge>
              {m.count > 0 && <span className="text-[11px] text-muted-foreground">{m.count}件</span>}
            </div>
            <div className="flex gap-2 text-[11px]">
              {sample?.url && (
                <a href={sample.url} target="_blank" rel="noreferrer" className="text-accent hover:underline" title={sample.title}>
                  出品を見る
                </a>
              )}
              {verifyUrl && (
                <a href={verifyUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                  eBay で確認（Sold）
                </a>
              )}
            </div>
            {m.query && (
              <SalesHistoryButton
                className="text-[11px]"
                title={o.title}
                query={m.query}
                itemIds={m.listings.map((l) => l.itemId)}
                condition={condition}
                fxRate={fxRate}
                basisUsd={m.basisUsd}
                sold={score.soldFor(o)}
                onSold={(d) => score.setSold(o, d)}
                score={score.scoreFor(o)}
              />
            )}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">見つかりません</span>
        )}
      </td>
      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap tabular-nums">
        {canSave ? (r.shippingOutOfRange ? "表外" : yen(r.intlShippingJpy)) : "—"}
      </td>
      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap tabular-nums">
        {canSave ? (
          <button
            type="button"
            onClick={() => setShowFlow((v) => !v)}
            aria-expanded={showFlow}
            className="text-right hover:text-accent"
            title={`eBay手数料（手数料の消費税 ${yen(r.feeTaxJpy)} を含む）${yen(r.ebayFeesJpy)} / Payoneer ${yen(r.payoneerFeeJpy)} / 梱包 ${yen(r.packagingJpy)}${r.dutyJpy ? ` / 関税 ${yen(r.dutyJpy)}` : ""}`}
          >
            {yen(feesJpy)}
            <span className="block text-[10px] font-sans text-accent underline-offset-2 hover:underline">
              {showFlow ? "内訳を閉じる" : "内訳を見る"}
            </span>
          </button>
        ) : (
          "—"
        )}
      </td>
      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap tabular-nums text-positive">
        {canSave && r.taxRefundJpy ? `+${yen(r.taxRefundJpy)}` : "—"}
      </td>
      <td
        className={cn(
          "px-3 py-2.5 text-right font-mono font-semibold whitespace-nowrap tabular-nums",
          p === null ? "text-muted-foreground" : p >= 0 ? "text-positive" : "text-negative",
        )}
      >
        {canSave ? yen(p) : "—"}
      </td>
      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap tabular-nums">{canSave ? pctFmt(r.marginPct) : "—"}</td>
      <td className="px-3 py-2.5 text-right whitespace-nowrap">
        <SaveButton o={o} data={data} condition={condition} saved={saved} onSaved={onSaved} />
      </td>
    </tr>
    {showFlow && canSave && (
      <tr className="bg-muted/20">
        <td colSpan={10} className="px-3 py-3">
          <div className="mx-auto max-w-xl">
            <div className="mb-2 text-xs font-medium">お金の流れ（この商品 1 個が売れた場合）</div>
            <ProfitBreakdown r={r} payoneerRate={payoneerRate} />
          </div>
        </td>
      </tr>
    )}
    </Fragment>
  );
}

function AiBadge({ v }: { v: AiVerdict }) {
  if (v.verdict === "same") return <Badge tone="positive">AI：同じ商品</Badge>;
  if (v.verdict === "different") return <Badge tone="negative">AI：別商品の可能性</Badge>;
  if (v.verdict === "error") return <Badge tone="warning">AI：チェック失敗</Badge>;
  return <Badge tone="warning">AI：判断できず</Badge>;
}
