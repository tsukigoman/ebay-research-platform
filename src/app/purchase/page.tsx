import { Suspense } from "react";
import { connection } from "next/server";
import { PageHeader } from "@/components/page-header";
import { getPurchaseQueue } from "@/lib/purchase";
import { PurchaseView } from "./purchase-view";

async function PurchaseData() {
  await connection();
  return <PurchaseView items={getPurchaseQueue()} />;
}

export default function PurchasePage() {
  return (
    <>
      <PageHeader title="仕入れ" description="売れた商品の仕入れ先を確認して、購入ボタンはあなたが押します" />
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">読み込み中…</div>}>
        <PurchaseData />
      </Suspense>
    </>
  );
}
