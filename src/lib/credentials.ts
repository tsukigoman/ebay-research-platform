import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";

export const CREDENTIAL_KEYS = [
  "ebayAppId",
  "ebayCertId",
  "rakutenAppId",
  "rakutenAccessKey",
  "rakutenReferer",
  "yahooClientId",
  "amazonCredentialId",
  "amazonCredentialSecret",
  "amazonPartnerTag",
  "anthropicApiKey",
  /** eBay 出品の連携：RuName（eBay Redirect URL name）とリフレッシュトークン */
  "ebayRuName",
  "ebayRefreshToken",
  /** 通知：Gmail（送信元アドレスとアプリパスワード）・Discord の Webhook URL */
  "smtpUser",
  "smtpPass",
  "discordWebhookUrl",
] as const;
export type CredentialKey = (typeof CREDENTIAL_KEYS)[number];
export type Credentials = Partial<Record<CredentialKey, string>>;

/** 秘密でない（伏せ字にしない）項目 */
const PUBLIC_KEYS: CredentialKey[] = ["rakutenReferer", "amazonPartnerTag", "ebayRuName", "smtpUser"];

export function getCredentials(): Credentials {
  const rows = db.select().from(schema.apiCredentials).all();
  const out: Credentials = {};
  for (const r of rows) if ((CREDENTIAL_KEYS as readonly string[]).includes(r.key)) out[r.key as CredentialKey] = r.value;
  return out;
}

/** 画面表示用：値そのものは返さず、末尾4文字だけ見せる */
export function getCredentialStatus(): Record<CredentialKey, string | null> {
  const c = getCredentials();
  return Object.fromEntries(
    CREDENTIAL_KEYS.map((k) => {
      const v = c[k];
      if (!v) return [k, null];
      return [k, PUBLIC_KEYS.includes(k) ? v : `••••${v.slice(-4)}`];
    }),
  ) as Record<CredentialKey, string | null>;
}

export function setCredential(key: CredentialKey, value: string | null) {
  if (!value) {
    db.delete(schema.apiCredentials).where(eq(schema.apiCredentials.key, key)).run();
    return;
  }
  const now = new Date().toISOString();
  db.insert(schema.apiCredentials)
    .values({ key, value, updatedAt: now })
    .onConflictDoUpdate({ target: schema.apiCredentials.key, set: { value, updatedAt: now } })
    .run();
}
