"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import {
  Check,
  ExternalLink,
  Flame,
  Loader2,
  Save,
  Search,
  ShieldCheck,
  ShieldX,
  TriangleAlert,
} from "lucide-react";
import { runBestsellerResearch, saveResearchItem } from "@/app/actions";
import { BuyScoreBadge } from "@/components/buy-score";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  GENRES,
  GENRE_LABEL,
  scoreBestseller,
  type BestsellerItem,
  type BestsellerRun,
} from "@/lib/bestseller-rules";
import { AI_MODELS } from "@/lib/ai-models";
import { LISTING_LINE } from "@/lib/buy-score";
import {
  calculateProfit,
  type FeeProfile,
  type ShippingTier,
} from "@/lib/profit";
import type { AppSettings } from "@/lib/types";
import { cn, usd, yen } from "@/lib/utils";

type SortKey = "score" | "pace" | "profit";
type Manual = { priceJpy: number; shippingJpy: number };

const METHOD_LABEL: Record<BestsellerItem["matchMethod"], string> = {
  jan: "JAN で一致",
  model: "型番で一致",
  ai: "AI の検索語",
  none: "未照合",
};

const fmtPace = (n: number) => (n >= 10 ? String(Math.round(n)) : n.toFixed(1));

function dateTime(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function BestsellersView({
  initial,
  settings,
  fee,
  tiers,
  configured,
}: {
  initial: BestsellerRun | null;
  settings: AppSettings;
  fee: FeeProfile;
  tiers: ShippingTier[];
  configured: {
    ebay: boolean;
    rakuten: boolean;
    yahoo: boolean;
    anthropic: boolean;
  };
}) {
  const [run, setRun] = useState<BestsellerRun | null>(initial);
  const [genres, setGenres] = useState<string[]>(
    initial?.genres.length ? initial.genres : GENRES.map((g) => g.id),
  );
  const [condition, setCondition] = useState<"new" | "used" | "any">(
    initial?.condition ?? "new",
  );
  const [useRakuten, setUseRakuten] = useState(configured.rakuten);
  const [useYahoo, setUseYahoo] = useState(configured.yahoo);
  const [aiKeywords, setAiKeywords] = useState(configured.anthropic);
  const [aiVerify, setAiVerify] = useState(configured.anthropic);
  const aiModel =
    AI_MODELS.find((x) => x.id === settings.aiVerifyModel) ?? AI_MODELS[0];
  const [tab, setTab] = useState("all");
  const [sortBy, setSortBy] = useState<SortKey>("score");
  const [onlyOk, setOnlyOk] = useState(false);
  const [manual, setManual] = useState<Record<string, Manual>>({});
  const [pending, start] = useTransition();

  /** 仕入れ値を手で入れた商品は、ここで利益を計算し直す */
  const withManual = (i: BestsellerItem): BestsellerItem => {
    const m = manual[i.itemId];
    if (!m) return i;
    const r = calculateProfit(
      {
        priceUsd: i.priceUsd + i.shippingUsd,
        shippingChargedUsd: 0,
        sourcePriceJpy: m.priceJpy,
        domesticShippingJpy: m.shippingJpy,
        weightG: run?.weightG || settings.defaultWeightG,
        lengthCm: 0,
        widthCm: 0,
        heightCm: 0,
        taxCreditRatio: 1,
      },
      fee,
      settings,
      tiers,
    );
    return {
      ...i,
      source: {
        platform: i.source?.platform ?? "yahoo",
        title: i.source?.title ?? "手入力",
        priceJpy: m.priceJpy,
        shippingJpy: m.shippingJpy,
        shippingEstimated: false,
        url: i.source?.url ?? "",
        imageUrl: i.source?.imageUrl ?? null,
        shop: i.source?.shop ?? null,
        inStock: true,
      },
      matchConfidence: i.matchConfidence === "none" ? "mid" : i.matchConfidence,
      // 自分で仕入れ値を入れたときは、AI の判定ではなく自分の確認を優先する
      ai: null,
      profitJpy: r.profitJpy,
      marginPct: r.marginPct,
      revenueJpy: r.revenueJpy,
      breakEvenPriceUsd: r.breakEvenPriceUsd,
    };
  };

  const rows = useMemo(() => {
    const list = (run?.items ?? []).map((raw, idx) => {
      const item = withManual(raw);
      return {
        item,
        rank: idx + 1,
        score: scoreBestseller(item, settings),
        manual: !!manual[raw.itemId],
      };
    });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, manual, settings, fee, tiers]);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.item.genre, (m.get(r.item.genre) ?? 0) + 1);
    return m;
  }, [rows]);

  const shown = rows
    .filter((r) => tab === "all" || r.item.genre === tab)
    .filter((r) => !onlyOk || r.score.points >= LISTING_LINE)
    .sort((a, b) =>
      sortBy === "pace"
        ? b.item.perMonth - a.item.perMonth
        : sortBy === "profit"
          ? (b.item.profitJpy ?? -Infinity) - (a.item.profitJpy ?? -Infinity)
          : (b.score.score === null ? -1 : b.score.points) -
              (a.score.score === null ? -1 : a.score.points) ||
            b.item.perMonth - a.item.perMonth,
    );
  const okCount = rows.filter((r) => r.score.points >= LISTING_LINE).length;

  const go = () =>
    start(async () => {
      const r = await runBestsellerResearch({
        genres,
        condition,
        useRakuten,
        useYahoo,
        aiKeywords: aiKeywords && configured.anthropic,
        aiVerify: aiVerify && configured.anthropic,
      });
      setRun(r);
      setManual({});
      setTab("all");
    });

  const toggleGenre = (id: string) =>
    setGenres((g) => (g.includes(id) ? g.filter((x) => x !== id) : [...g, id]));

  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      {!configured.ebay && (
        <div className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          <div>
            売れ筋は eBay の公式 API で調べます。{" "}
            <Link
              href="/settings#api"
              className="font-medium text-accent underline"
            >
              設定画面の「API キー」
            </Link>{" "}
            に eBay の App ID と Cert ID を入れてください。
          </div>
        </div>
      )}

      <Card className="flex flex-col gap-4 p-5">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium">調べるジャンル</span>
            <span className="flex gap-2 text-xs">
              <button
                type="button"
                className="text-accent hover:underline"
                onClick={() => setGenres(GENRES.map((g) => g.id))}
              >
                すべて選ぶ
              </button>
              <button
                type="button"
                className="text-muted-foreground hover:underline"
                onClick={() => setGenres([])}
              >
                すべて外す
              </button>
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {GENRES.map((g) => {
              const on = genres.includes(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => toggleGenre(g.id)}
                  aria-pressed={on}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs transition",
                    on
                      ? "border-accent bg-accent/10 font-medium text-accent"
                      : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  {on && <Check className="size-3" />}
                  {g.label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-[180px_1fr_1fr_1fr]">
          <Field label="状態">
            <Select
              value={condition}
              onChange={(e) => setCondition(e.target.value as typeof condition)}
            >
              <option value="new">新品</option>
              <option value="used">中古</option>
              <option value="any">どちらも</option>
            </Select>
          </Field>
          <Switch
            label="楽天で仕入れ値を探す"
            hint={configured.rakuten ? undefined : "API キー未設定"}
            checked={useRakuten && configured.rakuten}
            onCheckedChange={setUseRakuten}
          />
          <Switch
            label="Yahoo! で仕入れ値を探す"
            hint={configured.yahoo ? undefined : "API キー未設定"}
            checked={useYahoo && configured.yahoo}
            onCheckedChange={setUseYahoo}
          />
          <Switch
            label="AI で日本語の検索語を作る"
            hint={
              configured.anthropic
                ? "JAN・型番がない商品用。Haiku で1回 約1円"
                : "Anthropic の API キー未設定"
            }
            checked={aiKeywords && configured.anthropic}
            onCheckedChange={setAiKeywords}
          />
          <Switch
            label="AI 2人で同じ商品か確かめる"
            hint={
              configured.anthropic
                ? `調査員と検証役の2人とも「同じ」と言った仕入れ先だけ出します。1件 約${aiModel.yenPerCheck}円・最大50件`
                : "Anthropic の API キー未設定"
            }
            checked={aiVerify && configured.anthropic}
            onCheckedChange={setAiVerify}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            onClick={go}
            disabled={pending || !configured.ebay || !genres.length}
          >
            {pending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Search className="size-4" />
            )}
            {pending ? "調べています…（1〜3分）" : "売れ筋ベスト50を調べる"}
          </Button>
          <p className="text-xs text-muted-foreground">
            日本から発送している出品を、出品してから売れた数で「ひと月あたり何個売れているか」を出して上位50件を選びます。1点ものの出品は
            eBay が売れた数を返さないため入りません。
          </p>
        </div>
      </Card>

      {run && (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>最終調査 {dateTime(run.ranAt)}</span>
            <span>
              売れた数が分かった出品 {run.checked} 件から上位 {run.items.length}{" "}
              件
            </span>
            {run.aiChecked !== undefined && (
              <span>AI 2人で確認 {run.aiChecked} 件</span>
            )}
            <span>
              出品OK（{LISTING_LINE}点以上）{" "}
              <span className="font-semibold text-positive">{okCount} 件</span>
            </span>
          </div>
          {run.errors.length > 0 && (
            <ul className="flex flex-col gap-1 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-xs">
              {run.errors.map((e) => (
                <li key={e} className="flex items-start gap-1.5">
                  <TriangleAlert className="mt-px size-3.5 shrink-0 text-warning" />
                  {e}
                </li>
              ))}
            </ul>
          )}

          {run.items.length > 0 && (
            <Card className="overflow-hidden">
              <div
                className="flex flex-wrap items-center gap-1 border-b px-3 pt-2"
                role="tablist"
              >
                <TabButton
                  active={tab === "all"}
                  onClick={() => setTab("all")}
                  label="すべて"
                  count={rows.length}
                />
                {GENRES.filter((g) => counts.get(g.id)).map((g) => (
                  <TabButton
                    key={g.id}
                    active={tab === g.id}
                    onClick={() => setTab(g.id)}
                    label={g.label}
                    count={counts.get(g.id)!}
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3 border-b px-4 py-2 text-xs">
                <label className="flex items-center gap-1.5">
                  並び順
                  <Select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortKey)}
                    className="h-8 w-auto text-xs"
                  >
                    <option value="score">仕入れ判断の高い順</option>
                    <option value="pace">売れるペースの速い順</option>
                    <option value="profit">純利益の高い順</option>
                  </Select>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={onlyOk}
                    onChange={(e) => setOnlyOk(e.target.checked)}
                  />
                  出品OK（{LISTING_LINE}点以上）だけ
                </label>
                <span className="ml-auto text-muted-foreground">
                  {shown.length} 件
                </span>
              </div>
              <ul className="divide-y">
                {shown.map((r) => (
                  <BestsellerRow
                    key={r.item.itemId}
                    rank={r.rank}
                    item={r.item}
                    score={r.score}
                    manual={r.manual}
                    weightG={run.weightG || settings.defaultWeightG}
                    onManual={(m) =>
                      setManual((cur) => {
                        const next = { ...cur };
                        if (m) next[r.item.itemId] = m;
                        else delete next[r.item.itemId];
                        return next;
                      })
                    }
                  />
                ))}
                {!shown.length && (
                  <li className="px-4 py-8 text-center text-sm text-muted-foreground">
                    条件に合う商品がありません
                  </li>
                )}
              </ul>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "-mb-px rounded-t-md border-b-2 px-3 py-2 text-sm transition",
        active
          ? "border-accent font-medium text-foreground"
          : "border-transparent text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
      <span className="ml-1 text-[11px] text-muted-foreground tabular-nums">
        {count}
      </span>
    </button>
  );
}

function BestsellerRow({
  rank,
  item: i,
  score,
  manual,
  weightG,
  onManual,
}: {
  rank: number;
  item: BestsellerItem;
  score: ReturnType<typeof scoreBestseller>;
  manual: boolean;
  weightG: number;
  onManual: (m: Manual | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [price, setPrice] = useState(i.source ? String(i.source.priceJpy) : "");
  const [ship, setShip] = useState(
    i.source ? String(i.source.shippingJpy) : "0",
  );
  const [saving, startSave] = useTransition();
  const [saved, setSaved] = useState<string | null>(null);
  const s = i.source;
  const p = i.profitJpy;

  const save = () =>
    startSave(async () => {
      if (!s) return;
      const res = await saveResearchItem({
        title: i.title,
        condition: i.condition,
        platform: s.platform,
        sourceUrl: s.url || i.url,
        sourceImageUrl: s.imageUrl ?? i.imageUrl,
        sourcePriceJpy: s.priceJpy,
        domesticShippingJpy: s.shippingJpy,
        inStock: s.inStock,
        ebayPriceUsd: i.priceUsd + i.shippingUsd,
        ebayUrl: i.url,
        ebayImageUrl: i.imageUrl,
        competitorCount: i.competitorCount,
        sold30d: Math.round(i.perMonth),
        sold90d: Math.round(i.perMonth * 3),
        weightG,
        memo: `売れ筋ベスト50（${GENRE_LABEL[i.genre] ?? i.genre}）から保存。eBay の出品で ${i.listedDays} 日に ${i.soldQuantity} 個売れた`,
        jan: i.gtin,
        ebayQuery: i.jpQuery,
        matchMethod:
          i.matchMethod === "jan"
            ? "jan"
            : i.matchMethod === "model"
              ? "model"
              : "keyword",
        matchConfidence: i.matchConfidence,
      });
      setSaved(
        res.error ? `保存できませんでした：${res.error}` : "保存しました",
      );
    });

  return (
    <li className="grid gap-3 px-4 py-3 md:grid-cols-[2rem_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1.1fr)_auto] md:items-center">
      <div className="flex items-center gap-2 md:block">
        <span
          className="font-mono text-sm font-bold text-muted-foreground tabular-nums"
          title="売れるペースの順位"
        >
          #{rank}
        </span>
      </div>

      <div className="flex min-w-0 gap-3">
        {i.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={i.imageUrl}
            alt=""
            className="size-14 shrink-0 rounded-md border object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="size-14 shrink-0 rounded-md border bg-muted" />
        )}
        <div className="min-w-0">
          <a
            href={i.url}
            target="_blank"
            rel="noreferrer"
            className="line-clamp-2 text-sm hover:text-accent hover:underline"
            title={i.title}
          >
            {i.title}
          </a>
          <div className="mt-1 flex flex-wrap gap-1">
            <Badge>{GENRE_LABEL[i.genre] ?? i.genre}</Badge>
            <Badge tone={i.condition === "new" ? "accent" : "warning"}>
              {i.condition === "new" ? "新品" : "中古"}
            </Badge>
            {i.gtin && <Badge>JAN {i.gtin}</Badge>}
            {!i.gtin && i.mpn && <Badge>型番 {i.mpn}</Badge>}
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div>
          <dt className="text-[10px] text-muted-foreground">
            eBay 価格（送料込）
          </dt>
          <dd className="font-mono font-medium tabular-nums">
            {usd(i.priceUsd + i.shippingUsd)}
          </dd>
        </div>
        <div>
          <dt className="flex items-center gap-0.5 text-[10px] text-muted-foreground">
            <Flame className="size-3 text-negative" />
            売れるペース
          </dt>
          <dd className="font-mono font-medium tabular-nums">
            月 {fmtPace(i.perMonth)} 個
          </dd>
          <dd className="text-[10px] text-muted-foreground">
            {i.listedDays}日で{i.soldQuantity}個
            {i.competitorCount !== null && `・出品 ${i.competitorCount}件`}
          </dd>
        </div>
      </dl>

      <div className="text-xs">
        {editing ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const pj = Number(price);
              if (!(pj > 0)) return;
              onManual({
                priceJpy: pj,
                shippingJpy: Math.max(0, Number(ship) || 0),
              });
              setEditing(false);
            }}
          >
            <Field label="仕入れ値（円）">
              <Input
                type="number"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="h-8 w-24"
                autoFocus
              />
            </Field>
            <Field label="国内送料">
              <Input
                type="number"
                value={ship}
                onChange={(e) => setShip(e.target.value)}
                className="h-8 w-20"
              />
            </Field>
            <Button type="submit" size="sm">
              計算
            </Button>
          </form>
        ) : (
          <div className="flex flex-col gap-0.5">
            {s ? (
              <>
                <span className="text-[10px] text-muted-foreground">
                  {manual
                    ? "仕入れ値（手入力）"
                    : `${s.platform === "rakuten" ? "楽天" : "Yahoo!"}・${METHOD_LABEL[i.matchMethod]}`}
                </span>
                <span className="font-mono tabular-nums">
                  {yen(s.priceJpy + s.shippingJpy)}
                  <span
                    className={cn(
                      "ml-1 text-[10px]",
                      s.shippingEstimated
                        ? "text-warning"
                        : "text-muted-foreground",
                    )}
                  >
                    送料 {yen(s.shippingJpy)}
                    {s.shippingEstimated && "（概算）"}
                  </span>
                </span>
                {!manual && s.url && (
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 truncate text-accent hover:underline"
                    title={s.title}
                  >
                    <ExternalLink className="size-3 shrink-0" />
                    <span className="truncate">{s.shop ?? s.title}</span>
                  </a>
                )}
                {!manual && <AiNote item={i} />}
              </>
            ) : i.rejectedSource ? (
              <>
                <span className="inline-flex items-center gap-1 font-medium text-negative">
                  <ShieldX className="size-3.5 shrink-0" />
                  {i.ai?.verdict === "different"
                    ? "AI 2人のチェックで別の商品"
                    : "AI 2人で同じ商品と確認できず"}
                </span>
                <span className="text-[10px] text-muted-foreground">
                  国内の候補{" "}
                  {yen(
                    i.rejectedSource.priceJpy + i.rejectedSource.shippingJpy,
                  )}{" "}
                  は仕入れ先にしていません
                </span>
                {i.rejectedSource.url && (
                  <a
                    href={i.rejectedSource.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 truncate text-muted-foreground hover:underline"
                    title={i.rejectedSource.title}
                  >
                    <ExternalLink className="size-3 shrink-0" />
                    <span className="truncate">{i.rejectedSource.title}</span>
                  </a>
                )}
                {i.ai?.reason && (
                  <span
                    className="line-clamp-3 text-[10px] text-muted-foreground"
                    title={i.ai.reason}
                  >
                    {i.ai.reason}
                  </span>
                )}
              </>
            ) : (
              <span className="text-muted-foreground">
                {i.jpQuery
                  ? `「${i.jpQuery}」で国内に見つかりませんでした`
                  : "国内で探す語がありません（JAN・型番なし）"}
              </span>
            )}
            <span className="mt-0.5 flex gap-2">
              <button
                type="button"
                className="text-accent hover:underline"
                onClick={() => setEditing(true)}
              >
                {s ? "仕入れ値を直す" : "仕入れ値を入れる"}
              </button>
              {manual && (
                <button
                  type="button"
                  className="text-muted-foreground hover:underline"
                  onClick={() => onManual(null)}
                >
                  元に戻す
                </button>
              )}
            </span>
          </div>
        )}
      </div>

      <div className="flex flex-col items-start gap-1.5 md:items-end">
        <BuyScoreBadge s={score} size="sm" />
        <span
          className={cn(
            "font-mono text-xs font-semibold tabular-nums",
            p === null || !s
              ? "text-muted-foreground"
              : p >= 0
                ? "text-positive"
                : "text-negative",
          )}
        >
          純利益 {s ? yen(p) : "—"}
        </span>
        {s && (
          <Button
            size="sm"
            variant="outline"
            onClick={save}
            disabled={saving || saved === "保存しました"}
          >
            {saving ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : saved === "保存しました" ? (
              <Check className="size-3.5" />
            ) : (
              <Save className="size-3.5" />
            )}
            {saved === "保存しました" ? "保存済み" : "保存"}
          </Button>
        )}
        {saved && saved !== "保存しました" && (
          <span className="text-[10px] text-negative">{saved}</span>
        )}
      </div>
    </li>
  );
}

/** 仕入れ先が見つかった商品の、AI 2人のチェック結果 */
function AiNote({ item }: { item: BestsellerItem }) {
  const ai = item.ai;
  if (!ai)
    return (
      <span className="text-[10px] text-muted-foreground">
        AI 未確認（ルールの一致だけ）
      </span>
    );
  if (ai.verdict === "same")
    return (
      <span
        className="inline-flex items-center gap-0.5 text-[10px] text-positive"
        title={ai.reason}
      >
        <ShieldCheck className="size-3 shrink-0" />
        AI 2人とも同じ商品と確認
      </span>
    );
  return (
    <span
      className="inline-flex items-center gap-0.5 text-[10px] text-warning"
      title={ai.reason}
    >
      <TriangleAlert className="size-3 shrink-0" />
      AI で確認できませんでした（{ai.reason}）
    </span>
  );
}
