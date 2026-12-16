"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ExternalLink, RefreshCw } from "lucide-react";
import { checkSalesNow } from "@/app/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usd } from "@/lib/utils";

type Order = {
  id: number;
  productId: number | null;
  orderId: string;
  title: string;
  quantity: number;
  totalUsd: number;
  orderedAt: string;
  cancelled: boolean;
  notifyResult: string | null;
};

export function SalesView({
  orders,
  connected,
  notifyConfigured,
  watch,
}: {
  orders: Order[];
  connected: boolean;
  notifyConfigured: boolean;
  watch: { on: boolean; interval: number; lastAt: string | null; lastResult: string | null };
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const last = (() => {
    try {
      return watch.lastResult ? (JSON.parse(watch.lastResult) as { newOrders: number; errors: string[]; skipped?: string }) : null;
    } catch {
      return null;
    }
  })();
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5 p-6">
      <Card className="flex flex-col gap-2 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-medium">売れ行きチェック</div>
            <div className="text-[11px] text-muted-foreground">
              {!connected
                ? "eBay 出品の連携がまだです"
                : watch.on
                  ? `${watch.interval}分ごとに eBay の注文を確認しています（アプリ起動中のみ）`
                  : "自動の確認はオフです"}
              {watch.lastAt && `・前回の確認 ${new Date(watch.lastAt).toLocaleString("ja-JP")}`}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/settings#notify" className="text-[11px] text-accent hover:underline">
              設定
            </Link>
            <Button
              size="sm"
              disabled={pending || !connected}
              onClick={() =>
                start(async () => {
                  const r = await checkSalesNow();
                  setMsg(
                    r.skipped ??
                      [r.newOrders ? `${r.newOrders}件売れました${r.notified.length ? `（${r.notified.join("・")}で通知）` : ""}` : "新しい注文はありません", ...r.errors].join(" / "),
                  );
                })
              }
            >
              <RefreshCw className="size-3.5" />
              {pending ? "確認中…" : "今すぐ確認"}
            </Button>
          </div>
        </div>
        {!notifyConfigured && (
          <div className="text-[11px] text-warning">
            通知先（Gmail・Discord）が未設定です。売れても画面にしか出ません →{" "}
            <Link href="/settings#notify" className="underline">
              設定する
            </Link>
          </div>
        )}
        {(msg || last?.errors?.length) && <div className="text-[11px] text-muted-foreground">{msg ?? `前回：${last!.errors.join(" / ")}`}</div>}
      </Card>

      <Card className="overflow-hidden">
        <div className="border-b px-4 py-2.5 text-sm font-medium">売れた商品</div>
        {orders.length === 0 ? (
          <p className="px-4 py-10 text-center text-xs text-muted-foreground">まだ売れた商品はありません</p>
        ) : (
          <ul className="divide-y">
            {orders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium" title={o.title}>
                    {o.title}
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {new Date(o.orderedAt).toLocaleString("ja-JP")}・数量 {o.quantity}・{usd(o.totalUsd)}
                    {o.notifyResult && `・通知：${o.notifyResult}`}
                  </div>
                </div>
                {o.cancelled ? (
                  <Badge tone="negative">キャンセル</Badge>
                ) : o.productId ? (
                  <Badge tone="warning">仕入れ待ち</Badge>
                ) : (
                  <Badge>アプリ外の出品</Badge>
                )}
                <a
                  href={`https://www.ebay.com/mesh/ord/details?orderid=${encodeURIComponent(o.orderId)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                >
                  <ExternalLink className="size-3" />
                  注文
                </a>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
