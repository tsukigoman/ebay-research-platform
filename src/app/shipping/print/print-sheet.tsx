"use client";

import { useState } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addressLines } from "@/lib/shipping-rules";

type D = {
  title: string;
  descriptionEn: string;
  quantity: number;
  valueUsd: number;
  orderId: string | null;
  weightG: number;
  shipTo: { fullName: string; addressLine1: string; addressLine2: string | null; city: string; stateOrProvince: string | null; postalCode: string | null; countryCode: string; phone: string | null } | null;
  sender: { name: string; address: string; phone: string };
  error: string | null;
};

/** 宛名ラベルと英語のインボイス（Commercial Invoice）。ブラウザの印刷で紙か PDF に */
export function PrintSheet({ d }: { d: D }) {
  const [desc, setDesc] = useState(d.descriptionEn);
  const [hs, setHs] = useState("");
  const [value, setValue] = useState(d.valueUsd.toFixed(2));
  const [weight, setWeight] = useState(String(Math.round(d.weightG)));
  const to = d.shipTo ? addressLines(d.shipTo) : [];
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="mx-auto max-w-3xl p-6 text-sm">
      <div className="mb-4 flex flex-col gap-3 rounded-lg border bg-card p-4 print:hidden">
        <div className="flex items-center justify-between">
          <div className="font-medium">印刷の前に確認してください</div>
          <Button size="sm" onClick={() => window.print()}>
            <Printer className="size-3.5" />
            印刷する
          </Button>
        </div>
        {d.error && <div className="text-xs text-negative">{d.error}（宛名は eBay の注文ページからコピーしてください）</div>}
        <div className="grid gap-2 text-xs md:grid-cols-2">
          <label className="flex flex-col gap-1 md:col-span-2">
            品名（英語・具体的に）
            <Input value={desc} onChange={(e) => setDesc(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1">
            HS コード（分かれば）
            <Input value={hs} onChange={(e) => setHs(e.target.value)} placeholder="例: 9504.40" />
          </label>
          <label className="flex flex-col gap-1">
            申告価格（USD・実際の販売額）
            <Input value={value} onChange={(e) => setValue(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1">
            重さ（g・梱包込み）
            <Input value={weight} onChange={(e) => setWeight(e.target.value)} />
          </label>
        </div>
        <p className="text-[11px] text-muted-foreground">申告価格は実際の販売額を書いてください（低く書くのは違法です）。SpeedPAK などでラベルが発行される場合は、インボイスだけ使ってください。</p>
      </div>

      {/* 宛名ラベル */}
      <section className="mb-8 rounded-md border-2 border-black p-5 text-black">
        <div className="text-[10px] font-semibold">FROM</div>
        <div className="mb-3 text-xs whitespace-pre-line">
          {d.sender.name || "（差出人の名前）"}
          {"\n"}
          {d.sender.address || "（差出人の住所）"}
          {d.sender.phone && `\nTEL: ${d.sender.phone}`}
        </div>
        <div className="text-[10px] font-semibold">SHIP TO</div>
        <div className="text-lg leading-snug font-semibold">
          {to.length ? to.map((l, i) => <div key={i}>{l}</div>) : <div>（宛名）</div>}
        </div>
        {d.shipTo?.phone && <div className="mt-1 text-sm">TEL: {d.shipTo.phone}</div>}
        {d.orderId && <div className="mt-2 text-[10px]">eBay Order: {d.orderId}</div>}
      </section>

      {/* インボイス */}
      <section className="break-before-page text-black">
        <h1 className="mb-3 text-center text-xl font-bold tracking-wide">COMMERCIAL INVOICE</h1>
        <div className="mb-3 grid grid-cols-2 gap-4 text-xs">
          <div>
            <div className="font-semibold">Shipper / Exporter</div>
            <div className="whitespace-pre-line">
              {d.sender.name}
              {"\n"}
              {d.sender.address}
              {d.sender.phone && `\nTEL: ${d.sender.phone}`}
            </div>
          </div>
          <div>
            <div className="font-semibold">Consignee</div>
            {to.map((l, i) => (
              <div key={i}>{l}</div>
            ))}
            {d.shipTo?.phone && <div>TEL: {d.shipTo.phone}</div>}
          </div>
        </div>
        <div className="mb-3 grid grid-cols-3 gap-2 text-xs">
          <div>Date: {today}</div>
          <div>Invoice No: {d.orderId ?? "-"}</div>
          <div>Reason for export: Sale (Merchandise)</div>
        </div>
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-y border-black">
              <th className="p-1 text-left">Description</th>
              <th className="p-1">HS Code</th>
              <th className="p-1">Origin</th>
              <th className="p-1">Qty</th>
              <th className="p-1">Unit Value (USD)</th>
              <th className="p-1">Total (USD)</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-black">
              <td className="p-1">{desc}</td>
              <td className="p-1 text-center">{hs || "-"}</td>
              <td className="p-1 text-center">Japan</td>
              <td className="p-1 text-center">{d.quantity}</td>
              <td className="p-1 text-right">{(Number(value) / d.quantity).toFixed(2)}</td>
              <td className="p-1 text-right">{Number(value).toFixed(2)}</td>
            </tr>
          </tbody>
        </table>
        <div className="mt-2 grid grid-cols-2 text-xs">
          <div>Total gross weight: {weight} g</div>
          <div className="text-right font-semibold">Total value: USD {Number(value).toFixed(2)}</div>
        </div>
        <p className="mt-6 text-xs">I declare that the above information is true and correct to the best of my knowledge.</p>
        <div className="mt-8 w-64 border-t border-black pt-1 text-xs">Signature: {d.sender.name}</div>
      </section>
    </div>
  );
}
