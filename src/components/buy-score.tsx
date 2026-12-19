"use client";

import { useState } from "react";
import { Popover } from "radix-ui";
import { Gauge, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { SCORE_GUIDE, guideFor, type BuyScore, type SoldData } from "@/lib/buy-score";
import { cn, usd, yen } from "@/lib/utils";

const TONE: Record<BuyScore["tone"], string> = {
  positive: "bg-positive text-white",
  accent: "bg-accent text-accent-foreground",
  warning: "bg-warning text-white",
  negative: "bg-negative text-white",
  muted: "bg-muted text-muted-foreground",
};
const BAR: Record<BuyScore["tone"], string> = {
  positive: "bg-positive",
  accent: "bg-accent",
  warning: "bg-warning",
  negative: "bg-negative",
  muted: "bg-muted-foreground",
};

/** 「仕入れ判断 72点」のバッジ。押すと内訳が開く */
export function BuyScoreBadge({ s, size = "md", className }: { s: BuyScore; size?: "sm" | "md"; className?: string }) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={cn("group inline-flex items-center gap-1.5 rounded-md text-left", className)}
          title="仕入れ判断の内訳を見る"
        >
          <span
            className={cn(
              "inline-flex items-baseline justify-center rounded-md font-mono font-bold tabular-nums",
              size === "sm" ? "min-w-10 px-1.5 py-0.5 text-sm" : "min-w-12 px-2 py-1 text-lg",
              TONE[s.tone],
            )}
          >
            {s.score === null ? "—" : s.points}
            <span className="text-[10px] font-medium opacity-80">点</span>
          </span>
          <span className="flex flex-col leading-tight">
            <span className="text-[10px] text-muted-foreground">仕入れ判断（100点満点）</span>
            <span className="text-[11px] font-medium whitespace-nowrap group-hover:underline">{s.label}</span>
          </span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 max-h-[var(--radix-popover-content-available-height)] w-[400px] overflow-y-auto rounded-lg border bg-background p-4 text-xs shadow-xl outline-none"
        >
          <BuyScoreDetail s={s} />
          <Popover.Arrow className="fill-border" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function BuyScoreDetail({ s }: { s: BuyScore }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Gauge className="size-4 text-muted-foreground" />
        <span className="flex-1 text-sm font-semibold">
          仕入れ判断 {s.score === null ? "—" : s.points} / 100 点（{s.label}）
        </span>
        {s.rawPoints > s.points && (
          <span className="font-mono text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">上限前 {s.rawPoints} 点</span>
        )}
      </div>
      {s.caps.length > 0 && (
        <ul className="flex flex-col gap-1">
          {s.caps.map((c) => (
            <li key={c} className="flex items-start gap-1 text-warning">
              <TriangleAlert className="mt-px size-3 shrink-0" />
              {c}
            </li>
          ))}
        </ul>
      )}
      {s.parts.length > 0 && (
        <ul className="flex flex-col gap-2">
          {s.parts.map((p) => (
            <li key={p.key}>
              <div className="flex items-baseline justify-between">
                <span className="font-medium">{p.label}</span>
                <span className="font-mono tabular-nums">
                  {p.points} <span className="text-muted-foreground">/ {p.max}</span>
                </span>
              </div>
              <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-muted">
                <div className={cn("h-full rounded-full", BAR[s.tone])} style={{ width: `${(p.points / p.max) * 100}%` }} />
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">{p.note}</div>
            </li>
          ))}
        </ul>
      )}
      <ScoreGuide points={s.score === null ? null : s.points} />
      {s.expectedProfitJpy !== null && (
        <p className="border-t pt-2 text-[11px] text-muted-foreground">
          売れたらすぐ発注する前提で、eBay 手数料・広告・国際送料・Payoneer・梱包・関税を引き、消費税の還付を足した純利益{" "}
          <span className={cn("font-mono font-semibold", s.expectedProfitJpy >= 0 ? "text-positive" : "text-negative")}>
            {yen(s.expectedProfitJpy)}
          </span>
          {s.expectedPriceUsd !== null && <>（販売価格 {usd(s.expectedPriceUsd)}・送料込み）</>}で判断しています。
        </p>
      )}
    </div>
  );
}

const PERIODS = [30, 90, 180, 365];

/** Product Research（旧 Terapeak）の数字を入れる欄 */
export function SoldDataForm({
  initial,
  defaultCondition,
  onSubmit,
  onClear,
}: {
  initial: SoldData | null;
  defaultCondition: "new" | "used" | "any";
  onSubmit: (d: SoldData) => void;
  onClear?: () => void;
}) {
  const manual = initial?.source === "manual" ? initial : null;
  const [period, setPeriod] = useState(String(manual?.periodDays ?? 180));
  const [count, setCount] = useState(manual ? String(manual.soldCount) : "");
  const [avg, setAvg] = useState(manual?.avgPriceUsd != null ? String(manual.avgPriceUsd) : "");
  const [ship, setShip] = useState(manual?.avgShippingUsd != null ? String(manual.avgShippingUsd) : "");
  const [active, setActive] = useState(manual?.activeCount != null ? String(manual.activeCount) : "");
  const [cond, setCond] = useState<SoldData["condition"]>(manual?.condition ?? defaultCondition);
  const num = (v: string) => (v.trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  const ok = num(count) !== null && num(count)! >= 0;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok) return;
        onSubmit({
          periodDays: Number(period),
          soldCount: num(count)!,
          avgPriceUsd: num(avg),
          avgShippingUsd: num(ship),
          condition: cond,
          activeCount: num(active),
          source: "manual",
        });
      }}
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Field label="期間" hint="画面上の日付の範囲">
          <Select value={period} onChange={(e) => setPeriod(e.target.value)}>
            {PERIODS.map((d) => (
              <option key={d} value={d}>
                {d === 30 ? "30日" : d === 90 ? "90日" : d === 180 ? "6か月" : "1年"}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="売れた数（合計）" hint="表の「販売数合計」の合計">
          <Input type="number" min={0} value={count} onChange={(e) => setCount(e.target.value)} placeholder="例: 7" />
        </Field>
        <Field label="状態フィルター" hint="New だけ／Used だけ">
          <Select value={cond} onChange={(e) => setCond(e.target.value as SoldData["condition"])}>
            <option value="new">新品（New）</option>
            <option value="used">中古（Used）</option>
            <option value="any">指定なし</option>
          </Select>
        </Field>
        <Field label="平均販売価格（USD）">
          <Input type="number" step="0.01" value={avg} onChange={(e) => setAvg(e.target.value)} placeholder="例: 656.92" />
        </Field>
        <Field label="平均送料（USD）">
          <Input type="number" step="0.01" value={ship} onChange={(e) => setShip(e.target.value)} placeholder="例: 57.16" />
        </Field>
        <Field label="出品中の数（任意）" hint="「販売中」タブの件数">
          <Input type="number" min={0} value={active} onChange={(e) => setActive(e.target.value)} placeholder="例: 12" />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!ok}>
          この数字で判断する
        </Button>
        {initial && onClear && (
          <Button type="button" size="sm" variant="ghost" onClick={onClear}>
            入れた数字を消す
          </Button>
        )}
      </div>
    </form>
  );
}

/** 何点以上なら出品するかの目安（今の点数の段に印をつける） */
export function ScoreGuide({ points }: { points: number | null }) {
  const now = points === null ? null : guideFor(points);
  return (
    <div className="flex flex-col gap-1 rounded-md bg-muted/50 p-2">
      <div className="text-[11px] font-medium">出品の目安：70点以上で出品OK</div>
      <ul className="grid gap-0.5">
        {SCORE_GUIDE.map((g, i) => {
          const max = i === 0 ? 100 : SCORE_GUIDE[i - 1].min - 1;
          return (
            <li
              key={g.min}
              className={cn(
                "flex items-baseline gap-2 rounded px-1 text-[11px]",
                now === g ? "bg-background font-semibold shadow-sm" : "text-muted-foreground",
              )}
            >
              <span className={cn("size-2 shrink-0 self-center rounded-full", BAR[g.tone])} />
              <span className="w-14 shrink-0 font-mono tabular-nums">
                {g.min}〜{max}
              </span>
              <span className="w-16 shrink-0">{g.label}</span>
              <span className="font-normal">{g.note}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
