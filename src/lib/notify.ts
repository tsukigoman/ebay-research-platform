import "server-only";
/**
 * 通知（メール・Discord）。決まった処理なので AI は使わない。
 * - メール：Gmail のアプリパスワードで送る（smtp.gmail.com）
 * - Discord：チャンネルの Webhook URL に送る
 */
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { getCredentials } from "./credentials";

export type NotifyResult = { sent: string[]; errors: string[] };

export function isDiscordWebhook(url: string): boolean {
  return /^https:\/\/(?:discord\.com|discordapp\.com|ptb\.discord\.com|canary\.discord\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(url.trim());
}

async function sendEmail(user: string, pass: string, to: string, subject: string, text: string) {
  const nodemailer = (await import("nodemailer")).default;
  const t = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass: pass.replace(/\s+/g, "") } });
  await t.sendMail({ from: user, to, subject, text });
}

async function sendDiscord(url: string, subject: string, text: string, f: typeof fetch = fetch) {
  const content = `**${subject}**\n${text}`.slice(0, 1900);
  const res = await f(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content }) });
  if (!res.ok) throw new Error(`Discord への送信に失敗しました（${res.status}）`);
}

/** 設定されているすべての方法で知らせる。どれも未設定なら sent は空 */
export async function notifyAll(subject: string, text: string): Promise<NotifyResult> {
  const c = getCredentials();
  const s = db.select({ to: schema.settings.notifyEmailTo }).from(schema.settings).where(eq(schema.settings.id, 1)).get();
  const r: NotifyResult = { sent: [], errors: [] };
  if (c.smtpUser && c.smtpPass) {
    try {
      await sendEmail(c.smtpUser, c.smtpPass, s?.to || c.smtpUser, subject, text);
      r.sent.push("メール");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      r.errors.push(/Invalid login|535|Username and Password/i.test(msg) ? "メール：Gmail のアドレスかアプリパスワードが違います" : `メール：${msg}`);
    }
  }
  if (c.discordWebhookUrl) {
    try {
      await sendDiscord(c.discordWebhookUrl, subject, text);
      r.sent.push("Discord");
    } catch (e) {
      r.errors.push(`Discord：${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return r;
}
