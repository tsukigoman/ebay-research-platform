import { Suspense } from "react";
import { connection } from "next/server";
import { PageHeader } from "@/components/page-header";
import { getCredentialStatus } from "@/lib/credentials";
import { getSettingsBundle } from "@/lib/data";
import { SettingsView } from "./settings-view";

async function SettingsData() {
  await connection();
  const bundle = getSettingsBundle();
  return <SettingsView bundle={bundle} credentials={getCredentialStatus()} />;
}

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="送料・手数料設定" description="利益計算に使う料率・送料表・為替をここで管理します" />
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">読み込み中…</div>}>
        <SettingsData />
      </Suspense>
    </>
  );
}
