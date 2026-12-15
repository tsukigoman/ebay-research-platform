import { Suspense } from "react";
import { connection } from "next/server";
import { PageHeader } from "@/components/page-header";
import { getCredentialStatus } from "@/lib/credentials";
import { getSettingsBundle } from "@/lib/data";
import { AutoResearch } from "./auto-research";

async function Data() {
  await connection();
  const bundle = getSettingsBundle();
  const cred = getCredentialStatus();
  return (
    <AutoResearch
      settings={bundle.settings}
      configured={{
        ebay: !!(cred.ebayAppId && cred.ebayCertId),
        rakuten: !!(cred.rakutenAppId && cred.rakutenAccessKey && cred.rakutenReferer),
        yahoo: !!cred.yahooClientId,
        anthropic: !!cred.anthropicApiKey,
        amazon: !!(cred.amazonCredentialId && cred.amazonCredentialSecret && cred.amazonPartnerTag),
      }}
    />
  );
}

export default function ResearchPage() {
  return (
    <>
      <PageHeader title="自動リサーチ" description="キーワードを入れると、eBay の相場と国内の仕入れ値を集めて利益順に並べます" />
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">読み込み中…</div>}>
        <Data />
      </Suspense>
    </>
  );
}
