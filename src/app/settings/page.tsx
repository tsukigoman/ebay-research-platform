import { Suspense } from "react";
import { connection } from "next/server";
import { PageHeader } from "@/components/page-header";
import { getCredentialStatus } from "@/lib/credentials";
import { getSettingsBundle } from "@/lib/data";
import { listStoreShipping } from "@/lib/store-shipping";
import { SettingsView } from "./settings-view";

async function SettingsData() {
  await connection();
  const bundle = getSettingsBundle();
  return <SettingsView bundle={bundle} credentials={getCredentialStatus()} storeShipping={listStoreShipping()} />;
}

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="設定" description="API キー・為替・手数料・送料表をここで管理します（API キーはページの下の方）" />
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">読み込み中…</div>}>
        <SettingsData />
      </Suspense>
    </>
  );
}
