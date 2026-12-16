"use client";

import { useState, useTransition } from "react";
import { Check, ExternalLink, RefreshCw, ShoppingCart } from "lucide-react";
import { markPurchasedAction, recheckSupplierNow } from "@/app/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { VERDICT_TEXT } from "@/lib/purchase-rules";
import type { RecheckResult } from "@/lib/purchase";
import { PLATFORM_LABEL, type ProductRow } from "@/lib/types";
import { cn, usd, yen } from "@/lib/utils";

type Item = {
  row: ProductRow;
  order: { orderId: string; totalUsd: number; orderedAt: string; quantity: number } | null;
  purchase: { priceJpy: number; shippingJpy: number; supplierOrderNo: string | null; profitJpy: number | null; purchasedAt: string } | null;
};

export function PurchaseView({ items }: { items: Item[] }) {
  const waiting = items.filter((i) => i.row.status !== "purchased");
  const done = items.filter((i) => i.row.status === "purchased");
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5 p-6">
      <Card className="p-4 text-xs text-muted-foreground">
        ① 「価格・在庫を確認」で仕入れ先を公式 API で確認 → ② 「仕入れ先を開く」でお店のページを開き、<b className="text-foreground">お届け先をご自宅にして、ご自身でカートに入れて購入</b> → ③ 「購入しました」で記録します。
        <br />
        お店のページの自動操作（カートに入れる等）は、お店の規約違反やアカウント停止のおそれがあるため行いません。お店から買い手へ直接送る形は eBay のルールで禁止されています。
      </Card>
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">仕入れ待ち（{waiting.length}）</h2>
        {waiting.length === 0 && <Card className="px-4 py-10 text-center text-xs text-muted-foreground">仕入れ待ちの商品はありません</Card>}
        {waiting.map((i) => (
          <PurchaseCard key={i.row.id} item={i} />
        ))}
      </section>
      {done.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">仕入れ済（{done.length}）</h2>
          <Card className="divide-y">
            {done.map((i) => (
              <div key={i.row.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1 truncate">{i.row.title}</div>
                {i.purchase && (
                  <span className="text-xs text-muted-foreground">
                    {new Date(i.purchase.purchasedAt).toLocaleDateString("ja-JP")}・{yen(i.purchase.priceJpy + i.purchase.shippingJpy)}
                    {i.purchase.supplierOrderNo && `・${i.purchase.supplierOrderNo}`}
                  </span>
                )}
                {i.purchase?.profitJpy != null && (
                  <span className={cn("font-mono text-sm font-semibold", i.purchase.profitJpy >= 0 ? "text-positive" : "text-negative")}>
                    {yen(i.purchase.profitJpy)}
                  </span>
                )}
              </div>
            ))}
          </Card>
        </section>
      )}
    </div>
  );
}

function PurchaseCard({ item }: { item: Item }) {
  const { row: r, order } = item;
  const [pending, start] = useTransition();
  const [check, setCheck] = useState<RecheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const [price, setPrice] = useState(String(r.source.priceJpy));
  const [ship, setShip] = useState(String(r.source.domesticShippingJpy));
  const [orderNo, setOrderNo] = useState("");
  const [url, setUrl] = useState(r.source.url ?? "");
  const tone = check ? (check.verdict === "ok" ? "positive" : check.verdict === "price_up" ? "warning" : "negative") : null;

  return (
    <Card className="flex flex-col gap-3 p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-medium">{r.title}</div>
          <div className="mt-1 text-xs text-muted-foreground">
            {order ? (
              <>
                {new Date(order.orderedAt).toLocaleString("ja-JP")} に売れました・{usd(order.totalUsd)}・数量 {order.quantity}・
                <a
                  className="text-accent hover:underline"
                  href={`https://www.ebay.com/mesh/ord/details?orderid=${encodeURIComponent(order.orderId)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  eBay の注文
                </a>
              </>
            ) : (
              "eBay の注文情報なし（手で状態を変えた商品）"
            )}
          </div>
        </div>
        <Badge tone="warning">仕入れ待ち</Badge>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge tone="accent">{PLATFORM_LABEL[r.source.platform]}</Badge>
        <span>
          仕入れ値 {yen(r.source.priceJpy)}＋送料 {yen(r.source.domesticShippingJpy)}・純利益の見込み{" "}
          <b className={(r.result.profitJpy ?? 0) >= 0 ? "text-positive" : "text-negative"}>{yen(r.result.profitJpy)}</b>
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const res = await recheckSupplierNow(r.id);
              if ("error" in res) setError(res.error);
              else {
                setCheck(res);
                // 今の価格を「購入しました」の初期値にする
                if (res.newPriceJpy !== null) setPrice(String(res.newPriceJpy));
              }
            })
          }
        >
          <RefreshCw className="size-3.5" />
          {pending ? "確認中…" : "価格・在庫を確認"}
        </Button>
        {r.source.url && (
          <a href={r.source.url} target="_blank" rel="noreferrer">
            <Button size="sm" variant="outline">
              <ExternalLink className="size-3.5" />
              仕入れ先を開く
            </Button>
          </a>
        )}
        <Button size="sm" onClick={() => setForm((v) => !v)}>
          <ShoppingCart className="size-3.5" />
          購入しました
        </Button>
      </div>

      {error && <div className="text-xs text-negative">{error}</div>}
      {check && (
        <div className="flex flex-col gap-2 rounded-md border p-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={tone!}>{VERDICT_TEXT[check.verdict]}</Badge>
            {check.newPriceJpy !== null && (
              <span>
                今の価格 {yen(check.newPriceJpy)}
                {check.newPriceJpy !== check.oldPriceJpy && `（保存時 ${yen(check.oldPriceJpy)}）`}・純利益 {yen(check.profitJpy)}
              </span>
            )}
          </div>
          {check.alternatives.length > 0 && (
            <div>
              <div className="mb-1 text-muted-foreground">ほかの仕入れ先（在庫あり・送料込みの安い順）</div>
              <ul className="flex flex-col gap-1">
                {check.alternatives.map((a) => (
                  <li key={a.url} className="flex items-center gap-2">
                    <Badge>{PLATFORM_LABEL[a.platform as keyof typeof PLATFORM_LABEL] ?? a.platform}</Badge>
                    <a href={a.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-accent hover:underline" title={a.title}>
                      {a.shop ? `${a.shop}：` : ""}
                      {a.title}
                    </a>
                    <span className="font-mono whitespace-nowrap">
                      {yen(a.totalJpy)}
                      {!a.shippingKnown && <span className="text-muted-foreground">（送料概算）</span>}
                    </span>
                    <button type="button" className="whitespace-nowrap text-accent hover:underline" onClick={() => { setUrl(a.url); setPrice(String(a.priceJpy)); setForm(true); }}>
                      ここで買う
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {check.errors.map((e) => (
            <div key={e} className="text-warning">
              ⚠ {e}
            </div>
          ))}
        </div>
      )}

      {form && (
        <div className="grid gap-3 rounded-md border bg-muted/30 p-3 md:grid-cols-2">
          <Field label="購入した金額（円・商品代）">
            <Input type="number" value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
          <Field label="国内送料（円）">
            <Input type="number" value={ship} onChange={(e) => setShip(e.target.value)} />
          </Field>
          <Field label="お店の注文番号（任意）">
            <Input value={orderNo} onChange={(e) => setOrderNo(e.target.value)} />
          </Field>
          <Field label="買ったお店の URL" hint="別のお店で買ったときは書き換えてください">
            <Input value={url} onChange={(e) => setUrl(e.target.value)} />
          </Field>
          <div className="flex items-center gap-3 md:col-span-2">
            <Button
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const res = await markPurchasedAction(r.id, { priceJpy: Number(price), shippingJpy: Number(ship), supplierOrderNo: orderNo, memo: "", supplierUrl: url });
                  if (res.error) setError(res.error);
                })
              }
            >
              <Check className="size-3.5" />
              記録して「仕入れ済」にする
            </Button>
            <span className="text-[11px] text-muted-foreground">購入を終えてから押してください</span>
          </div>
        </div>
      )}
    </Card>
  );
}
