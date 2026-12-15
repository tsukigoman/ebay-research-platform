"use client";

import { useState, useTransition } from "react";
import { Check, DatabaseBackup, Plus, Trash2 } from "lucide-react";
import {
  createBackup,
  deleteFeeProfile,
  deleteShippingService,
  saveFeeProfile,
  saveSettings,
  saveShippingService,
} from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { fxReviewStatus, type AppSettings, type SettingsBundle, type ShippingServiceRow } from "@/lib/types";
import { FxReviewBanner } from "@/components/fx-review-banner";

function useSaved() {
  const [saved, setSaved] = useState(false);
  const flash = () => {
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };
  return [saved, flash] as const;
}

function SaveButton({ pending, saved, label = "保存" }: { pending: boolean; saved: boolean; label?: string }) {
  return (
    <Button type="submit" size="sm" disabled={pending}>
      {saved ? <Check className="size-3.5" /> : null}
      {pending ? "保存中…" : saved ? "保存しました" : label}
    </Button>
  );
}

export function SettingsView({ bundle }: { bundle: SettingsBundle }) {
  const { settings: s, feeProfiles, shippingServices } = bundle;
  const [pending, start] = useTransition();
  const [saved, flash] = useSaved();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 p-6">
      <form
        action={(fd) =>
          start(async () => {
            setError(null);
            try {
              const res = await saveSettings(fd);
              if (res.error) return setError(res.error);
              flash();
            } catch (e) {
              setError(e instanceof Error ? e.message : "保存に失敗しました");
            }
          })
        }
      >
        <Card>
          <CardHeader
            title="基本設定"
            description="為替・各種手数料・税務モード・狙い目の基準"
            action={
              <div className="flex items-center gap-3">
                {error && <span className="text-xs text-negative">{error}</span>}
                <SaveButton pending={pending} saved={saved} />
              </div>
            }
          />
          <div className="grid gap-5 p-5 md:grid-cols-3">
            <FxSection s={s} />
            <Field label="想定売上税率（%）" hint="eBay の手数料は米国の売上税込みの金額にかかるため、その分を見込みます">
              <Input name="salesTaxRate" type="number" step="0.1" defaultValue={s.salesTaxRate} />
            </Field>
            <Field label="広告費率（%）" hint="Promoted Listings General の設定率">
              <Input name="adRate" type="number" step="0.1" defaultValue={s.adRate} />
            </Field>
            <Field label="Payoneer 手数料（%）" hint="受取・円への両替手数料（要確認）">
              <Input name="payoneerRate" type="number" step="0.01" defaultValue={s.payoneerRate} />
            </Field>
            <Field label="梱包資材費（円）">
              <Input name="packagingJpy" type="number" defaultValue={s.packagingJpy} />
            </Field>
            <Field label="容積重量の除数" hint="縦×横×高(cm) ÷ この値 = kg（通常 5000）">
              <Input name="volumetricDivisor" type="number" defaultValue={s.volumetricDivisor} />
            </Field>
            <Field label="既定の手数料プロファイル">
              <Select name="defaultFeeProfileId" defaultValue={s.defaultFeeProfileId ?? ""}>
                {feeProfiles.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="既定の配送サービス">
              <Select name="defaultShippingServiceId" defaultValue={s.defaultShippingServiceId ?? ""}>
                {shippingServices.map((svc) => (
                  <option key={svc.id} value={svc.id}>
                    {svc.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="インボイスなし仕入れの控除割合（%）"
              hint="経過措置の割合。2026/10〜2028/9 は 70%（その後 50%→30%→0%）"
            >
              <Input name="nonInvoiceCreditRate" type="number" defaultValue={s.nonInvoiceCreditRate} />
            </Field>
            <Field label="狙い目：純利益 下限（円）">
              <Input name="targetMinProfit" type="number" defaultValue={s.targetMinProfit} />
            </Field>
            <Field label="狙い目：利益率 下限（%）">
              <Input name="targetMinMargin" type="number" step="0.1" defaultValue={s.targetMinMargin} />
            </Field>
            <div />
            <div className="md:col-span-3 grid gap-3 md:grid-cols-2">
              <Switch
                name="taxRefundEnabled"
                defaultChecked={s.taxRefundEnabled}
                label="消費税還付を利益に含める（本則課税）"
                hint="仕入れ価格（税込）× 10/110 を還付見込みとして加算"
              />
              <Switch
                name="ddpEnabled"
                defaultChecked={s.ddpEnabled}
                label="関税をセラー負担（DDP）で計算"
                hint="下の関税率・固定費を経費に加えます"
              />
            </div>
            <Field label="DDP 関税率（%）" hint="販売額（送料込み）に対する率">
              <Input name="dutyRate" type="number" step="0.1" defaultValue={s.dutyRate} />
            </Field>
            <Field label="DDP 固定費（円）" hint="通関手数料など">
              <Input name="ddpFeeJpy" type="number" defaultValue={s.ddpFeeJpy} />
            </Field>
          </div>
        </Card>
      </form>

      <FeeProfiles bundle={bundle} />
      <ShippingServices services={shippingServices} />
      <Backup />
    </div>
  );
}

function Backup() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<string | null>(null);
  return (
    <Card>
      <CardHeader
        title="バックアップ"
        description="登録した商品と設定を、data\\backups フォルダに日時つきで保存します（アプリを起動したままで大丈夫です）"
        action={
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() =>
              start(async () => {
                try {
                  setResult(`保存しました: ${await createBackup()}`);
                } catch (e) {
                  setResult(e instanceof Error ? e.message : "バックアップに失敗しました");
                }
              })
            }
          >
            <DatabaseBackup className="size-3.5" />
            {pending ? "保存中…" : "今すぐバックアップ"}
          </Button>
        }
      />
      {result && <p className="px-5 py-3 font-mono text-xs break-all text-muted-foreground">{result}</p>}
    </Card>
  );
}

function FxSection({ s }: { s: AppSettings }) {
  const [market, setMarket] = useState(String(s.marketRate));
  const [margin, setMargin] = useState(String(s.fxMarginYen));
  const [fixed, setFixed] = useState(String(s.fxRate));
  const suggested = Math.floor((Number(market) - Number(margin)) * 100) / 100;
  const status = fxReviewStatus(s);
  const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString("ja-JP") : "未設定");
  return (
    <div className="flex flex-col gap-4 rounded-lg border bg-muted/30 p-4 md:col-span-3">
      <div>
        <h3 className="text-sm font-semibold">為替（安全マージン込みの固定レート）</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          利益は下の「計算用固定レート」で計算します。実勢より数円〜10円ほど円高に設定して基本は放置し、実勢が{" "}
          {s.fxReviewThresholdYen}円以上動いた時か {s.fxReviewDays} 日ごとに見直します。
        </p>
      </div>
      {status.needed && <FxReviewBanner reasons={status.reasons} />}
      <div className="grid gap-4 md:grid-cols-4">
        <Field label="実勢レート（USD/JPY）" hint={`比較用。フェーズ2で毎日自動取得。更新: ${fmt(s.marketRateUpdatedAt)}`}>
          <Input name="marketRate" type="number" step="0.01" value={market} onChange={(e) => setMarket(e.target.value)} />
        </Field>
        <Field label="安全マージン（円）" hint="実勢からこの円数だけ円高にした値を目安にします（推奨 3〜10円）">
          <Input name="fxMarginYen" type="number" step="0.5" value={margin} onChange={(e) => setMargin(e.target.value)} />
        </Field>
        <Field label="計算用固定レート" hint={`最終見直し: ${fmt(s.fxUpdatedAt)}（見直し時の実勢 ¥${s.marketRateAtReview.toFixed(2)}）`}>
          <div className="flex gap-2">
            <Input name="fxRate" type="number" step="0.01" value={fixed} onChange={(e) => setFixed(e.target.value)} />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-9 shrink-0"
              title="実勢 − 安全マージン を入れる"
              onClick={() => setFixed(String(suggested))}
              disabled={!Number.isFinite(suggested) || suggested <= 0}
            >
              ¥{Number.isFinite(suggested) ? suggested.toFixed(2) : "—"}
            </Button>
          </div>
        </Field>
        <div className="flex flex-col justify-end gap-2 pb-0.5">
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" name="fxReviewed" className="size-4 accent-[var(--accent)]" />
            レートは変えずに「見直し済み」にする
          </label>
        </div>
        <Field label="見直し基準：実勢の変動（円）">
          <Input name="fxReviewThresholdYen" type="number" step="0.5" defaultValue={s.fxReviewThresholdYen} />
        </Field>
        <Field label="見直し基準：日数">
          <Input name="fxReviewDays" type="number" defaultValue={s.fxReviewDays} />
        </Field>
      </div>
    </div>
  );
}

function FeeProfiles({ bundle }: { bundle: SettingsBundle }) {
  const [pending, start] = useTransition();
  const [adding, setAdding] = useState(false);
  const rows = adding
    ? [...bundle.feeProfiles, { id: 0, name: "", fvfRate: 13.6, fixedFeeLowUsd: 0.3, fixedFeeHighUsd: 0.4, intlFeeRate: 1.35 }]
    : bundle.feeProfiles;

  return (
    <Card>
      <CardHeader
        title="eBay 手数料プロファイル（カテゴリ別）"
        description="料率は eBay の最新情報に合わせて更新してください"
        action={
          <Button size="sm" variant="outline" onClick={() => setAdding(true)} disabled={adding}>
            <Plus className="size-3.5" />
            追加
          </Button>
        }
      />
      <div className="divide-y">
        <div className="grid grid-cols-[1.6fr_repeat(4,1fr)_auto] gap-3 px-5 py-2 text-[11px] font-medium text-muted-foreground">
          <span>名前</span>
          <span className="text-right">落札手数料 %</span>
          <span className="text-right">固定費 $10以下</span>
          <span className="text-right">固定費 $10超</span>
          <span className="text-right">海外決済 %</span>
          <span className="w-[104px]" />
        </div>
        {rows.map((f) => (
          <form
            key={f.id}
            className="grid grid-cols-[1.6fr_repeat(4,1fr)_auto] items-center gap-3 px-5 py-2"
            action={(fd) =>
              start(async () => {
                await saveFeeProfile(fd);
                setAdding(false);
              })
            }
          >
            {f.id ? <input type="hidden" name="id" value={f.id} /> : null}
            <Input name="name" defaultValue={f.name} placeholder="例: トレカ" required />
            <Input name="fvfRate" type="number" step="0.01" defaultValue={f.fvfRate} />
            <Input name="fixedFeeLowUsd" type="number" step="0.01" defaultValue={f.fixedFeeLowUsd} />
            <Input name="fixedFeeHighUsd" type="number" step="0.01" defaultValue={f.fixedFeeHighUsd} />
            <Input name="intlFeeRate" type="number" step="0.01" defaultValue={f.intlFeeRate} />
            <div className="flex w-[104px] justify-end gap-1">
              <Button type="submit" size="sm" variant="outline" disabled={pending}>
                保存
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="削除"
                disabled={pending || bundle.feeProfiles.length <= 1}
                onClick={() => (f.id ? start(() => deleteFeeProfile(f.id)) : setAdding(false))}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          </form>
        ))}
      </div>
    </Card>
  );
}

function ShippingServices({ services }: { services: ShippingServiceRow[] }) {
  const [adding, setAdding] = useState(false);
  return (
    <Card>
      <CardHeader
        title="国際送料表"
        description="重量（g）までの料金（円）を1行ずつ「重量,料金」で入力。初期値はサンプルなので必ず更新してください"
        action={
          <Button size="sm" variant="outline" onClick={() => setAdding(true)} disabled={adding}>
            <Plus className="size-3.5" />
            配送サービス追加
          </Button>
        }
      />
      <div className="grid gap-4 p-5 md:grid-cols-2">
        {services.map((svc) => (
          <ShippingServiceForm key={svc.id} svc={svc} canDelete={services.length > 1} />
        ))}
        {adding && (
          <ShippingServiceForm
            svc={{ id: 0, carrier: "", name: "", destination: "US", note: null, tiers: [] }}
            canDelete
            onDone={() => setAdding(false)}
          />
        )}
      </div>
    </Card>
  );
}

function ShippingServiceForm({
  svc,
  canDelete,
  onDone,
}: {
  svc: ShippingServiceRow;
  canDelete: boolean;
  onDone?: () => void;
}) {
  const [pending, start] = useTransition();
  const [saved, flash] = useSaved();
  return (
    <form
      className="flex flex-col gap-3 rounded-lg border p-4"
      action={(fd) =>
        start(async () => {
          await saveShippingService(fd);
          flash();
          onDone?.();
        })
      }
    >
      {svc.id ? <input type="hidden" name="id" value={svc.id} /> : null}
      <div className="grid grid-cols-3 gap-2">
        <Field label="業者">
          <Input name="carrier" defaultValue={svc.carrier} placeholder="SpeedPAK" required />
        </Field>
        <Field label="サービス名">
          <Input name="name" defaultValue={svc.name} placeholder="Economy" required />
        </Field>
        <Field label="宛先">
          <Input name="destination" defaultValue={svc.destination} />
        </Field>
      </div>
      <Field label="メモ">
        <Input name="note" defaultValue={svc.note ?? ""} />
      </Field>
      <Field label="料金表（重量g,料金円）">
        <Textarea
          name="tiers"
          rows={7}
          className="font-mono text-xs tabular-nums"
          defaultValue={svc.tiers.map((t) => `${t.weightToG},${t.priceJpy}`).join("\n")}
          placeholder={"500,2600\n1000,4000"}
        />
      </Field>
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={pending || !canDelete}
          onClick={() => (svc.id ? start(() => deleteShippingService(svc.id)) : onDone?.())}
        >
          <Trash2 className="size-3.5" />
          削除
        </Button>
        <SaveButton pending={pending} saved={saved} />
      </div>
    </form>
  );
}
