import { ArrowDown } from "lucide-react";
import { cn, usd, yen } from "@/lib/utils";

export type FlowLine = { label: string; value: number; note?: string };

/** お金の流れ 5 ステップ（お客さま → eBay → Payoneer → 銀行 → 利益）の表示用データ */
export type Flow = {
  customer: FlowLine[];
  ebay: FlowLine[];
  payoutUsd: number;
  bank: FlowLine[];
  bankJpy: number;
  costs: FlowLine[];
  refunds: FlowLine[];
  profitJpy: number | null;
  marginPct: number | null;
  rateNote?: string;
  warning?: string;
};

export function MoneyFlow({ flow }: { flow: Flow }) {
  const customerTotal = flow.customer.reduce((a, l) => a + l.value, 0);
  const positive = (flow.profitJpy ?? 0) >= 0;
  return (
    <ol className="space-y-1.5 text-xs">
      <Step n="01" title="お客さまが払う" sub="商品代＋送料＋税" total={usd(customerTotal)}>
        {flow.customer.map((l) => (
          <Line key={l.label} l={l} fmt={usd} />
        ))}
      </Step>
      <Arrow />
      <Step n="02" title="eBay で引かれる" sub="税を除いて、手数料などを引く">
        {flow.ebay.map((l) => (
          <Line key={l.label} l={l} fmt={usd} minus />
        ))}
      </Step>
      <Arrow />
      <Step n="03" title="Payoneer へ" sub="残ったお金がドルで入る（eBay → Payoneer の送金は無料）" total={usd(flow.payoutUsd)} />
      <Arrow />
      <Step n="04" title="日本の銀行へ" sub={flow.rateNote ?? "出金するときに円に換える"} total={yen(flow.bankJpy)}>
        {flow.bank.map((l) => (
          <Line key={l.label} l={l} fmt={yen} minus={l.value < 0} abs />
        ))}
      </Step>
      <Arrow />
      <Step
        n="05"
        title="利益を確認"
        sub="銀行に入った額 − 仕入れ − 送料 − そのほかの費用"
        total={yen(flow.profitJpy)}
        tone={flow.profitJpy === null ? undefined : positive ? "positive" : "negative"}
        highlight
      >
        <Line l={{ label: "銀行に入った額", value: flow.bankJpy }} fmt={yen} />
        {flow.costs.map((l) => (
          <Line key={l.label} l={l} fmt={yen} minus />
        ))}
        {flow.refunds.map((l) => (
          <Line key={l.label} l={l} fmt={yen} plus />
        ))}
        {flow.marginPct !== null && (
          <li className="flex justify-between pt-1 text-muted-foreground">
            <span>利益率（純利益 ÷ 商品代＋送料）</span>
            <span className="font-mono tabular-nums">{flow.marginPct.toFixed(1)}%</span>
          </li>
        )}
      </Step>
      {flow.warning && <p className="rounded-md bg-warning/10 px-3 py-2 text-warning">{flow.warning}</p>}
    </ol>
  );
}

function Arrow() {
  return (
    <li aria-hidden className="flex justify-center text-muted-foreground/60">
      <ArrowDown className="size-3.5" />
    </li>
  );
}

function Step({
  n,
  title,
  sub,
  total,
  tone,
  highlight,
  children,
}: {
  n: string;
  title: string;
  sub: string;
  total?: string;
  tone?: "positive" | "negative";
  highlight?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <li className={cn("rounded-lg border bg-card", highlight && "border-accent/40")}>
      <div className="flex items-start gap-3 px-3.5 py-2.5">
        <span className="mt-0.5 font-mono text-[10px] font-semibold text-accent">{n}</span>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium">{title}</div>
          <div className="text-[11px] text-muted-foreground">{sub}</div>
        </div>
        {total && (
          <span
            className={cn(
              "font-mono text-sm font-semibold tabular-nums",
              tone === "positive" && "text-positive",
              tone === "negative" && "text-negative",
            )}
          >
            {total}
          </span>
        )}
      </div>
      {children && <ul className="space-y-1 border-t px-3.5 py-2 pl-10">{children}</ul>}
    </li>
  );
}

function Line({
  l,
  fmt,
  minus,
  plus,
  abs,
}: {
  l: FlowLine;
  fmt: (n: number) => string;
  minus?: boolean;
  plus?: boolean;
  abs?: boolean;
}) {
  const v = abs ? Math.abs(l.value) : l.value;
  return (
    <li className="flex items-baseline justify-between gap-3">
      <span>
        {l.label}
        {l.note && <span className="ml-1.5 text-[10px] text-muted-foreground">{l.note}</span>}
      </span>
      <span
        className={cn(
          "shrink-0 font-mono tabular-nums",
          minus && "text-muted-foreground",
          plus && "text-positive",
        )}
      >
        {minus ? "−" : plus ? "+" : ""}
        {fmt(v)}
      </span>
    </li>
  );
}
