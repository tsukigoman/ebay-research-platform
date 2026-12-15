import { Suspense } from "react";
import { connection } from "next/server";
import { getProductRows, getSettingsBundle } from "@/lib/data";
import { ResearchView } from "./research-view";

async function ResearchData() {
  await connection();
  const bundle = getSettingsBundle();
  const rows = getProductRows(bundle);
  return <ResearchView bundle={bundle} rows={rows} />;
}

export default function ResearchPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">読み込み中…</div>}>
      <ResearchData />
    </Suspense>
  );
}
