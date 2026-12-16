import type { ProfitResult } from "@/lib/profit";
import { MoneyFlow, type Flow } from "@/components/money-flow";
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

/** 商品ごとの利益を「お金の流れ」5ステップで表示 */
export function ProfitBreakdown({ r, payoneerRate }: { r: ProfitResult; payoneerRate?: number }) {
  return <MoneyFlow flow={flowFromResult(r, payoneerRate)} />;
}

export function flowFromResult(r: ProfitResult, payoneerRate?: number): Flow {
  const ebay = [
    ...(r.buyerTaxUsd > 0 ? [{ label: "お客さまの税（eBay が預かって納める）", value: r.buyerTaxUsd, note: "売上には入らない" }] : []),
    { label: "落札手数料（Final value fee）", value: r.fvfUsd, note: "（商品代＋送料＋税）× 料率" },
    { label: "注文ごとの固定手数料", value: r.fixedFeeUsd, note: "10ドル以下 0.30 / 超 0.40" },
    { label: "海外決済手数料", value: r.intlFeeUsd },
    ...(r.adFeeUsd > 0 ? [{ label: "広告費（General）", value: r.adFeeUsd }] : []),
    ...(r.feeTaxUsd > 0 ? [{ label: "手数料にかかる消費税", value: r.feeTaxUsd, note: "上の手数料 × 10%" }] : []),
  ];
  const converted = r.bankJpy + r.payoneerFeeJpy;
  const costs = [
    { label: "仕入れ", value: r.sourcePriceJpy },
    ...(r.domesticShippingJpy > 0 ? [{ label: "国内送料", value: r.domesticShippingJpy }] : []),
    {
      label: "海外送料",
      value: r.intlShippingJpy ?? 0,
      note: `請求重量 ${r.chargeableWeightG.toLocaleString()}g${r.volumetricWeightG > 0 ? `（容積 ${r.volumetricWeightG.toLocaleString()}g）` : ""}`,
    },
    { label: "梱包費", value: r.packagingJpy },
    ...(r.dutyJpy > 0 ? [{ label: "関税・立替費用（DDP）", value: r.dutyJpy }] : []),
  ];
  const purchaseRefund = r.taxRefundJpy - r.feeTaxRefundJpy;
  const refunds = [
    ...(purchaseRefund > 0 ? [{ label: "消費税還付見込み（仕入れ分）", value: purchaseRefund, note: "インボイス区分を反映" }] : []),
    ...(r.feeTaxRefundJpy > 0
      ? [{ label: "消費税還付見込み（eBay 手数料分）", value: r.feeTaxRefundJpy, note: "Tax Invoice で控除" }]
      : []),
  ];
  return {
    customer: [
      { label: "商品代", value: r.priceUsd },
      { label: "お客さまの送料", value: r.buyerShippingUsd, note: r.buyerShippingUsd === 0 ? "送料無料" : undefined },
      ...(r.buyerTaxUsd > 0 ? [{ label: "税（売上税など）", value: r.buyerTaxUsd, note: "想定" }] : []),
    ],
    ebay,
    payoutUsd: r.payoutUsd,
    bank: [
      { label: `円に換える（${usd(r.payoutUsd)} × ¥${r.appliedFxRate.toFixed(2)}）`, value: converted },
      {
        label: `Payoneer の両替費用${payoneerRate !== undefined ? `（${payoneerRate}%）` : ""}`,
        value: -r.payoneerFeeJpy,
      },
    ],
    bankJpy: r.bankJpy,
    costs,
    refunds,
    profitJpy: r.profitJpy,
    marginPct: r.marginPct,
    rateNote: `計算用の固定レート ¥${r.appliedFxRate.toFixed(2)} で円に換える`,
    warning: r.shippingOutOfRange
      ? "送料表の範囲外の重量のため、純利益を計算できません。送料表に重量の行を追加するか、配送サービスを変えてください。"
      : undefined,
  };
}
