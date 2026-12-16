import { Suspense } from "react";
import { connection } from "next/server";
import { PageHeader } from "@/components/page-header";
import { getShippingQueue } from "@/lib/shipping";
import { getSettingsBundle } from "@/lib/data";
import { ShippingView } from "./shipping-view";

async function ShippingData() {
  await connection();
  const s = getSettingsBundle().settings;
  return (
    <ShippingView
      items={getShippingQueue()}
      sender={{ name: s.senderName ?? "", address: s.senderAddress ?? "", phone: s.senderPhone ?? "" }}
    />
  );
}

export default function ShippingPage() {
  return (
    <>
      <PageHeader title="入荷・発送" description="仕入れた商品が届いたら入荷へ。宛名・インボイスを印刷して発送し、追跡番号を eBay に登録します" />
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">読み込み中…</div>}>
        <ShippingData />
      </Suspense>
    </>
  );
}
