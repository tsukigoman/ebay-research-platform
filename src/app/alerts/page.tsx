import { Suspense } from "react";
import { connection } from "next/server";
import { PageHeader } from "@/components/page-header";
import { getSettingsBundle } from "@/lib/data";
import { recentOrders } from "@/lib/sales-watch";
import { getCredentials } from "@/lib/credentials";
import { SalesView } from "./sales-view";

async function AlertsData() {
  await connection();
  const s = getSettingsBundle().settings;
  const c = getCredentials();
  const orders = recentOrders().map((o) => ({
    id: o.id,
    productId: o.productId,
    orderId: o.orderId,
    title: o.title,
    quantity: o.quantity,
    totalUsd: o.totalUsd,
    orderedAt: o.orderedAt,
    cancelled: o.cancelled,
    notifyResult: o.notifyResult,
  }));
  return (
    <SalesView
      orders={orders}
      connected={!!c.ebayRefreshToken}
      notifyConfigured={!!(c.smtpUser && c.smtpPass) || !!c.discordWebhookUrl}
      watch={{ on: s.salesWatch, interval: s.salesIntervalMin, lastAt: s.salesLastCheckAt, lastResult: s.salesLastResult }}
    />
  );
}

export default function AlertsPage() {
  return (
    <>
      <PageHeader title="監視・アラート" description="売れ行きチェック（eBay の注文）と通知" />
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">読み込み中…</div>}>
        <AlertsData />
      </Suspense>
    </>
  );
}
