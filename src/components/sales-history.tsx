"use client";

import { useState, useTransition } from "react";
import { ExternalLink, History, Info, Loader2 } from "lucide-react";
import { getSalesHistory } from "@/app/actions";
import { Badge } from "@/components/ui/badge";
import { Sheet } from "@/components/ui/sheet";
import type { SalesHistory } from "@/lib/sales-history";
import { dateWithAgo, productResearchUrl, salesPace, soldSearchUrl, summarizeSales } from "@/lib/sales-history";
import { cn, usd, yen } from "@/lib/utils";
import { BuyScoreDetail, SoldDataForm } from "@/components/buy-score";
import type { BuyScore, SoldData } from "@/lib/buy-score";

type Props = {
  /** 国内の商品名（パネルの見出し） */
  title: string;
  /** eBay で探す語（JAN・型番・キーワード） */
  query: string;
  /** 照合した eBay の出品 ID（最大5件） */
  itemIds: string[];
  condition: "new" | "used" | "any";
  fxRate: number;
  /** いま利益計算に使っている eBay 価格（送料込み USD） */
  basisUsd: number | null;
  className?: string;
  /** 仕入れ判断に使っている売れた実績と、その結果 */
  sold?: SoldData | null;
  onSold?: (d: SoldData | null) => void;
  score?: BuyScore | null;
};

/** 「過去の販売実績」ボタン。押すと右からパネルが開き、eBay で売れた実績を表示する */
export function SalesHistoryButton(props: Props) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<SalesHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const load = () =>
    start(async () => {
      setError(null);
      const res = await getSalesHistory({ query: props.query, itemIds: props.itemIds, condition: props.condition });
      if ("error" in res) setError(res.error);
      else {
        setData(res);
        // eBay の承認が出ていれば、手入力がないときは直近90日の実績で自動的に判断する
        const ins = res.insights;
        if (ins.status === "ok" && props.onSold && props.sold?.source !== "manual") {
          const s = summarizeSales(ins.sales);
          props.onSold({
            periodDays: 90,
            soldCount: ins.total > ins.sales.length ? Math.max(s.sold, ins.total) : s.sold,
            avgPriceUsd: s.median,
            avgShippingUsd: null,
            condition: props.condition,
            activeCount: null,
            source: "api",
          });
        }
      }
    });

  return (
    <>
      <button
        type="button"
        className={cn("flex items-center gap-1 text-accent hover:underline", props.className)}
        onClick={() => {
          setOpen(true);
          if (!data && !pending) load();
        }}
      >
        <History className="size-3" />
        過去の販売実績
      </button>
      <Sheet open={open} onOpenChange={setOpen} title="eBay で過去に売れた実績" description={props.title}>
        <div className="flex flex-col gap-5 p-6 text-sm">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            eBay で探した語 <Badge>{props.query}</Badge>
            {props.basisUsd !== null && <span>／いまの計算に使っている価格 {usd(props.basisUsd)}（出品中・送料込み）</span>}
          </div>

          {props.score && (
            <section className="rounded-lg border p-4">
              <BuyScoreDetail s={props.score} />
            </section>
          )}

          {props.onSold && (
            <section className="flex flex-col gap-3 rounded-lg border border-accent/40 bg-accent/5 p-4">
              <div>
                <h3 className="text-sm font-semibold">Product Research の数字を入れて判断する</h3>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  下のリンクから Product Research を開き、状態フィルターで New（中古なら Used）を選んで「販売済み」タブの数字を入れてください。
                  平均販売価格が今の出品価格より安いときは、平均価格で売れた場合の純利益で判断します。
                </p>
              </div>
              <SoldDataForm
                key={props.sold?.source === "manual" ? "manual" : "empty"}
                initial={props.sold ?? null}
                defaultCondition={props.condition}
                onSubmit={(d) => props.onSold!(d)}
                onClear={() => props.onSold!(null)}
              />
              {props.sold?.source === "api" && (
                <p className="text-[11px] text-muted-foreground">いまは eBay の API で取れた直近90日の実績で判断しています。</p>
              )}
            </section>
          )}

          {pending && (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              eBay に問い合わせています…
            </div>
          )}
          {error && <p className="text-negative">{error}</p>}

          {data && <InsightsSection data={data} fxRate={props.fxRate} />}
          {data && <ItemsSection data={data} fxRate={props.fxRate} />}
          {data && data.errors.length > 0 && (
            <ul className="text-xs text-warning">
              {data.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}

          <section className="flex flex-col gap-2 rounded-lg border p-4">
            <h3 className="text-sm font-semibold">eBay の画面でくわしく見る</h3>
            <a
              href={productResearchUrl(props.query)}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 text-accent hover:underline"
            >
              <ExternalLink className="size-3.5" />
              Product Research（旧 Terapeak）で直近1年の売れた日・価格を見る
            </a>
            <p className="text-[11px] text-muted-foreground">
              eBay のセラーアカウントでログインすると無料で使えます。売れた日・価格・数が一覧で見られ、期間は最大3年まで変えられます。
            </p>
            <a
              href={soldSearchUrl(props.query, props.condition)}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 text-accent hover:underline"
            >
              <ExternalLink className="size-3.5" />
              eBay の検索で「売れたもの」を新しい順に見る（直近90日）
            </a>
          </section>
        </div>
      </Sheet>
    </>
  );
}

function InsightsSection({ data, fxRate }: { data: SalesHistory; fxRate: number }) {
  const ins = data.insights;
  if (ins.status === "not_approved")
    return (
      <section className="flex gap-2 rounded-lg border border-dashed p-4 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" />
        <div>
          <div className="font-medium text-foreground">売れた日・価格の一覧は、eBay の承認が出ると自動で表示されます</div>
          <p className="mt-1">
            eBay は「売れた履歴」を取り出す仕組み（Marketplace Insights API）を、申請して承認されたアプリにだけ開放しています。
            承認されると、ここに直近90日に売れた日と価格が並びます（設定の変更は不要です）。それまでは、下の「出品中の売れ行き」と
            Product Research のリンクで確認してください。
          </p>
        </div>
      </section>
    );
  if (ins.status === "error") return <p className="text-xs text-warning">売れた履歴：{ins.message}</p>;

  const s = summarizeSales(ins.sales);
  const toYen = (v: number | null) => (v === null || fxRate <= 0 ? null : v * fxRate);
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">直近90日に売れたもの（{ins.total.toLocaleString()} 件中 {ins.sales.length} 件を表示）</h3>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Mini label="売れた数" value={`${s.sold} 個`} sub={`うち30日以内 ${s.recent30} 個`} />
        <Mini label="価格の中央値" value={usd(s.median)} sub={`≒ ${yen(toYen(s.median))}`} />
        <Mini label="最安〜最高" value={s.min === null ? "—" : `${usd(s.min)}〜${usd(s.max)}`} />
        <Mini label="最後に売れた日" value={dateWithAgo(s.latest).split("（")[0]} sub={dateWithAgo(s.latest).match(/（(.+)）/)?.[1]} />
      </div>
      {ins.sales.length === 0 ? (
        <p className="text-xs text-muted-foreground">直近90日に売れたものは見つかりませんでした。</p>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">売れた日</th>
                <th className="px-3 py-2 text-left font-medium">商品</th>
                <th className="px-3 py-2 text-right font-medium whitespace-nowrap">価格（送料別）</th>
                <th className="px-3 py-2 text-right font-medium">数</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {ins.sales.map((x) => (
                <tr key={`${x.itemId}-${x.soldAt}`}>
                  <td className="px-3 py-2 whitespace-nowrap">{dateWithAgo(x.soldAt)}</td>
                  <td className="px-3 py-2">
                    <a href={x.url} target="_blank" rel="noreferrer" className="line-clamp-2 hover:text-accent hover:underline" title={x.title}>
                      {x.title}
                    </a>
                    {x.condition && <span className="text-[10px] text-muted-foreground">{x.condition}</span>}
                  </td>
                  <td className="px-3 py-2 text-right font-mono whitespace-nowrap tabular-nums">
                    {usd(x.priceUsd)}
                    <div className="text-[10px] text-muted-foreground">≒ {yen(toYen(x.priceUsd))}</div>
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{x.quantity ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ItemsSection({ data, fxRate }: { data: SalesHistory; fxRate: number }) {
  if (!data.items.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">いま出品中の同じ商品の売れ行き</h3>
      <p className="text-[11px] text-muted-foreground">
        eBay が公開している「この出品でこれまでに売れた数」と出品日です（eBay の推定値）。1点だけの出品などは売れた数が出ません。
      </p>
      <div className="flex flex-col gap-2">
        {data.items.map((it) => {
          const pace = salesPace(it);
          const total = it.priceUsd === null ? null : it.priceUsd + (it.shippingUsd ?? 0);
          return (
            <a
              key={it.itemId}
              href={it.url}
              target="_blank"
              rel="noreferrer"
              className="flex gap-3 rounded-lg border p-3 hover:border-accent"
              title={it.title}
            >
              {it.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={it.imageUrl} alt="" className="size-12 shrink-0 rounded-md border object-cover" referrerPolicy="no-referrer" />
              ) : (
                <div className="size-12 shrink-0 rounded-md border bg-muted" />
              )}
              <div className="min-w-0 flex-1">
                <div className="line-clamp-1 text-xs">{it.title}</div>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
                  <span>
                    <span className="text-muted-foreground">売れた数 </span>
                    <span className="font-mono font-semibold tabular-nums">{it.soldQuantity === null ? "不明" : `${it.soldQuantity} 個`}</span>
                  </span>
                  <span>
                    <span className="text-muted-foreground">出品日 </span>
                    {dateWithAgo(it.listedAt)}
                  </span>
                  {pace && (
                    <span>
                      <span className="text-muted-foreground">ペース </span>
                      <span className="font-mono tabular-nums">月 {pace.perMonth < 10 ? pace.perMonth.toFixed(1) : Math.round(pace.perMonth)} 個</span>
                    </span>
                  )}
                  <span>
                    <span className="text-muted-foreground">価格 </span>
                    <span className="font-mono tabular-nums">{usd(total)}</span>
                    {total !== null && fxRate > 0 && <span className="text-muted-foreground"> ≒ {yen(total * fxRate)}</span>}
                  </span>
                  {it.country && <span className="text-muted-foreground">発送元 {it.country}</span>}
                </div>
              </div>
            </a>
          );
        })}
      </div>
    </section>
  );
}

function Mini({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border px-3 py-2">
      <div className="text-[10px] text-muted-foreground">{label}</div>
      <div className="font-mono text-sm tabular-nums">{value}</div>
      {sub && <div className="text-[10px] text-muted-foreground">{sub}</div>}
    </div>
  );
}
