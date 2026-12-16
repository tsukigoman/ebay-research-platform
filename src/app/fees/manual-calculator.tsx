"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { Eraser, Printer, Save, Sparkles, Trash2 } from "lucide-react";
import { MoneyFlow, type Flow } from "@/components/money-flow";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { calculateManual, PRACTICE_EXAMPLE, type ManualInput, type ManualMode } from "@/lib/manual-calc";
import { cn, yen } from "@/lib/utils";

type NumKey = Exclude<keyof ManualInput, "mode">;
type Form = Record<NumKey, string>;

const FIELDS: { key: NumKey; label: string; hint: string; step?: string; only?: ManualMode; group: string }[] = [
  { group: "お客さまが払う", key: "priceUsd", label: "商品代（USD）", hint: "商品の売値です。送料は次の欄で分けます。", step: "0.01" },
  { group: "お客さまが払う", key: "buyerShippingUsd", label: "購入者から受け取る送料（USD）", hint: "送料無料の出品なら 0 です。", step: "0.01" },
  { group: "お客さまが払う", key: "buyerTaxUsd", label: "eBay が徴収・納付する購入者の税（USD）", hint: "売り手の売上ではありませんが、手数料の計算に使います。", step: "0.01" },
  { group: "eBay で引かれる", only: "estimate", key: "fvfRate", label: "カテゴリー料率（%）", hint: "カテゴリーとストア契約に合う料率を、上の一覧で確認します。", step: "0.01" },
  { group: "eBay で引かれる", only: "estimate", key: "fixedFeeUsd", label: "注文固定手数料（USD）", hint: "通常 10 ドル以下 0.30、超える場合 0.40。自動判定しません。", step: "0.01" },
  { group: "eBay で引かれる", only: "estimate", key: "intlFeeRate", label: "海外決済手数料率（%）", hint: "日本登録セラーは通常 1.35%。明細・公式案内で確認します。", step: "0.01" },
  { group: "eBay で引かれる", only: "estimate", key: "adRate", label: "General 広告率（%・課金対象でない場合 0）", hint: "広告を使わない場合は 0。Priority 広告はこの欄では計算できません。", step: "0.1" },
  { group: "eBay で引かれる", only: "estimate", key: "feeTaxRate", label: "上の 4 費目への消費税率（%）", hint: "商品代ではなく、eBay の手数料にかかる日本の消費税です。", step: "0.1" },
  { group: "eBay で引かれる", only: "estimate", key: "otherEbayUsd", label: "その他の eBay 控除額（税込 USD）", hint: "ほかに eBay で差し引かれる費用。上の欄に入れた分は重ねません。", step: "0.01" },
  { group: "eBay で引かれる", only: "actual", key: "actualPayoutUsd", label: "eBay から受け取った額（USD）", hint: "Seller Hub の Payments に出ている、その注文の受取額です。", step: "0.01" },
  { group: "円に換える", key: "appliedRate", label: "費用反映後の適用レート（円／USD）", hint: "両替費用を反映した 1 ドルあたりの円額。例：160 × 0.98 = 156.8", step: "0.01" },
  { group: "円に換える", key: "withdrawalFeeJpy", label: "適用レートに含まれない出金・銀行費用（円）", hint: "Payoneer の出金画面で確認します。" },
  { group: "そのほかの費用", key: "purchaseJpy", label: "仕入れ（円）", hint: "商品を仕入れた金額です。" },
  { group: "そのほかの費用", key: "intlShippingJpy", label: "海外送料の見積額／実額（円）", hint: "梱包後の重さ・外寸・宛先で見積もります。" },
  { group: "そのほかの費用", key: "domesticShippingJpy", label: "国内送料（円）", hint: "仕入れ先から手元までの送料など。仕入れ代に含めた分は重ねません。" },
  { group: "そのほかの費用", key: "packagingJpy", label: "梱包費（円）", hint: "この商品に使う箱・緩衝材などの費用です。" },
  { group: "そのほかの費用", key: "dutyJpy", label: "送料に含めていない関税・立替費用（円）", hint: "海外送料に含まれていれば重ねません。" },
  { group: "そのほかの費用", key: "otherCostJpy", label: "ほかに未控除の費用（円）", hint: "ほかの欄や明細で未控除の費用を入れます。" },
];

const KEYS = FIELDS.map((f) => f.key);
const empty = (): Form => Object.fromEntries(KEYS.map((k) => [k, ""])) as Form;
const fromInput = (i: ManualInput): Form => Object.fromEntries(KEYS.map((k) => [k, String(i[k])])) as Form;

type SavedCalc = { id: string; name: string; savedAt: string; mode: ManualMode; form: Form; profitJpy: number };
const STORAGE_KEY = "ebay-research:manual-calcs";

/** 保存はこの PC のブラウザ内だけ（送信しない） */
function loadSaved(): SavedCalc[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as SavedCalc[];
  } catch {
    return [];
  }
}
let savedCache: SavedCalc[] | null = null;
const listeners = new Set<() => void>();
const savedStore = {
  subscribe(cb: () => void) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  get(): SavedCalc[] {
    if (savedCache === null) savedCache = loadSaved();
    return savedCache;
  },
  set(list: SavedCalc[]) {
    savedCache = list;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    listeners.forEach((l) => l());
  },
};
const NONE: SavedCalc[] = [];

export function ManualCalculator() {
  const [mode, setMode] = useState<ManualMode>("estimate");
  const [form, setForm] = useState<Form>(empty);
  const [name, setName] = useState("");
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const saved = useSyncExternalStore(savedStore.subscribe, savedStore.get, () => NONE);

  const visible = FIELDS.filter((f) => !f.only || f.only === mode);
  const missing = visible.filter((f) => form[f.key].trim() === "");
  const invalid = visible.filter((f) => form[f.key].trim() !== "" && !(Number(form[f.key]) >= 0));
  const ready = missing.length === 0 && invalid.length === 0;

  const result = useMemo(() => {
    if (!ready) return null;
    const input = { mode, ...Object.fromEntries(KEYS.map((k) => [k, Number(form[k]) || 0])) } as ManualInput;
    return { input, r: calculateManual(input) };
  }, [ready, form, mode]);

  const flow: Flow | null = result && {
    customer: [
      { label: "商品代", value: result.input.priceUsd },
      { label: "購入者の送料", value: result.input.buyerShippingUsd },
      ...(result.input.buyerTaxUsd > 0 ? [{ label: "購入者の税", value: result.input.buyerTaxUsd }] : []),
    ],
    ebay:
      mode === "estimate"
        ? [
            ...(result.input.buyerTaxUsd > 0
              ? [{ label: "購入者の税（eBay が預かって納める）", value: result.input.buyerTaxUsd, note: "売上には入らない" }]
              : []),
            { label: "落札手数料", value: result.r.fvfUsd, note: `（商品代＋送料＋税）× ${result.input.fvfRate}%` },
            { label: "注文の固定手数料", value: result.r.fixedFeeUsd },
            { label: "海外決済手数料", value: result.r.intlFeeUsd, note: `× ${result.input.intlFeeRate}%` },
            { label: "広告費（General）", value: result.r.adFeeUsd, note: `× ${result.input.adRate}%` },
            { label: "手数料にかかる消費税", value: result.r.feeTaxUsd, note: `上の4つ × ${result.input.feeTaxRate}%（セント単位に丸め）` },
            ...(result.r.otherEbayUsd > 0 ? [{ label: "その他の eBay 控除", value: result.r.otherEbayUsd }] : []),
          ]
        : [
            ...(result.input.buyerTaxUsd > 0
              ? [{ label: "購入者の税（eBay が預かって納める）", value: result.input.buyerTaxUsd, note: "売上には入らない" }]
              : []),
            { label: "eBay で引かれた額の合計（明細から逆算）", value: result.r.ebayDeductionsUsd },
          ],
    payoutUsd: result.r.payoutUsd,
    bank: [
      { label: `円に換える（× ${result.input.appliedRate} 円）`, value: result.r.convertedJpy },
      ...(result.input.withdrawalFeeJpy > 0 ? [{ label: "出金・銀行費用", value: -result.input.withdrawalFeeJpy }] : []),
    ],
    bankJpy: result.r.bankJpy,
    costs: [
      { label: "仕入れ", value: result.input.purchaseJpy },
      { label: "海外送料", value: result.input.intlShippingJpy },
      { label: "国内送料", value: result.input.domesticShippingJpy },
      { label: "梱包費", value: result.input.packagingJpy },
      { label: "関税・立替費用", value: result.input.dutyJpy },
      { label: "ほかの費用", value: result.input.otherCostJpy },
    ].filter((l) => l.value > 0),
    refunds: [],
    profitJpy: result.r.profitJpy,
    marginPct: result.r.marginPct,
    rateNote: "適用レート（両替費用を反映済み）で円に換え、出金費用を引く",
  };

  const groups = [...new Set(visible.map((f) => f.group))];

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
      <div className="space-y-4 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">どの金額から計算しますか？</span>
          <div role="radiogroup" className="inline-flex rounded-md border p-0.5 text-xs">
            {(
              [
                ["estimate", "販売前（料率で見積もり）"],
                ["actual", "販売後（明細の金額）"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={mode === v}
                onClick={() => setMode(v)}
                className={cn("rounded px-3 py-1.5", mode === v ? "bg-muted font-medium" : "text-muted-foreground")}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground">
          単一料率の見積もりです。金額帯をまたぐ注文、割引、特殊カテゴリー、複数商品の注文は明細・公式計算を使ってください。
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setMode("estimate");
              setForm(fromInput(PRACTICE_EXAMPLE));
              setName("100ドルの練習例");
            }}
          >
            <Sparkles className="size-3.5" />
            100ドルの練習例を入れる
          </Button>
          <Button size="sm" variant="ghost" onClick={() => (setForm(empty()), setName(""))}>
            <Eraser className="size-3.5" />
            入力を消す
          </Button>
        </div>

        {groups.map((g) => (
          <fieldset key={g} className="rounded-lg border p-4">
            <legend className="px-1 text-xs font-medium">{g}</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              {visible
                .filter((f) => f.group === g)
                .map((f) => (
                  <Field key={f.key} label={f.label} hint={f.hint}>
                    <Input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step={f.step ?? "1"}
                      value={form[f.key]}
                      aria-invalid={invalid.includes(f)}
                      onChange={(e) => setForm((p) => ({ ...p, [f.key]: e.target.value }))}
                    />
                  </Field>
                ))}
            </div>
          </fieldset>
        ))}
        <p className="text-[11px] text-muted-foreground">
          適用レートは両替費用を反映したものを入力します。その他の eBay 控除額は税込合計、関税は送料に含まれない分を入れます。
        </p>
      </div>

      <div className="space-y-3 lg:sticky lg:top-4 lg:self-start">
        <div className="text-sm font-semibold">お金が残るまでの内訳</div>
        {name && <div className="hidden text-xs print:block">{name}</div>}
        {flow ? (
          <MoneyFlow flow={flow} />
        ) : (
          <p className="rounded-lg border border-dashed px-4 py-8 text-center text-xs text-muted-foreground">
            {invalid.length > 0
              ? "0 以上の数値を入れてください。"
              : `使用する欄に 0 以上の数値を入れてください（あと ${missing.length} 欄）。かからない費用は 0 を入れます。`}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Input
            className="h-8 w-44 text-xs"
            placeholder="メモ（例：ちいかわ ぬいぐるみ）"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button
            size="sm"
            disabled={!result}
            onClick={() => {
              if (!result) return;
              const item: SavedCalc = {
                id: `${Date.now()}`,
                name: name.trim() || "名前なし",
                savedAt: new Date().toISOString(),
                mode,
                form,
                profitJpy: Math.round(result.r.profitJpy),
              };
              savedStore.set([item, ...savedStore.get()].slice(0, 30));
              setSavedMsg("この PC に保存しました");
              setTimeout(() => setSavedMsg(null), 2500);
            }}
          >
            <Save className="size-3.5" />
            計算結果を保存
          </Button>
          <Button size="sm" variant="outline" disabled={!result} onClick={() => window.print()}>
            <Printer className="size-3.5" />
            印刷・PDF に保存
          </Button>
          {savedMsg && <span className="text-xs text-positive">{savedMsg}</span>}
        </div>
        <p className="text-[11px] text-muted-foreground print:hidden">
          入力は送信されません。保存はこの PC のブラウザの中だけです。料金・為替の自動取得はありません。計算は概算なので、確定額は明細と銀行入金を照合してください。
        </p>
        {saved.length > 0 && (
          <div className="rounded-lg border print:hidden">
            <div className="border-b px-3 py-2 text-xs font-medium">保存した計算（{saved.length}件）</div>
            <ul className="max-h-60 divide-y overflow-y-auto text-xs">
              {saved.map((c) => (
                <li key={c.id} className="flex items-center gap-2 px-3 py-1.5">
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate text-left hover:text-accent"
                    onClick={() => {
                      setMode(c.mode);
                      setForm({ ...empty(), ...c.form });
                      setName(c.name);
                    }}
                    title="この計算を読み込む"
                  >
                    {c.name}
                    <span className="ml-2 text-[10px] text-muted-foreground">
                      {new Date(c.savedAt).toLocaleDateString("ja-JP")}・{c.mode === "estimate" ? "見積もり" : "明細"}
                    </span>
                  </button>
                  <span className={cn("font-mono tabular-nums", c.profitJpy >= 0 ? "text-positive" : "text-negative")}>
                    {yen(c.profitJpy)}
                  </span>
                  <button
                    type="button"
                    aria-label={`${c.name} を削除`}
                    className="text-muted-foreground hover:text-negative"
                    onClick={() => savedStore.set(savedStore.get().filter((x) => x.id !== c.id))}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
