import { Suspense } from "react";
import { connection } from "next/server";
import { getProductRows, getSettingsBundle } from "@/lib/data";
import { getPipelineInfo } from "@/lib/pipeline";
import { ResearchView } from "./research-view";

async function ResearchData() {
  await connection();
  const bundle = getSettingsBundle();
  const rows = getProductRows(bundle);
  const pipeline = Object.fromEntries(getPipelineInfo());
  return <ResearchView bundle={bundle} rows={rows} pipeline={pipeline} />;
}

export default function ResearchPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">読み込み中…</div>}>
      <ResearchData />
    </Suspense>
  );
}
