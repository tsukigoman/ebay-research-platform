import { Suspense } from "react";
import { connection } from "next/server";
import { PageHeader } from "@/components/page-header";
import { getSettingsBundle } from "@/lib/data";
import { Simulator } from "./simulator";

async function SimulatorData() {
  await connection();
  return <Simulator bundle={getSettingsBundle()} />;
}

export default function SimulatorPage() {
  return (
    <>
      <PageHeader title="利益シミュレーター" description="数字を入れるとその場で純利益を計算します" />
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">読み込み中…</div>}>
        <SimulatorData />
      </Suspense>
    </>
  );
}
