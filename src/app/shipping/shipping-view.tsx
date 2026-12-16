"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Check, ExternalLink, PackageCheck, Printer, Send } from "lucide-react";
import { markReceivedAction, markShippedAction, saveSenderSettings, setInboundAction } from "@/app/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { INBOUND_CARRIERS, SHIP_METHODS, inboundTrackingUrl } from "@/lib/shipping-rules";
import type { ProductRow } from "@/lib/types";

type Item = {
  row: ProductRow;
  orderId: string | null;
  purchase: { purchasedAt: string; inboundCarrier: string | null; inboundTracking: string | null; receivedAt: string | null; supplierOrderNo: string | null } | null;
  shipment: { carrierCode: string; trackingNumber: string | null; uploaded: boolean; shippedAt: string } | null;
};

export function ShippingView({ items, sender }: { items: Item[]; sender: { name: string; address: string; phone: string } }) {
  const inbound = items.filter((i) => i.row.status === "purchased");
  const toShip = items.filter((i) => i.row.status === "received");
  const shipped = items.filter((i) => i.row.status === "shipped");
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 p-6">
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">① 入荷待ち（{inbound.length}）</h2>
        {inbound.length === 0 && <Empty text="入荷待ちの商品はありません" />}
        {inbound.map((i) => (
          <InboundCard key={i.row.id} item={i} />
        ))}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">② 発送待ち（{toShip.length}）</h2>
        {toShip.length === 0 && <Empty text="発送待ちの商品はありません" />}
        {toShip.map((i) => (
          <ShipCard key={i.row.id} item={i} senderReady={!!(sender.name && sender.address)} />
        ))}
      </section>
      <SenderForm sender={sender} />
      {shipped.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">発送済（{shipped.length}）</h2>
          <Card className="divide-y">
            {shipped.map((i) => (
              <div key={i.row.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1 truncate">{i.row.title}</div>
                {i.shipment && (
                  <span className="text-xs text-muted-foreground">
                    {new Date(i.shipment.shippedAt).toLocaleDateString("ja-JP")}・{i.shipment.carrierCode === "AUTO" ? "配送サービス" : i.shipment.carrierCode}
                    {i.shipment.trackingNumber && `・${i.shipment.trackingNumber}`}
                  </span>
                )}
                {i.shipment?.uploaded && <Badge tone="positive">eBay に登録済み</Badge>}
              </div>
            ))}
          </Card>
        </section>
      )}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <Card className="px-4 py-8 text-center text-xs text-muted-foreground">{text}</Card>;
}

function InboundCard({ item }: { item: Item }) {
  const p = item.purchase;
  const [pending, start] = useTransition();
  const [carrier, setCarrier] = useState(p?.inboundCarrier ?? "yamato");
  const [tracking, setTracking] = useState(p?.inboundTracking ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const link = inboundTrackingUrl(p?.inboundCarrier ?? null, p?.inboundTracking ?? null);
  return (
    <Card className="flex flex-col gap-3 p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-medium">{item.row.title}</div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            {p ? `${new Date(p.purchasedAt).toLocaleDateString("ja-JP")} に購入` : "購入の記録なし"}
            {p?.supplierOrderNo && `・注文番号 ${p.supplierOrderNo}`}
            {item.row.source.url && (
              <>
                ・
                <a href={item.row.source.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                  仕入れ先
                </a>
              </>
            )}
          </div>
        </div>
        <Badge tone="accent">仕入れ済</Badge>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="配送会社">
          <Select value={carrier} onChange={(e) => setCarrier(e.target.value)}>
            {Object.entries(INBOUND_CARRIERS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="追跡番号（お店からの発送メールに書いてあります）">
          <Input value={tracking} onChange={(e) => setTracking(e.target.value)} className="w-64" />
        </Field>
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await setInboundAction(item.row.id, carrier, tracking);
              if (r.error) setError(r.error);
              else setSaved(true);
            })
          }
        >
          {saved ? <Check className="size-3.5" /> : null}
          保存
        </Button>
        {link && (
          <a href={link} target="_blank" rel="noreferrer">
            <Button size="sm" variant="outline">
              <ExternalLink className="size-3.5" />
              配送状況を見る
            </Button>
          </a>
        )}
        <Button
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await markReceivedAction(item.row.id);
              if (r.error) setError(r.error);
            })
          }
        >
          <PackageCheck className="size-3.5" />
          届いた（入荷にする）
        </Button>
      </div>
      {error && <div className="text-xs text-negative">{error}</div>}
    </Card>
  );
}

function ShipCard({ item, senderReady }: { item: Item; senderReady: boolean }) {
  const [pending, start] = useTransition();
  const [method, setMethod] = useState<string>("auto");
  const [tracking, setTracking] = useState("");
  const [error, setError] = useState<string | null>(null);
  const needsTracking = SHIP_METHODS.find((m) => m.id === method)?.code !== null;
  return (
    <Card className="flex flex-col gap-3 p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-medium">{item.row.title}</div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            {item.purchase?.receivedAt && `${new Date(item.purchase.receivedAt).toLocaleDateString("ja-JP")} に入荷`}
            {item.orderId && (
              <>
                ・
                <a
                  href={`https://www.ebay.com/mesh/ord/details?orderid=${encodeURIComponent(item.orderId)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-accent hover:underline"
                >
                  eBay の注文
                </a>
              </>
            )}
          </div>
        </div>
        <Badge tone="warning">入荷</Badge>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/shipping/print?id=${item.row.id}`} target="_blank">
          <Button size="sm" variant="outline">
            <Printer className="size-3.5" />
            宛名ラベル・インボイスを印刷
          </Button>
        </Link>
        {!senderReady && <span className="text-[11px] text-warning">下の「差出人（英語）」を先に入れてください</span>}
      </div>
      <div className="flex flex-wrap items-end gap-2 rounded-md border bg-muted/30 p-3">
        <Field label="発送方法">
          <Select value={method} onChange={(e) => setMethod(e.target.value)}>
            {SHIP_METHODS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={needsTracking ? "追跡番号（eBay に登録します）" : "追跡番号（任意・記録用）"}>
          <Input value={tracking} onChange={(e) => setTracking(e.target.value)} className="w-56" />
        </Field>
        <Button
          size="sm"
          disabled={pending || (needsTracking && !tracking.trim())}
          onClick={() => {
            if (needsTracking && !window.confirm(`追跡番号 ${tracking} を eBay に登録し、買い手に発送済みを知らせます。よろしいですか？`)) return;
            start(async () => {
              setError(null);
              const r = await markShippedAction(item.row.id, method, tracking);
              if (r.error) setError(r.error);
            });
          }}
        >
          <Send className="size-3.5" />
          発送しました
        </Button>
      </div>
      {error && <div className="text-xs text-negative">{error}</div>}
    </Card>
  );
}

function SenderForm({ sender }: { sender: { name: string; address: string; phone: string } }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form
      action={(fd) =>
        start(async () => {
          const r = await saveSenderSettings(fd);
          setMsg(r.error ?? "保存しました");
        })
      }
    >
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-medium">差出人（英語）</div>
            <div className="text-[11px] text-muted-foreground">宛名ラベルとインボイスの差出人に使います（ローマ字）</div>
          </div>
          <div className="flex items-center gap-2">
            {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
            <Button type="submit" size="sm" disabled={pending}>
              保存
            </Button>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="名前（例: Taro Yamada）">
            <Input name="senderName" defaultValue={sender.name} />
          </Field>
          <Field label="電話番号（例: +81-90-1234-5678）">
            <Input name="senderPhone" defaultValue={sender.phone} />
          </Field>
          <Field label="住所（例: 1-2-3 Kitazawa, Setagaya-ku, Tokyo 155-0031, JAPAN）" className="md:col-span-2">
            <Textarea name="senderAddress" rows={2} defaultValue={sender.address} />
          </Field>
        </div>
      </Card>
    </form>
  );
}
