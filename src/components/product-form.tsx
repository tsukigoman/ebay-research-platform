"use client";

import { useMemo, useState, useTransition } from "react";
import { lookupAmazonUrl, saveProduct } from "@/app/actions";
import { ProfitBreakdown, ProfitSummary } from "@/components/profit-breakdown";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { calculateProfit, isTarget } from "@/lib/profit";
import {
  PLATFORM_LABEL,
  STATUS_LABEL,
  TAX_TREATMENT_LABEL,
  taxCreditRatio,
  type ProductRow,
  type SettingsBundle,
  type TaxTreatment,
} from "@/lib/types";

export type FormState = {
  id?: number;
  title: string;
  condition: "new" | "used";
  status: "candidate" | "listed" | "excluded";
  feeProfileId: string;
  shippingServiceId: string;
  weightG: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
  imageUrl: string;
  assignee: string;
  memo: string;
  ebayUrl: string;
  ebayImageUrl: string;
  priceUsd: string;
  shippingUsd: string;
  competitorCount: string;
  sold30d: string;
  sold90d: string;
  platform: keyof typeof PLATFORM_LABEL;
  sourceUrl: string;
  sourcePriceJpy: string;
  domesticShippingJpy: string;
  inStock: boolean;
  taxTreatment: TaxTreatment;
};

const s = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));

export function emptyForm(bundle: SettingsBundle): FormState {
  return {
    title: "",
    condition: "new",
    status: "candidate",
    feeProfileId: s(bundle.settings.defaultFeeProfileId ?? bundle.feeProfiles[0]?.id),
    shippingServiceId: s(bundle.settings.defaultShippingServiceId ?? bundle.shippingServices[0]?.id),
    weightG: "",
    lengthCm: "",
    widthCm: "",
    heightCm: "",
    imageUrl: "",
    assignee: "",
    memo: "",
    ebayUrl: "",
    ebayImageUrl: "",
    priceUsd: "",
    shippingUsd: "0",
    competitorCount: "",
    sold30d: "",
    sold90d: "",
    platform: "rakuten",
    sourceUrl: "",
    sourcePriceJpy: "",
    domesticShippingJpy: "0",
    inStock: true,
    taxTreatment: "invoice",
  };
}

export function formFromRow(row: ProductRow, bundle: SettingsBundle): FormState {
  return {
    id: row.id,
    title: row.title,
    condition: row.condition,
    status: row.status,
    feeProfileId: s(row.feeProfileId ?? bundle.settings.defaultFeeProfileId),
    shippingServiceId: s(row.shippingServiceId ?? bundle.settings.defaultShippingServiceId),
    weightG: s(row.weightG),
    lengthCm: s(row.lengthCm || null),
    widthCm: s(row.widthCm || null),
    heightCm: s(row.heightCm || null),
    imageUrl: row.imageUrl ?? "",
    assignee: row.assignee ?? "",
    memo: row.memo ?? "",
    ebayUrl: row.ebay.url ?? "",
    ebayImageUrl: row.ebay.imageUrl ?? "",
    priceUsd: s(row.ebay.priceUsd),
    shippingUsd: s(row.ebay.shippingUsd),
    competitorCount: s(row.ebay.competitorCount),
    sold30d: s(row.ebay.sold30d),
    sold90d: s(row.ebay.sold90d),
    platform: row.source.platform,
    sourceUrl: row.source.url ?? "",
    sourcePriceJpy: s(row.source.priceJpy),
    domesticShippingJpy: s(row.source.domesticShippingJpy),
    inStock: row.source.inStock,
    taxTreatment: row.source.taxTreatment,
  };
}

const n = (v: string) => (v.trim() === "" ? 0 : Number(v) || 0);

export function ProductForm({
  bundle,
  initial,
  onSaved,
  submitLabel = "保存",
  layout = "stacked",
}: {
  bundle: SettingsBundle;
  initial: FormState;
  onSaved?: () => void;
  submitLabel?: string;
  layout?: "stacked" | "split";
}) {
  const [f, setF] = useState<FormState>(initial);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [amazonMsg, setAmazonMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [amazonPending, startAmazon] = useTransition();
  const isAmazon = /(^|\.)amazon\.(co\.jp|com|jp)\/|amzn\.(to|asia)\//i.test(f.sourceUrl);
  const fetchAmazon = () =>
    startAmazon(async () => {
      const r = await lookupAmazonUrl(f.sourceUrl);
      if (r.ok) {
        setF((p) => ({
          ...p,
          platform: "amazon",
          sourceUrl: r.url,
          title: p.title || r.title,
          sourcePriceJpy: String(r.priceJpy),
          inStock: r.inStock,
          imageUrl: p.imageUrl || (r.imageUrl ?? ""),
        }));
        setAmazonMsg({ ok: true, text: `Amazon から取得しました（ASIN ${r.asin}）` });
      } else {
        if (r.url) setF((p) => ({ ...p, platform: "amazon", sourceUrl: r.url! }));
        setAmazonMsg({ ok: false, text: r.message });
      }
    });
  const set = <K extends keyof FormState>(k: K) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setF((prev) => ({ ...prev, [k]: e.target.value }));

  const result = useMemo(() => {
    const fee = bundle.feeProfiles.find((x) => String(x.id) === f.feeProfileId) ?? bundle.feeProfiles[0];
    const svc =
      bundle.shippingServices.find((x) => String(x.id) === f.shippingServiceId) ?? bundle.shippingServices[0];
    return calculateProfit(
      {
        priceUsd: n(f.priceUsd),
        shippingChargedUsd: n(f.shippingUsd),
        sourcePriceJpy: n(f.sourcePriceJpy),
        taxCreditRatio: taxCreditRatio(f.taxTreatment, bundle.settings),
        domesticShippingJpy: n(f.domesticShippingJpy),
        weightG: n(f.weightG),
        lengthCm: n(f.lengthCm),
        widthCm: n(f.widthCm),
        heightCm: n(f.heightCm),
      },
      fee,
      bundle.settings,
      svc?.tiers ?? [],
    );
  }, [f, bundle]);
  const target =
    f.inStock &&
    isTarget(result.profitJpy, result.marginPct, bundle.settings.targetMinProfit, bundle.settings.targetMinMargin);

  const fields = (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">商品</h3>
        <Field label="商品名">
          <Input name="title" value={f.title} onChange={set("title")} required placeholder="例: ポケモンカード ○○ BOX" />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="状態">
            <Select name="condition" value={f.condition} onChange={set("condition")}>
              <option value="new">新品</option>
              <option value="used">中古</option>
            </Select>
          </Field>
          <Field label="ステータス">
            <Select name="status" value={f.status} onChange={set("status")}>
              {Object.entries(STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="担当者">
            <Input name="assignee" value={f.assignee} onChange={set("assignee")} placeholder="任意" />
          </Field>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">eBay</h3>
        <Field label="eBay 商品URL">
          <Input name="ebayUrl" value={f.ebayUrl} onChange={set("ebayUrl")} placeholder="https://www.ebay.com/itm/..." />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="販売価格（USD）">
            <Input name="priceUsd" type="number" step="0.01" value={f.priceUsd} onChange={set("priceUsd")} />
          </Field>
          <Field label="バイヤー負担送料（USD）" hint="送料無料なら 0">
            <Input name="shippingUsd" type="number" step="0.01" value={f.shippingUsd} onChange={set("shippingUsd")} />
          </Field>
          <Field label="手数料プロファイル">
            <Select name="feeProfileId" value={f.feeProfileId} onChange={set("feeProfileId")}>
              {bundle.feeProfiles.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="過去30日 販売数" hint="Product Research の値">
            <Input name="sold30d" type="number" value={f.sold30d} onChange={set("sold30d")} />
          </Field>
          <Field label="過去90日 販売数">
            <Input name="sold90d" type="number" value={f.sold90d} onChange={set("sold90d")} />
          </Field>
          <Field label="競合出品数">
            <Input name="competitorCount" type="number" value={f.competitorCount} onChange={set("competitorCount")} />
          </Field>
        </div>
        <Field label="eBay 画像URL（任意）">
          <Input name="ebayImageUrl" value={f.ebayImageUrl} onChange={set("ebayImageUrl")} />
        </Field>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">仕入れ先</h3>
        <div className="grid grid-cols-3 gap-3">
          <Field label="仕入れ先">
            <Select
              name="platform"
              value={f.platform}
              onChange={(e) => {
                const platform = e.target.value as FormState["platform"];
                // メルカリは個人出品者が多いため、インボイスなしを初期値にする
                setF((p) => ({ ...p, platform, taxTreatment: platform === "mercari" ? "none" : p.taxTreatment }));
              }}
            >
              {Object.entries(PLATFORM_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="仕入れ価格（税込・円）">
            <Input name="sourcePriceJpy" type="number" value={f.sourcePriceJpy} onChange={set("sourcePriceJpy")} />
          </Field>
          <Field label="国内送料（円）">
            <Input
              name="domesticShippingJpy"
              type="number"
              value={f.domesticShippingJpy}
              onChange={set("domesticShippingJpy")}
            />
          </Field>
        </div>
        <Field
          label="仕入れ先のインボイス登録"
          hint="消費税還付の計算に使います。メルカリの個人出品者などは「なし」。古物商特例を使うかは税理士に確認してください"
        >
          <Select name="taxTreatment" value={f.taxTreatment} onChange={set("taxTreatment")}>
            {Object.entries(TAX_TREATMENT_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="仕入れ先URL">
          <Input
            name="sourceUrl"
            value={f.sourceUrl}
            onChange={(e) => {
              const v = e.target.value;
              setAmazonMsg(null);
              // Amazon の URL を貼ったら仕入れ先を Amazon に切り替える
              setF((p) => ({
                ...p,
                sourceUrl: v,
                platform: /(^|\.)amazon\.(co\.jp|com|jp)\/|amzn\.(to|asia)\//i.test(v) ? "amazon" : p.platform,
              }));
            }}
            placeholder="https://item.rakuten.co.jp/... / https://www.amazon.co.jp/dp/..."
          />
          {isAmazon && (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" disabled={amazonPending} onClick={fetchAmazon}>
                {amazonPending ? "取得中…" : "Amazon の価格を取得"}
              </Button>
              {amazonMsg && (
                <span className={`text-[11px] ${amazonMsg.ok ? "text-positive" : "text-muted-foreground"}`}>{amazonMsg.text}</span>
              )}
            </div>
          )}
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="inStock"
            checked={f.inStock}
            onChange={(e) => setF((p) => ({ ...p, inStock: e.target.checked }))}
            className="size-4 accent-[var(--accent)]"
          />
          仕入れ先に在庫あり
        </label>
        <Field label="仕入れ先 画像URL（任意）">
          <Input name="imageUrl" value={f.imageUrl} onChange={set("imageUrl")} />
        </Field>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">配送</h3>
        <div className="grid grid-cols-4 gap-3">
          <Field label="配送サービス" className="col-span-4">
            <Select name="shippingServiceId" value={f.shippingServiceId} onChange={set("shippingServiceId")}>
              {bundle.shippingServices.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.carrier} / {x.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="重量（g）">
            <Input name="weightG" type="number" value={f.weightG} onChange={set("weightG")} />
          </Field>
          <Field label="縦（cm）">
            <Input name="lengthCm" type="number" step="0.1" value={f.lengthCm} onChange={set("lengthCm")} />
          </Field>
          <Field label="横（cm）">
            <Input name="widthCm" type="number" step="0.1" value={f.widthCm} onChange={set("widthCm")} />
          </Field>
          <Field label="高さ（cm）">
            <Input name="heightCm" type="number" step="0.1" value={f.heightCm} onChange={set("heightCm")} />
          </Field>
        </div>
      </section>

      <Field label="メモ">
        <Textarea name="memo" rows={2} value={f.memo} onChange={set("memo")} />
      </Field>
    </div>
  );

  const preview = (
    <div className="flex flex-col gap-3">
      <ProfitSummary r={result} target={target} />
      <ProfitBreakdown r={result} payoneerRate={bundle.settings.payoneerRate} />
    </div>
  );

  return (
    <form
      action={(fd) => {
        setError(null);
        start(async () => {
          try {
            const res = await saveProduct(fd);
            if (res.error) return setError(res.error);
            onSaved?.();
          } catch (e) {
            setError(e instanceof Error ? e.message : "保存に失敗しました");
          }
        });
      }}
    >
      {f.id ? <input type="hidden" name="id" value={f.id} /> : null}
      {layout === "split" ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
          {fields}
          <div className="lg:sticky lg:top-6 lg:self-start">
            {preview}
            <Footer pending={pending} error={error} label={submitLabel} />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {preview}
          {fields}
          <Footer pending={pending} error={error} label={submitLabel} />
        </div>
      )}
    </form>
  );
}

function Footer({ pending, error, label }: { pending: boolean; error: string | null; label: string }) {
  return (
    <div className="mt-4 flex items-center justify-end gap-3">
      {error && <p className="text-xs text-negative">{error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "保存中…" : label}
      </Button>
    </div>
  );
}
