import { Suspense } from "react";
import { connection } from "next/server";
import { getPrintData } from "@/lib/shipping";
import { PrintSheet } from "./print-sheet";

async function PrintData({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  await connection();
  const { id } = await searchParams;
  const d = await getPrintData(Number(id));
  if (d.title === undefined) return <div className="p-6 text-sm">{d.error}</div>;
  return <PrintSheet d={d} />;
}

export default function PrintPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">宛名を eBay から取得しています…</div>}>
      <PrintData searchParams={searchParams} />
    </Suspense>
  );
}
