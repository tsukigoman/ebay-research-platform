import { Bell } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";

export default function AlertsPage() {
  return (
    <>
      <PageHeader title="監視・アラート" />
      <div className="mx-auto max-w-3xl p-6">
        <Card className="flex flex-col items-center gap-3 px-6 py-16 text-center">
          <Bell className="size-6 text-muted-foreground" />
          <p className="text-sm font-medium">在庫・価格の自動監視はフェーズ4で追加します</p>
          <p className="max-w-md text-xs text-muted-foreground">
            出品中の商品について、6時間ごとに仕入れ先の在庫・価格をチェックし、在庫切れ・値上がり・赤字化を
            画面・メール・Discord でお知らせする予定です。
          </p>
        </Card>
      </div>
    </>
  );
}
