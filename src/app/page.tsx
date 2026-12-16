import { Suspense } from "react";
import { connection } from "next/server";
import { getProductRows, getSettingsBundle } from "@/lib/data";
import { getPipelineInfo } from "@/lib/pipeline";
import { getAllDrafts, sellSetupProblems } from "@/lib/listing";
import { ResearchView } from "./research-view";

async function ResearchData() {
  await connection();
  const bundle = getSettingsBundle();
  const rows = getProductRows(bundle);
  const pipeline = Object.fromEntries(getPipelineInfo());
  const drafts = Object.fromEntries(
    getAllDrafts().map((d) => [
      d.productId,
      {
        titleEn: d.titleEn,
        descriptionEn: d.descriptionEn,
        aspectsJson: d.aspectsJson,
        requiredAspectsJson: d.requiredAspectsJson,
        categoryId: d.categoryId,
        categoryName: d.categoryName,
        conditionNote: d.conditionNote,
        imageUrls: d.imageUrls,
        quantity: d.quantity,
        offerId: d.offerId,
        listingId: d.listingId,
        state: d.state,
        lastError: d.lastError,
        aiModel: d.aiModel,
      },
    ]),
  );
  return <ResearchView bundle={bundle} rows={rows} pipeline={pipeline} drafts={drafts} sellSetup={sellSetupProblems()} />;
}

export default function ResearchPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">読み込み中…</div>}>
      <ResearchData />
    </Suspense>
  );
}
