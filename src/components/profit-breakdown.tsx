import type { ProfitResult } from "@/lib/profit";
import { cn, pctFmt, usd, yen } from "@/lib/utils";

export function ProfitSummary({ r, target }: { r: ProfitResult; target?: boolean }) {
  const positive = (r.profitJpy ?? 0) >= 0;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Stat
        label="純利益"
        value={yen(r.profitJpy)}
        tone={positive ? "positive" : "negative"}
        badge={target ? "狙い目" : undefined}
      />
      <Stat label="利益率" value={pctFmt(r.marginPct)} tone={positive ? undefined : "negative"} />
      <Stat label="ROI" value={pctFmt(r.roiPct)} />
      <Stat label="損益分岐価格" value={usd(r.breakEvenPriceUsd)} />
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
  badge,
}: {
  label: string;
  value: string;
  tone?: "positive" | "negative";
  badge?: string;
}) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        {label}
        {badge && <span className="rounded bg-positive/12 px-1.5 text-[10px] font-medium text-positive">{badge}</span>}
      </div>
      <div
        className={cn(
          "mt-1 font-mono text-lg font-semibold tabular-nums",
          tone === "positive" && "text-positive",
          tone === "negative" && "text-negative",
        )}
      >
        {value}
      </div>
    </div>
  );
}

export function ProfitBreakdown({ r }: { r: ProfitResult }) {
  const rows: [string, number, string?][] = [
    ["仕入れ原価（仕入れ＋国内送料）", r.costOfGoodsJpy],
    ["落札手数料（FVF）", r.fvfJpy],
    ["固定費（注文ごと）", r.fixedFeeJpy],
    ["海外決済手数料", r.intlFeeJpy],
    ["広告費", r.adFeeJpy],
    ["Payoneer 手数料", r.payoneerFeeJpy],
    [
      "国際送料",
      r.intlShippingJpy ?? 0,
      `請求重量 ${r.chargeableWeightG.toLocaleString()}g${r.volumetricWeightG > 0 ? `（容積 ${r.volumetricWeightG.toLocaleString()}g）` : ""}`,
    ],
    ["梱包資材費", r.packagingJpy],
    ["関税（DDP）", r.dutyJpy],
  ];
  const max = Math.max(...rows.map(([, v]) => v), 1);

  return (
    <div className="rounded-lg border bg-card">
      <div className="flex items-center justify-between border-b px-4 py-2.5 text-xs">
        <span className="text-muted-foreground">
          売上（固定レート ¥{r.appliedFxRate.toFixed(2)}）
        </span>
        <span className="font-mono font-semibold tabular-nums">{yen(r.revenueJpy)}</span>
      </div>
      <ul className="divide-y text-xs">
        {rows.map(([label, v, note]) => (
          <li key={label} className="grid grid-cols-[1fr_96px_88px] items-center gap-3 px-4 py-2">
            <span>
              {label}
              {note && <span className="block text-[10px] text-muted-foreground">{note}</span>}
            </span>
            <span className="h-1.5 rounded-full bg-muted">
              <span
                className="block h-full rounded-full bg-negative/60"
                style={{ width: `${Math.max(0, (v / max) * 100)}%` }}
              />
            </span>
            <span className="text-right font-mono tabular-nums text-muted-foreground">{yen(-v)}</span>
          </li>
        ))}
        {r.taxRefundJpy > 0 && (
          <li className="grid grid-cols-[1fr_auto] px-4 py-2">
            <span>消費税還付見込み（インボイス区分を反映）</span>
            <span className="text-right font-mono tabular-nums text-positive">+{yen(r.taxRefundJpy)}</span>
          </li>
        )}
      </ul>
      <div className="flex items-center justify-between border-t px-4 py-2.5 text-sm">
        <span className="font-medium">純利益</span>
        <span
          className={cn(
            "font-mono font-semibold tabular-nums",
            r.profitJpy === null ? "text-muted-foreground" : r.profitJpy >= 0 ? "text-positive" : "text-negative",
          )}
        >
          {yen(r.profitJpy)}
        </span>
      </div>
      {r.shippingOutOfRange && (
        <p className="border-t bg-warning/10 px-4 py-2 text-xs text-warning">
          送料表の範囲外の重量のため、純利益を計算できません。送料表に重量の行を追加するか、配送サービスを変えてください。
        </p>
      )}
    </div>
  );
}
