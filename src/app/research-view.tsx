"use client";

import { Fragment, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  createColumnHelper,
  createSortedRowModel,
  rowSortingFeature,
  sortFn_alphanumeric,
  tableFeatures,
  useTable,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, ExternalLink, Play, Plus, Search, Trash2 } from "lucide-react";
import { deleteProduct, runPipelineNow, verifyProductManually } from "@/app/actions";
import type { ProductPipelineInfo, StepSummary } from "@/lib/pipeline";
import { ACTOR_LABEL, STATUS_FLOW, STATUS_OWNER, type ProductStatus, type StatusActor } from "@/lib/status";
import { PageHeader } from "@/components/page-header";
import { ProductForm, emptyForm, formFromRow } from "@/components/product-form";
import { BuyScoreBadge, BuyScoreDetail } from "@/components/buy-score";
import { ListingPanel, type DraftView } from "@/components/listing-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { FxReviewBanner } from "@/components/fx-review-banner";
import { PLATFORM_LABEL, STATUS_LABEL, fxReviewStatus, type Platform, type ProductRow, type SettingsBundle } from "@/lib/types";
import { cn, intFmt, pctFmt, usd, yen } from "@/lib/utils";

const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric },
});
const helper = createColumnHelper<typeof features, ProductRow>();

const num = "text-right font-mono tabular-nums";

const columns = helper.columns([
  helper.accessor((r) => r.title, {
    id: "title",
    header: "商品",
    sortFn: "alphanumeric",
    cell: ({ row }) => <ProductCell r={row.original} />,
  }),
  helper.accessor((r) => (r.buyScore.score === null ? undefined : r.buyScore.score * 1000 + r.buyScore.points), {
    id: "buyScore",
    header: "仕入れ判断",
    sortDescFirst: true,
    sortUndefined: "last",
    cell: ({ row }) => (
      <span onClick={(e) => e.stopPropagation()}>
        <BuyScoreBadge s={row.original.buyScore} size="sm" />
      </span>
    ),
  }),
  helper.accessor((r) => r.result.profitJpy ?? undefined, {
    id: "profit",
    header: "純利益",
    sortDescFirst: true,
    sortUndefined: "last",
    cell: ({ row }) => {
      const p = row.original.result.profitJpy;
      if (p === null) return <span className="text-muted-foreground" title="送料表の範囲外のため計算できません">—</span>;
      return <span className={cn("font-semibold", p >= 0 ? "text-positive" : "text-negative")}>{yen(p)}</span>;
    },
  }),
  helper.accessor((r) => r.ebay.sold30d ?? undefined, {
    id: "sold30d",
    header: "30日販売",
    sortDescFirst: true,
    sortUndefined: "last",
    cell: ({ row }) => (
      <span>
        {intFmt(row.original.ebay.sold30d)}
        {row.original.ebay.sold90d !== null && (
          <span className="ml-1 text-[10px] text-muted-foreground">/90日 {intFmt(row.original.ebay.sold90d)}</span>
        )}
      </span>
    ),
  }),
  helper.accessor((r) => (r.source.inStock ? 1 : 0), {
    id: "stock",
    header: "仕入れ在庫",
    sortDescFirst: true,
    cell: ({ row }) =>
      row.original.source.inStock ? <Badge tone="positive">在庫あり</Badge> : <Badge tone="negative">在庫切れ</Badge>,
  }),
  helper.accessor((r) => r.result.marginPct ?? undefined, {
    id: "margin",
    header: "利益率",
    sortDescFirst: true,
    sortUndefined: "last",
    cell: ({ getValue }) => pctFmt(getValue()),
  }),
  helper.accessor((r) => r.ebay.competitorCount ?? undefined, {
    id: "competitors",
    header: "競合数",
    sortUndefined: "last",
    cell: ({ row }) => {
      const c = row.original.ebay.competitorCount;
      return <span className={cn(c !== null && c >= 20 && "text-negative")}>{intFmt(c)}</span>;
    },
  }),
  helper.accessor((r) => r.result.roiPct ?? undefined, {
    id: "roi",
    header: "ROI",
    sortDescFirst: true,
    sortUndefined: "last",
    cell: ({ getValue }) => pctFmt(getValue()),
  }),
  helper.accessor((r) => r.ebay.priceUsd, {
    id: "priceUsd",
    header: "eBay価格",
    sortDescFirst: true,
    cell: ({ getValue }) => usd(getValue()),
  }),
  helper.accessor((r) => r.source.priceJpy, {
    id: "sourcePrice",
    header: "仕入れ価格",
    cell: ({ getValue }) => yen(getValue()),
  }),
]);

const NUMERIC = new Set(["profit", "sold30d", "margin", "competitors", "roi", "priceUsd", "sourcePrice"]);

function ProductCell({ r }: { r: ProductRow }) {
  return (
    <div className="flex min-w-[280px] items-center gap-3">
      <div className="flex shrink-0 gap-1">
        <Thumb src={r.ebay.imageUrl} label="eBay" />
        <Thumb src={r.imageUrl} label="JP" />
      </div>
      <div className="min-w-0">
        <div className="truncate font-medium" title={r.title}>
          {r.title}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1">
          <Badge tone="accent">{PLATFORM_LABEL[r.source.platform]}</Badge>
          <Badge>{r.condition === "new" ? "新品" : "中古"}</Badge>
          <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
          {r.isTarget && <Badge tone="positive">狙い目</Badge>}
          {r.result.shippingOutOfRange && <Badge tone="warning">送料表外</Badge>}
          {r.source.taxTreatment === "none" && <Badge>インボイスなし</Badge>}
        </div>
      </div>
    </div>
  );
}

const STATUS_TONE: Record<ProductStatus, "positive" | "warning" | "neutral" | "negative" | "accent"> = {
  candidate: "neutral",
  verified: "accent",
  profit_ok: "positive",
  listed: "warning",
  sold: "warning",
  awaiting_purchase: "warning",
  purchased: "accent",
  received: "accent",
  shipped: "neutral",
  excluded: "negative",
};

function Thumb({ src, label }: { src: string | null; label: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={label} className="size-10 rounded-md border object-cover" referrerPolicy="no-referrer" />
  ) : (
    <div className="grid size-10 place-items-center rounded-md border bg-muted text-[9px] text-muted-foreground">{label}</div>
  );
}

type Filters = {
  q: string;
  condition: "" | "new" | "used";
  platform: "" | Platform;
  status: "" | ProductStatus;
  targetOnly: boolean;
  inStockOnly: boolean;
  minProfit: string;
  minSold30: string;
  maxCompetitors: string;
  minSource: string;
  maxSource: string;
};
const EMPTY: Filters = {
  q: "",
  condition: "",
  platform: "",
  status: "",
  targetOnly: false,
  inStockOnly: false,
  minProfit: "",
  minSold30: "",
  maxCompetitors: "",
  minSource: "",
  maxSource: "",
};

export function ResearchView({
  bundle,
  rows,
  pipeline,
  drafts,
  sellSetup,
}: {
  bundle: SettingsBundle;
  rows: ProductRow[];
  pipeline: Record<number, ProductPipelineInfo>;
  drafts: Record<number, DraftView>;
  sellSetup: string[];
}) {
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [sorting, setSorting] = useState<SortingState>([{ id: "profit", desc: true }]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [pending, start] = useTransition();

  const filtered = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    const n = (v: string) => (v.trim() === "" ? null : Number(v));
    const minProfit = n(filters.minProfit);
    const minSold = n(filters.minSold30);
    const maxComp = n(filters.maxCompetitors);
    const minSrc = n(filters.minSource);
    const maxSrc = n(filters.maxSource);
    return rows.filter(
      (r) =>
        (!q || r.title.toLowerCase().includes(q) || (r.memo ?? "").toLowerCase().includes(q)) &&
        (!filters.condition || r.condition === filters.condition) &&
        (!filters.platform || r.source.platform === filters.platform) &&
        (filters.status ? r.status === filters.status : r.status !== "excluded") &&
        (!filters.targetOnly || r.isTarget) &&
        (!filters.inStockOnly || r.source.inStock) &&
        (minProfit === null || (r.result.profitJpy !== null && r.result.profitJpy >= minProfit)) &&
        (minSold === null || (r.ebay.sold30d ?? 0) >= minSold) &&
        (maxComp === null || (r.ebay.competitorCount ?? 0) <= maxComp) &&
        (minSrc === null || r.source.priceJpy >= minSrc) &&
        (maxSrc === null || r.source.priceJpy <= maxSrc),
    );
  }, [rows, filters]);

  const table = useTable({
    features,
    columns,
    data: filtered,
    state: { sorting },
    onSortingChange: setSorting,
    enableMultiSort: true,
    isMultiSortEvent: (e) => (e as MouseEvent).shiftKey,
    getRowId: (r) => String(r.id),
  });

  const selected = rows.find((r) => r.id === selectedId) ?? null;
  const active = rows.filter((r) => r.status !== "excluded");
  const kpi = {
    avgMargin: (() => {
      const m = active.map((r) => r.result.marginPct).filter((v): v is number => v !== null);
      return m.length ? m.reduce((a, v) => a + v, 0) / m.length : null;
    })(),
    targets: active.filter((r) => r.isTarget).length,
    listed: rows.filter((r) => r.status === "listed").length,
    fx: bundle.settings.fxRate,
  };
  const fx = fxReviewStatus(bundle.settings);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters((f) => ({ ...f, [k]: v }));
  const filterCount = Object.entries(filters).filter(([k, v]) => v !== EMPTY[k as keyof Filters]).length;

  return (
    <>
      <PageHeader
        title="保存した商品"
        description="列見出しクリックで並べ替え（Shift+クリックで複数条件）"
        action={
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="size-3.5" />
            商品を追加
          </Button>
        }
      />
      <div className="flex flex-col gap-5 p-6">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="平均利益率" value={pctFmt(kpi.avgMargin)} sub="除外・送料表外を除く平均" />
          <Kpi
            label="狙い目候補"
            value={`${kpi.targets} 件`}
            sub={`在庫あり・純利益 ${yen(bundle.settings.targetMinProfit)}以上・利益率 ${bundle.settings.targetMinMargin}%以上`}
            tone="positive"
          />
          <Kpi label="監視中（出品中）" value={`${kpi.listed} 件`} sub="自動監視はフェーズ4で追加" />
          <Kpi
            label="計算用レート（固定）"
            value={`¥${kpi.fx.toFixed(2)}`}
            sub={`実勢 ¥${bundle.settings.marketRate.toFixed(2)}・マージン ${(bundle.settings.marketRate - kpi.fx).toFixed(2)}円`}
            tone={fx.needed ? "warning" : undefined}
          />
        </div>
        {fx.needed && <FxReviewBanner reasons={fx.reasons} link />}

        <PipelineCard rows={rows} settings={bundle.settings} onPick={(st) => set("status", st)} />

        <Card className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={filters.q}
                onChange={(e) => set("q", e.target.value)}
                placeholder="商品名・メモで検索"
                className="pl-8"
              />
            </div>
            <Select className="w-auto" value={filters.condition} onChange={(e) => set("condition", e.target.value as Filters["condition"])}>
              <option value="">新品・中古</option>
              <option value="new">新品</option>
              <option value="used">中古</option>
            </Select>
            <Select className="w-auto" value={filters.platform} onChange={(e) => set("platform", e.target.value as Filters["platform"])}>
              <option value="">全仕入れ先</option>
              {Object.entries(PLATFORM_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
            <Select className="w-auto" value={filters.status} onChange={(e) => set("status", e.target.value as Filters["status"])}>
              <option value="">除外以外すべて</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}のみ
                </option>
              ))}
            </Select>
            <Toggle checked={filters.targetOnly} onChange={(v) => set("targetOnly", v)} label="狙い目のみ" />
            <Toggle checked={filters.inStockOnly} onChange={(v) => set("inStockOnly", v)} label="在庫ありのみ" />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <RangeInput label="純利益 ≥" value={filters.minProfit} onChange={(v) => set("minProfit", v)} unit="円" />
            <RangeInput label="30日販売 ≥" value={filters.minSold30} onChange={(v) => set("minSold30", v)} unit="個" />
            <RangeInput label="競合 ≤" value={filters.maxCompetitors} onChange={(v) => set("maxCompetitors", v)} unit="件" />
            <RangeInput label="仕入れ" value={filters.minSource} onChange={(v) => set("minSource", v)} unit="円〜" />
            <RangeInput label="" value={filters.maxSource} onChange={(v) => set("maxSource", v)} unit="円" />
            {filterCount > 0 && (
              <button className="ml-auto text-accent hover:underline" onClick={() => setFilters(EMPTY)}>
                条件をクリア（{filterCount}）
              </button>
            )}
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40">
                {table.getHeaderGroups().map((group) => (
                  <tr key={group.id}>
                    {group.headers.map((header) => {
                      const sorted = header.column.getIsSorted();
                      const idx = header.column.getSortIndex();
                      return (
                        <th
                          key={header.id}
                          className={cn(
                            "px-3 py-2.5 text-[11px] font-medium whitespace-nowrap text-muted-foreground select-none",
                            NUMERIC.has(header.column.id) ? "text-right" : "text-left",
                          )}
                        >
                          <button
                            onClick={header.column.getToggleSortingHandler()}
                            className={cn("inline-flex items-center gap-1 hover:text-foreground", sorted && "text-foreground")}
                          >
                            <table.FlexRender header={header} />
                            {sorted === "asc" ? (
                              <ArrowUp className="size-3" />
                            ) : sorted === "desc" ? (
                              <ArrowDown className="size-3" />
                            ) : (
                              <ArrowUpDown className="size-3 opacity-30" />
                            )}
                            {sorting.length > 1 && idx >= 0 && <span className="text-[9px]">{idx + 1}</span>}
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody className="divide-y">
                {table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setSelectedId(row.original.id)}
                    className={cn(
                      "cursor-pointer transition hover:bg-muted/50",
                      row.original.isTarget && "bg-positive/[0.04]",
                      (row.original.result.profitJpy ?? 0) < 0 && "bg-negative/[0.03]",
                    )}
                  >
                    {row.getAllCells().map((cell) => (
                      <td
                        key={cell.id}
                        className={cn("px-3 py-2.5 whitespace-nowrap", NUMERIC.has(cell.column.id) && num)}
                      >
                        <table.FlexRender cell={cell} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filtered.length === 0 && (
            <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
              <p className="text-sm font-medium">{rows.length === 0 ? "まだ商品がありません" : "条件に合う商品がありません"}</p>
              <p className="text-xs text-muted-foreground">
                {rows.length === 0 ? (
                  <>
                    「商品を追加」か{" "}
                    <Link href="/simulator" className="text-accent underline">
                      利益シミュレーター
                    </Link>{" "}
                    から登録してください。
                  </>
                ) : (
                  "絞り込み条件をゆるめてみてください。"
                )}
              </p>
            </div>
          )}
          <div className="border-t px-4 py-2 text-[11px] text-muted-foreground">
            {filtered.length} / {rows.length} 件を表示
          </div>
        </Card>
      </div>

      <Sheet open={creating} onOpenChange={setCreating} title="商品を追加" description="入力すると利益がその場で計算されます">
        <div className="p-6">
          {creating && (
            <ProductForm bundle={bundle} initial={emptyForm(bundle)} submitLabel="追加" onSaved={() => setCreating(false)} />
          )}
        </div>
      </Sheet>

      <Sheet
        open={selected !== null}
        onOpenChange={(o) => !o && setSelectedId(null)}
        title={selected?.title ?? ""}
        description={selected ? `${PLATFORM_LABEL[selected.source.platform]} → eBay ・ 最終更新 ${new Date(selected.updatedAt).toLocaleString("ja-JP")}` : undefined}
      >
        {selected && (
          <div className="flex flex-col gap-5 p-6">
            <div className="grid grid-cols-2 gap-3">
              <SideBySide label="eBay" img={selected.ebay.imageUrl} url={selected.ebay.url} price={usd(selected.ebay.priceUsd)} />
              <SideBySide
                label={PLATFORM_LABEL[selected.source.platform]}
                img={selected.imageUrl}
                url={selected.source.url}
                price={yen(selected.source.priceJpy)}
              />
            </div>
            <section className="rounded-lg border p-4 text-xs">
              <BuyScoreDetail s={selected.buyScore} />
            </section>
            <div className="grid grid-cols-3 gap-3 text-xs">
              <Mini label="30日販売" value={intFmt(selected.ebay.sold30d)} />
              <Mini label="90日販売" value={intFmt(selected.ebay.sold90d)} />
              <Mini label="競合出品数" value={intFmt(selected.ebay.competitorCount)} />
            </div>
            <p className="rounded-lg border border-dashed px-4 py-3 text-xs text-muted-foreground">
              競合セラーの一覧はフェーズ3（eBay API 連携）で表示されます。
            </p>
            <PipelinePanel r={selected} info={pipeline[selected.id]} />
            <ListingPanel r={selected} draft={drafts[selected.id]} setupProblems={sellSetup} />
            <ProductForm key={selected.id} bundle={bundle} initial={formFromRow(selected, bundle)} submitLabel="変更を保存" />
            <div className="flex justify-start border-t pt-4">
              <Button
                variant="ghost"
                size="sm"
                className="text-negative"
                disabled={pending}
                onClick={() => {
                  if (!window.confirm(`「${selected.title}」を削除しますか？`)) return;
                  start(async () => {
                    await deleteProduct(selected.id);
                    setSelectedId(null);
                  });
                }}
              >
                <Trash2 className="size-3.5" />
                この商品を削除
              </Button>
            </div>
          </div>
        )}
      </Sheet>
    </>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: "positive" | "warning" }) {
  return (
    <Card className="px-4 py-3.5">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className={cn("mt-1 font-mono text-2xl font-semibold tabular-nums", tone === "positive" && "text-positive", tone === "warning" && "text-warning")}>{value}</div>
      <div className="mt-1 truncate text-[11px] text-muted-foreground">{sub}</div>
    </Card>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      onClick={() => onChange(!checked)}
      className={cn(
        "h-9 rounded-md border px-3 text-sm transition",
        checked ? "border-accent bg-accent/10 text-accent" : "bg-card text-muted-foreground hover:bg-muted",
      )}
      aria-pressed={checked}
    >
      {label}
    </button>
  );
}

function RangeInput({ label, value, onChange, unit }: { label: string; value: string; onChange: (v: string) => void; unit: string }) {
  return (
    <label className="flex items-center gap-1.5">
      {label && <span>{label}</span>}
      <Input type="number" value={value} onChange={(e) => onChange(e.target.value)} className="h-8 w-24 text-xs" />
      <span>{unit}</span>
    </label>
  );
}

function SideBySide({ label, img, url, price }: { label: string; img: string | null; url: string | null; price: string }) {
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      {img ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={img} alt={label} className="aspect-[4/3] w-full object-cover" referrerPolicy="no-referrer" />
      ) : (
        <div className="grid h-24 place-items-center bg-muted text-xs text-muted-foreground">画像なし</div>
      )}
      <div className="flex items-center justify-between px-3 py-2 text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono font-semibold tabular-nums">{price}</span>
      </div>
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1 border-t px-3 py-2 text-xs text-accent hover:underline"
        >
          <ExternalLink className="size-3" />
          ページを開く
        </a>
      )}
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-card px-3 py-2">
      <div className="text-[10px] text-muted-foreground">{label}</div>
      <div className="font-mono text-base font-semibold tabular-nums">{value}</div>
    </div>
  );
}

type Summary = StepSummary & { trigger?: string };

function summaryText(s: Summary) {
  const parts = [
    s.verified && `検証済へ ${s.verified}件`,
    s.excluded && `別商品で除外 ${s.excluded}件`,
    s.profitOk && `利益OK ${s.profitOk}件`,
    s.profitNg && `基準未満 ${s.profitNg}件`,
    s.needsReview && `確認待ち ${s.needsReview}件`,
    s.aiChecked && `AI 確認 ${s.aiChecked}件`,
  ].filter(Boolean);
  return parts.length ? parts.join("・") : "進める商品はありませんでした";
}

/** 「候補 → 検証済 → 利益OK → …」の件数と、今すぐ実行ボタン */
function PipelineCard({
  rows,
  settings,
  onPick,
}: {
  rows: ProductRow[];
  settings: SettingsBundle["settings"];
  onPick: (s: ProductStatus) => void;
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ text: string; errors: string[] } | null>(null);
  const count = (s: ProductStatus) => rows.filter((r) => r.status === s).length;
  const last = (() => {
    try {
      return settings.pipelineLastSummary ? (JSON.parse(settings.pipelineLastSummary) as Summary) : null;
    } catch {
      return null;
    }
  })();
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-medium">商品の流れ</div>
          <div className="text-[11px] text-muted-foreground">
            候補 → 検証済 → 利益OK までは自動で進みます。出品と購入は必ずあなたが押します
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/settings#pipeline" className="text-[11px] text-accent hover:underline">
            {settings.pipelineAuto ? `自動実行：${settings.pipelineIntervalMin}分ごと` : "自動実行：オフ"}
          </Link>
          <Button
            size="sm"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await runPipelineNow();
                setResult(r.error ? { text: r.error, errors: [] } : { text: summaryText(r.summary!), errors: r.summary!.errors });
              })
            }
          >
            <Play className="size-3.5" />
            {pending ? "実行中…" : "検証と利益計算を今すぐ実行"}
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {STATUS_FLOW.map((st, i) => (
          <Fragment key={st}>
            {i > 0 && <ChevronRight className="size-3 text-muted-foreground" />}
            <button
              onClick={() => onPick(st)}
              title={STATUS_OWNER[st] ? `担当：${STATUS_OWNER[st]}` : "この段階はこれから作ります"}
              className={cn(
                "rounded-md border px-2 py-1 text-xs transition hover:bg-muted",
                i > 2 && count(st) === 0 && "opacity-50",
              )}
            >
              {STATUS_LABEL[st]} <span className="font-mono font-semibold tabular-nums">{count(st)}</span>
            </button>
          </Fragment>
        ))}
      </div>
      {(result || last) && (
        <div className="text-[11px] text-muted-foreground">
          {result ? (
            <>今回の結果：{result.text}</>
          ) : (
            last &&
            settings.pipelineLastRunAt && (
              <>
                前回（{new Date(settings.pipelineLastRunAt).toLocaleString("ja-JP")}・{last.trigger === "auto" ? "自動" : "手動"}）：
                {summaryText(last)}
              </>
            )
          )}
          {(result?.errors ?? last?.errors ?? []).map((e) => (
            <div key={e} className="text-warning">
              ⚠ {e}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

const VERDICT_LABEL = { same: "同じ商品", different: "別の商品", unsure: "判断できず" } as const;
const METHOD_LABEL = { jan: "JAN一致", ai: "AI 調査員", manual: "人の確認" } as const;

/** 商品の詳細：検証・利益計算の結果と、状態の履歴 */
function PipelinePanel({ r, info }: { r: ProductRow; info: ProductPipelineInfo | undefined }) {
  const [pending, start] = useTransition();
  const v = info?.verifications[0];
  const pc = info?.profitChecks[0];
  const canVerify = r.status === "candidate" || r.status === "excluded" || r.status === "verified" || r.status === "profit_ok";
  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-card p-4 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-medium">状態：{STATUS_LABEL[r.status]}</span>
        {STATUS_OWNER[r.status] && <span className="text-muted-foreground">次の担当：{STATUS_OWNER[r.status]}</span>}
      </div>
      <div>
        <div className="text-[10px] text-muted-foreground">同じ商品か（検証）</div>
        {v ? (
          <div className="mt-0.5">
            <Badge tone={v.verdict === "same" ? "positive" : v.verdict === "different" ? "negative" : "warning"}>
              {VERDICT_LABEL[v.verdict]}
            </Badge>{" "}
            <span className="text-muted-foreground">（{METHOD_LABEL[v.method]}）</span> {v.reason}
          </div>
        ) : (
          <div className="mt-0.5 text-muted-foreground">
            まだ確認していません。JAN コードで一致しない商品は、AI（設定でオン）かあなたの確認が必要です
          </div>
        )}
        {canVerify && (
          <div className="mt-2 flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => start(() => verifyProductManually(r.id, "same"))}
            >
              同じ商品です
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => start(() => verifyProductManually(r.id, "different"))}
            >
              別の商品（除外）
            </Button>
          </div>
        )}
      </div>
      <div>
        <div className="text-[10px] text-muted-foreground">利益の判定（最新）</div>
        {pc ? (
          <div className="mt-0.5">
            <Badge tone={pc.passed ? "positive" : "warning"}>{pc.passed ? "基準クリア" : "基準未満"}</Badge> {pc.reason}
            <span className="ml-1 text-muted-foreground">
              （レート ¥{pc.fxRate.toFixed(2)}・{new Date(pc.createdAt).toLocaleString("ja-JP")}）
            </span>
          </div>
        ) : (
          <div className="mt-0.5 text-muted-foreground">検証済になると計算します</div>
        )}
      </div>
      {!!info?.history.length && (
        <details>
          <summary className="cursor-pointer text-[10px] text-muted-foreground">状態の履歴</summary>
          <ul className="mt-1 flex flex-col gap-0.5">
            {info.history.map((h, i) => (
              <li key={i} className="text-muted-foreground">
                {new Date(h.createdAt).toLocaleString("ja-JP")}　
                {h.fromStatus ? `${STATUS_LABEL[h.fromStatus as ProductStatus] ?? h.fromStatus} → ` : ""}
                {STATUS_LABEL[h.toStatus as ProductStatus] ?? h.toStatus}（{ACTOR_LABEL[h.actor as StatusActor] ?? h.actor}）
                {h.note ? `：${h.note}` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
