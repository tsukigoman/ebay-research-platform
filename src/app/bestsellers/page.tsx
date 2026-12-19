import { Suspense } from "react";
import { connection } from "next/server";
import { PageHeader } from "@/components/page-header";
import { getLatestBestsellerRun } from "@/lib/bestsellers";
import { getCredentialStatus } from "@/lib/credentials";
import { getSettingsBundle } from "@/lib/data";
import { BestsellersView } from "./bestsellers-view";

async function Data() {
  await connection();
  const bundle = getSettingsBundle();
  const { settings } = bundle;
  const cred = getCredentialStatus();
  const fee = bundle.feeProfiles.find((f) => f.id === settings.defaultFeeProfileId) ?? bundle.feeProfiles[0];
  const svc = bundle.shippingServices.find((s) => s.id === settings.defaultShippingServiceId) ?? bundle.shippingServices[0];
  return (
    <BestsellersView
      initial={getLatestBestsellerRun()}
      settings={settings}
      fee={fee}
      tiers={svc?.tiers ?? []}
      configured={{
        ebay: !!(cred.ebayAppId && cred.ebayCertId),
        rakuten: !!(cred.rakutenAppId && cred.rakutenAccessKey && cred.rakutenReferer),
        yahoo: !!cred.yahooClientId,
        anthropic: !!cred.anthropicApiKey,
      }}
    />
  );
}

export default function BestsellersPage() {
  return (
    <>
      <PageHeader
        title="売れ筋ベスト50（日本発）"
        description="日本から eBay に出品されてよく売れている商品を、ジャンル別に並べて仕入れ判断（100点満点）をつけます"
      />
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">読み込み中…</div>}>
        <Data />
      </Suspense>
    </>
  );
}
