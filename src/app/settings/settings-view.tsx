"use client";

import { useState, useTransition } from "react";
import { Check, DatabaseBackup, Plus, Trash2 } from "lucide-react";
import {
  createBackup,
  saveApiCredentials,
  saveResearchDefaults,
  savePipelineSettings,
  disconnectEbay,
  finishEbayConnect,
  loadEbayPolicies,
  saveEbaySellSettings,
  startEbayConnect,
  saveNotifySettings,
  testNotify,
  testApiConnection,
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
import { AI_MODELS } from "@/lib/ai-models";
import { deleteStoreShipping } from "@/app/actions";

type StoreShippingRow = { platform: string; shop: string; shippingJpy: number; updatedAt: string };

const PLATFORM_NAME: Record<string, string> = { yahoo: "Yahoo!", rakuten: "楽天", amazon: "Amazon" };

function StoreShippingList({ rows }: { rows: StoreShippingRow[] }) {
  const [pending, start] = useTransition();
  return (
    <Card>
      <CardHeader
        title="ストアごとの国内送料（覚えた値）"
        description="自動リサーチで「このストアは次回もこの送料」を押した値です。送料別の商品は、概算ではなくこの値で計算します"
      />
      {rows.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">まだありません。自動リサーチの「送料を直す」から登録できます。</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-[11px] text-muted-foreground">
            <tr>
              <th className="px-5 py-2 text-left font-medium">仕入れ先</th>
              <th className="px-3 py-2 text-left font-medium">ストア</th>
              <th className="px-3 py-2 text-right font-medium">送料</th>
              <th className="px-3 py-2 text-right font-medium">更新日</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={`${r.platform}|${r.shop}`}>
                <td className="px-5 py-2">{PLATFORM_NAME[r.platform] ?? r.platform}</td>
                <td className="px-3 py-2">{r.shop}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">¥{r.shippingJpy.toLocaleString()}</td>
                <td className="px-3 py-2 text-right text-xs text-muted-foreground">
                  {new Date(r.updatedAt).toLocaleDateString("ja-JP")}
                </td>
                <td className="px-3 py-2 text-right">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => start(() => deleteStoreShipping(r.platform, r.shop))}
                    aria-label="削除"
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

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

export function SettingsView({
  bundle,
  credentials,
  storeShipping,
}: {
  bundle: SettingsBundle;
  credentials: Record<string, string | null>;
  storeShipping: StoreShippingRow[];
}) {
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
            <Field label="eBay 手数料の消費税（%）" hint="eBay の手数料（落札・固定・海外決済・広告）に上乗せされる日本の消費税。通常 10%">
              <Input name="feeTaxRate" type="number" step="0.1" defaultValue={s.feeTaxRate ?? 10} />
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

      <ApiKeys status={credentials} settings={s} />
      <StoreShippingList rows={storeShipping} />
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

const API_GROUPS = [
  {
    id: "ebay" as const,
    title: "eBay（相場の取得）",
    guide: "https://developer.ebay.com/my/keys",
    fields: [
      { key: "ebayAppId", label: "App ID（Client ID）", secret: true },
      { key: "ebayCertId", label: "Cert ID（Client Secret）", secret: true },
    ],
  },
  {
    id: "rakuten" as const,
    title: "楽天市場（仕入れ値の取得）",
    guide: "https://webservice.rakuten.co.jp/app/list",
    fields: [
      { key: "rakutenAppId", label: "アプリID（applicationId）", secret: true },
      { key: "rakutenAccessKey", label: "アクセスキー（accessKey）", secret: true },
      { key: "rakutenReferer", label: "楽天に登録したサイトURL（許可されたWebサイト）", secret: false },
    ],
  },
  {
    id: "yahoo" as const,
    title: "Yahoo!ショッピング（仕入れ値の取得）",
    guide: "https://e.developer.yahoo.co.jp/dashboard/",
    fields: [{ key: "yahooClientId", label: "Client ID（アプリケーションID）", secret: true }],
  },
  {
    id: "amazon" as const,
    title: "Amazon.co.jp（仕入れ値の取得）",
    guide: "https://affiliate.amazon.co.jp/",
    note: "Amazon の公式 API（Creators API）は、アソシエイトで「直近30日に売上10件以上」の人だけが使えます。条件を満たすまでは空欄のままで大丈夫です（商品URLを貼れば ASIN の読み取りはできます）。売上が30日続けて条件を下回ると一時停止されます。",
    fields: [
      { key: "amazonCredentialId", label: "Credential ID", secret: true },
      { key: "amazonCredentialSecret", label: "Credential Secret", secret: true },
      { key: "amazonPartnerTag", label: "トラッキングID（例: xxxx-22）", secret: false },
    ],
  },
  {
    id: "anthropic" as const,
    title: "AI 調査員（Anthropic・任意）",
    guide: "https://platform.claude.com/settings/keys",
    note: "自動リサーチで見つけた eBay の出品が、国内の商品と本当に同じ商品か（型番・言語版・数量・新品/中古など）を AI がもう一度確認します。使った分だけ Anthropic から請求されます（1商品あたり約0.1〜2円、モデルは下の「自動リサーチの計算方法」で選べます）。空欄なら使いません。キーを登録しても、自動リサーチ画面の「AI 二重チェック」ボタンを押して料金を確認するまではオフのままです。",
    steps: [
      "Anthropic のコンソール（右上の「管理画面」）を開き、メールアドレスか Google アカウントで登録・ログインします。普段使っている Claude の月額プランとは別の契約で、使った分だけ払う前払い式です。",
      "「Billing（支払い）」でクレジットカードを登録し、クレジットを買います（最低 $5 ほど。二重チェックは1件 約2円なので、$5 でもかなり使えます）。",
      "「API Keys」→「Create Key」を押し、名前（例：ebay-research）を付けて作成します。",
      "sk-ant- で始まるキーが一度だけ表示されるので、すぐコピーします。",
      "この欄に貼って「保存」→「接続テスト」を押します（接続テストは無料です）。",
      "キーはパスワードと同じです。チャットや人には見せないでください。使いすぎが心配なら、コンソールの「Limits」で月の上限額を決められます。",
    ],
    fields: [{ key: "anthropicApiKey", label: "API キー（sk-ant-…）", secret: true }],
  },
] as { id: "ebay" | "rakuten" | "yahoo" | "amazon" | "anthropic"; title: string; guide: string; note?: string; steps?: string[]; fields: { key: string; label: string; secret: boolean }[] }[];

function ApiKeys({ status, settings }: { status: Record<string, string | null>; settings: AppSettings }) {
  const [pending, start] = useTransition();
  const [saved, flash] = useSaved();
  const [error, setError] = useState<string | null>(null);
  const [tests, setTests] = useState<Record<string, { ok: boolean; message: string } | "running">>({});
  return (
    <div id="api" className="flex flex-col gap-6">
      <form
        action={(fd) =>
          start(async () => {
            setError(null);
            const res = await saveApiCredentials(fd);
            if (res.error) return setError(res.error);
            flash();
          })
        }
      >
        <Card>
          <CardHeader
            title="API キー（自動リサーチ用）"
            description="キーはこの PC のデータベースにだけ保存され、画面には末尾4文字しか表示しません。登録手順はダウンロードしたフォルダの docs\\API_SETUP.md（GitHub でも見られます）"
            action={
              <div className="flex items-center gap-3">
                {error && <span className="text-xs text-negative">{error}</span>}
                <SaveButton pending={pending} saved={saved} />
              </div>
            }
          />
          <div className="grid gap-4 p-5 md:grid-cols-2">
            {API_GROUPS.map((g) => {
              const t = tests[g.id];
              return (
                <div key={g.id} id={`api-${g.id}`} className="flex scroll-mt-4 flex-col gap-3 rounded-lg border p-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">{g.title}</h3>
                    <a href={g.guide} target="_blank" rel="noreferrer" className="text-[11px] text-accent hover:underline">
                      管理画面
                    </a>
                  </div>
                  {g.note && <p className="text-[11px] leading-relaxed text-muted-foreground">{g.note}</p>}
                  {g.steps && (
                    <details className="rounded-md border bg-muted/30 px-3 py-2 text-[11px] leading-relaxed">
                      <summary className="cursor-pointer font-medium text-accent">キーの取り方（手順）</summary>
                      <ol className="mt-2 list-decimal space-y-1 pl-4">
                        {g.steps.map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ol>
                    </details>
                  )}
                  {g.fields.map((f) => (
                    <Field
                      key={f.key}
                      label={f.label}
                      hint={status[f.key] ? `登録済み：${status[f.key]}（変えるときだけ入力）` : "未登録"}
                    >
                      <Input
                        name={f.key}
                        type={f.secret ? "password" : "text"}
                        autoComplete="off"
                        placeholder={f.key === "rakutenReferer" ? "https://..." : f.key === "amazonPartnerTag" ? "xxxx-22" : ""}
                      />
                      {status[f.key] && (
                        <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                          <input type="checkbox" name={`clear_${f.key}`} className="size-3.5" />
                          削除する
                        </label>
                      )}
                    </Field>
                  ))}
                  <div className="mt-auto flex flex-col gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={t === "running"}
                      onClick={async () => {
                        setTests((x) => ({ ...x, [g.id]: "running" }));
                        const r = await testApiConnection(g.id);
                        setTests((x) => ({ ...x, [g.id]: r }));
                      }}
                    >
                      {t === "running" ? "確認中…" : "接続テスト（保存後に押してください）"}
                    </Button>
                    {t && t !== "running" && (
                      <p className={`text-[11px] break-all ${t.ok ? "text-positive" : "text-negative"}`}>{t.message}</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </form>
      <ResearchDefaults settings={settings} />
      <PipelineSettings settings={settings} />
      <EbaySellSettings settings={settings} credentials={status} />
      <NotifySettings settings={settings} credentials={status} />
    </div>
  );
}

function ResearchDefaults({ settings }: { settings: AppSettings }) {
  const [pending, start] = useTransition();
  const [saved, flash] = useSaved();
  return (
    <form
      action={(fd) =>
        start(async () => {
          await saveResearchDefaults(fd);
          flash();
        })
      }
    >
      <Card>
        <CardHeader
          title="自動リサーチの計算方法"
          description="eBay の相場の取り方と、重量・国内送料が分からないときの目安"
          action={<SaveButton pending={pending} saved={saved} />}
        />
        <div className="grid gap-5 p-5 md:grid-cols-3">
          <Field label="eBay 相場の基準" hint="出品中の価格（送料込み）のうち、どの値を販売価格とみなすか">
            <Select name="ebayPriceBasis" defaultValue={settings.ebayPriceBasis}>
              <option value="p25">安い方から25%（控えめ・おすすめ）</option>
              <option value="median">中央値</option>
            </Select>
          </Field>
          <Field label="重量の目安（g）" hint="自動リサーチで最初に入る重量">
            <Input name="defaultWeightG" type="number" defaultValue={settings.defaultWeightG} />
          </Field>
          <Field
            label="国内送料の概算（円）"
            hint="「送料別」で金額が API から取れず、ストアの送料も覚えていない商品に足す送料です。足りないと利益が多く見えるので、高めにしておくのがおすすめです"
          >
            <Input name="defaultDomesticShippingJpy" type="number" defaultValue={settings.defaultDomesticShippingJpy} />
          </Field>
          <Field
            label="除外するワード（いつもの値）"
            hint="自動リサーチで、商品名にこの言葉が入っている商品を除きます。スペース区切り"
            className="md:col-span-3"
          >
            <Input name="excludeWords" defaultValue={settings.excludeWords} />
          </Field>
          <Field
            label="AI 調査員のモデル"
            hint="二重チェックに使う Claude のモデル。正確さと料金のバランスで選んでください（1回のリサーチで最大20件チェック）"
          >
            <Select name="aiVerifyModel" defaultValue={settings.aiVerifyModel}>
              {AI_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Card>
    </form>
  );
}

type Policies = { fulfillment: { id: string; name: string; summary: string }[]; payment: { id: string; name: string; summary: string }[]; return: { id: string; name: string; summary: string }[] };

function EbaySellSettings({ settings, credentials }: { settings: AppSettings; credentials: Record<string, string | null> }) {
  const [pending, start] = useTransition();
  const [saved, flash] = useSaved();
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [ruName, setRuName] = useState(credentials.ebayRuName ?? "");
  const [pasted, setPasted] = useState("");
  const [policies, setPolicies] = useState<Policies | null>(null);
  const connected = !!credentials.ebayRefreshToken;
  const loc = (() => {
    try {
      return settings.ebayLocationJson ? (JSON.parse(settings.ebayLocationJson) as { postalCode: string; stateOrProvince: string; city: string }) : null;
    } catch {
      return null;
    }
  })();
  const policySet = !!(settings.ebayFulfillmentPolicyId && settings.ebayPaymentPolicyId && settings.ebayReturnPolicyId);
  const run = (fn: () => Promise<void>) =>
    start(async () => {
      setError(null);
      setInfo(null);
      try {
        await fn();
      } catch (e) {
        setError(e instanceof Error ? e.message : "失敗しました");
      }
    });

  return (
    <form
      id="ebay-sell"
      action={(fd) =>
        run(async () => {
          const r = await saveEbaySellSettings(fd);
          if (r.error) return setError(r.error);
          flash();
        })
      }
    >
      <Card>
        <CardHeader
          title="eBay 出品の連携"
          description="あなたの eBay アカウントに下書きを保存し、「出品OK」を押したときだけ公開するための設定です。手順は「API キーの登録手順」の 6 をご覧ください"
          action={
            <div className="flex items-center gap-3">
              {error && <span className="max-w-md text-xs text-negative">{error}</span>}
              {info && <span className="text-xs text-positive">{info}</span>}
              <SaveButton pending={pending} saved={saved} />
            </div>
          }
        />
        <div className="flex flex-col gap-5 p-5">
          <section className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold text-muted-foreground">① eBay アカウントの連携</h3>
            {connected ? (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span className="text-positive">✓ 連携済み</span>
                {settings.ebayRefreshExpiresAt && (
                  <span className="text-xs text-muted-foreground">
                    有効期限 {new Date(settings.ebayRefreshExpiresAt).toLocaleDateString("ja-JP")}（期限が来たらもう一度ログインしてください）
                  </span>
                )}
                <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => run(async () => disconnectEbay())}>
                  連携を解除
                </Button>
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="RuName（eBay Redirect URL name）" hint="eBay 開発者サイトの「User Tokens」で作った名前">
                  <div className="flex gap-2">
                    <Input value={ruName} onChange={(e) => setRuName(e.target.value)} placeholder="Taro_Yamada-TaroYama-ebayre-xxxxx" />
                    <Button
                      type="button"
                      size="sm"
                      disabled={pending}
                      onClick={() =>
                        run(async () => {
                          const r = await startEbayConnect(ruName);
                          if (r.error) return setError(r.error);
                          window.open(r.url, "_blank", "noopener");
                          setInfo("開いたページで eBay にログインし、「同意する（Agree）」を押してください");
                        })
                      }
                    >
                      eBay にログイン
                    </Button>
                  </div>
                </Field>
                <Field label="ログイン後に表示されたページの URL" hint="アドレス欄の URL（code= を含む）をそのまま貼って「連携する」。5分以内に行ってください">
                  <div className="flex gap-2">
                    <Input value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="https://…?code=…" />
                    <Button
                      type="button"
                      size="sm"
                      disabled={pending || !pasted.trim()}
                      onClick={() =>
                        run(async () => {
                          const r = await finishEbayConnect(pasted);
                          if (r.error) return setError(r.error);
                          setPasted("");
                          setInfo("連携できました");
                        })
                      }
                    >
                      連携する
                    </Button>
                  </div>
                </Field>
              </div>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <div className="flex items-center gap-3">
              <h3 className="text-xs font-semibold text-muted-foreground">② ビジネスポリシー（送料・支払い・返品）</h3>
              {policySet && !policies && <span className="text-xs text-positive">✓ 設定済み</span>}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending || !connected}
                onClick={() =>
                  run(async () => {
                    const r = await loadEbayPolicies();
                    if (r.error) return setError(r.error);
                    setPolicies(r.policies!);
                    if (!r.policies!.fulfillment.length) setError("eBay にビジネスポリシーがまだありません。eBay の Seller Hub で作ってください");
                  })
                }
              >
                eBay から読み込む
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              利益計算は「送料込みの価格（送料無料）」で出しているので、送料のポリシーは送料無料（Free shipping）のものを選んでください。
            </p>
            {policies && (
              <div className="grid gap-3 md:grid-cols-3">
                {(
                  [
                    ["fulfillmentPolicyId", "送料（発送）", policies.fulfillment, settings.ebayFulfillmentPolicyId],
                    ["paymentPolicyId", "支払い", policies.payment, settings.ebayPaymentPolicyId],
                    ["returnPolicyId", "返品", policies.return, settings.ebayReturnPolicyId],
                  ] as const
                ).map(([name, label, list, current]) => (
                  <Field key={name} label={label}>
                    <Select name={name} defaultValue={current ?? list[0]?.id ?? ""}>
                      {list.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {p.summary ? `（${p.summary}）` : ""}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ))}
              </div>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold text-muted-foreground">③ 発送元（商品をいったん届けて、梱包・発送する場所）</h3>
            <div className="grid gap-3 md:grid-cols-3">
              <Field label="郵便番号">
                <Input name="postalCode" defaultValue={loc?.postalCode ?? ""} placeholder="123-4567" />
              </Field>
              <Field label="都道府県（ローマ字）">
                <Input name="stateOrProvince" defaultValue={loc?.stateOrProvince ?? ""} placeholder="Tokyo" />
              </Field>
              <Field label="市区町村（ローマ字）">
                <Input name="city" defaultValue={loc?.city ?? ""} placeholder="Setagaya-ku" />
              </Field>
            </div>
            <p className="text-[11px] text-muted-foreground">
              eBay の出品ページには市区町村と国（Japan）だけが表示されます。番地は入れません。
            </p>
          </section>
        </div>
      </Card>
    </form>
  );
}

function NotifySettings({ settings, credentials }: { settings: AppSettings; credentials: Record<string, string | null> }) {
  const [pending, start] = useTransition();
  const [saved, flash] = useSaved();
  const [error, setError] = useState<string | null>(null);
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null);
  return (
    <form
      id="notify"
      action={(fd) =>
        start(async () => {
          setError(null);
          const r = await saveNotifySettings(fd);
          if (r.error) return setError(r.error);
          flash();
        })
      }
    >
      <Card>
        <CardHeader
          title="売れ行きチェックと通知"
          description="eBay の注文を一定間隔で確認し、売れたら「売れた → 仕入れ待ち」に進めて、メールや Discord で知らせます（アプリ起動中のみ・eBay 出品の連携が必要）"
          action={
            <div className="flex items-center gap-3">
              {error && <span className="max-w-md text-xs text-negative">{error}</span>}
              <SaveButton pending={pending} saved={saved} />
            </div>
          }
        />
        <div className="grid gap-4 p-5 md:grid-cols-2">
          <Switch name="salesWatch" defaultChecked={settings.salesWatch} label="売れ行きチェックをする" hint="eBay 出品の連携が済んでいるときだけ動きます" />
          <Field label="確認する間隔（分）" hint="5〜1440 分（おすすめ 15 分）">
            <Input name="salesIntervalMin" type="number" min={5} max={1440} defaultValue={settings.salesIntervalMin} />
          </Field>
          <Field
            label="送信に使う Gmail アドレス"
            hint={credentials.smtpUser ? `登録済み：${credentials.smtpUser}` : "通知メールを送るための Gmail（受け取りと同じでも OK）"}
          >
            <Input name="smtpUser" type="email" placeholder="you@gmail.com" />
          </Field>
          <Field
            label="Gmail のアプリパスワード（16文字）"
            hint={credentials.smtpPass ? `登録済み：${credentials.smtpPass}（変えるときだけ入力）` : "ふだんのパスワードではありません。作り方は手順書の 7 をご覧ください"}
          >
            <Input name="smtpPass" type="password" autoComplete="off" placeholder="abcd efgh ijkl mnop" />
          </Field>
          <Field label="通知を受け取るメールアドレス" hint="空欄なら送信元の Gmail に届きます。スマホのメールでも OK">
            <Input name="notifyEmailTo" type="email" defaultValue={settings.notifyEmailTo ?? ""} />
          </Field>
          <Field
            label="Discord の Webhook URL（任意）"
            hint={credentials.discordWebhookUrl ? `登録済み：${credentials.discordWebhookUrl}（変えるときだけ入力）` : "スマホの Discord に通知したいとき"}
          >
            <Input name="discordWebhookUrl" type="password" autoComplete="off" placeholder="https://discord.com/api/webhooks/…" />
          </Field>
          <div className="flex flex-wrap items-center gap-4 md:col-span-2">
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <input type="checkbox" name="clear_smtp" /> Gmail の登録を削除する
            </label>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <input type="checkbox" name="clear_discordWebhookUrl" /> Discord の登録を削除する
            </label>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  setTest(null);
                  setTest(await testNotify());
                })
              }
            >
              テスト通知を送る（保存後に押してください）
            </Button>
            {test && <span className={`text-xs ${test.ok ? "text-positive" : "text-negative"}`}>{test.message}</span>}
          </div>
        </div>
      </Card>
    </form>
  );
}

function PipelineSettings({ settings }: { settings: AppSettings }) {
  const [pending, start] = useTransition();
  const [saved, flash] = useSaved();
  const [error, setError] = useState<string | null>(null);
  const model = AI_MODELS.find((m) => m.id === settings.aiVerifyModel) ?? AI_MODELS[0];
  return (
    <form
      id="pipeline"
      action={(fd) =>
        start(async () => {
          setError(null);
          const res = await savePipelineSettings(fd);
          if (res.error) return setError(res.error);
          flash();
        })
      }
    >
      <Card>
        <CardHeader
          title="自動処理（検証 → 利益計算）"
          description="保存した商品を「候補 → 検証済 → 利益OK」へ自動で進めます。アプリを起動している間だけ動きます。出品と購入は自動ではしません"
          action={
            <div className="flex items-center gap-3">
              {error && <span className="text-xs text-negative">{error}</span>}
              <SaveButton pending={pending} saved={saved} />
            </div>
          }
        />
        <div className="grid gap-4 p-5 md:grid-cols-2">
          <Switch
            name="pipelineAuto"
            defaultChecked={settings.pipelineAuto}
            label="一定の間隔で自動実行する"
            hint="オフでも「保存した商品」画面のボタンでいつでも実行できます"
          />
          <Field label="実行する間隔（分）" hint="5〜1440 分。為替や仕入れ値が変わったときの再計算もこの間隔で行います">
            <Input name="pipelineIntervalMin" type="number" min={5} max={1440} defaultValue={settings.pipelineIntervalMin} />
          </Field>
          <Switch
            name="pipelineAiVerify"
            defaultChecked={settings.pipelineAiVerify}
            label="同じ商品かの確認に AI を使う（有料）"
            hint={`JAN コードで一致しない商品を AI 調査員が確認します。1件 約${model.yenPerCheck}円（${model.label.split("（")[0]}）。同じ商品を2回は聞きません`}
          />
          <Field label="1回に AI で確認する上限（件）" hint="料金の上限の目安。超えた分は次の回に回します">
            <Input name="pipelineAiLimit" type="number" min={0} max={100} defaultValue={settings.pipelineAiLimit} />
          </Field>
        </div>
      </Card>
    </form>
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
