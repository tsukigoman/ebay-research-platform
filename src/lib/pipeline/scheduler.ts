import "server-only";
/**
 * アプリが起動している間、設定した間隔で「検証 → 利益計算」を自動で実行する。
 * （サーバーが無い個人運用のため、PC でアプリを起動している間だけ動く）
 * AI を使う設定でなければ、料金はかからない。
 */
import { eq } from "drizzle-orm";
import { db, schema } from "../db";
import { isDue } from "./rules";

const CHECK_EVERY_MS = 60_000;
const g = globalThis as unknown as { __pipelineTimer?: ReturnType<typeof setInterval> };

async function tick() {
  const s = db.select().from(schema.settings).where(eq(schema.settings.id, 1)).get();
  if (!s) return;
  // 売れ行きチェック（eBay の注文）
  if (s.salesWatch && isDue(s.salesLastCheckAt, s.salesIntervalMin)) {
    try {
      const { getCredentials } = await import("../credentials");
      if (getCredentials().ebayRefreshToken) {
        const { checkSales } = await import("../sales-watch");
        const r = await checkSales("auto");
        if (r.newOrders) console.log(`[売れ行きチェック] ${r.newOrders} 件売れました`);
        for (const e of r.errors) console.error("[売れ行きチェック]", e);
      }
    } catch (e) {
      console.error("[売れ行きチェック] 失敗しました:", e instanceof Error ? e.message : e);
    }
  }
  // 検証 → 利益計算
  if (s.pipelineAuto && isDue(s.pipelineLastRunAt, s.pipelineIntervalMin)) {
    try {
      const { runPipeline } = await import("./index");
      await runPipeline({ trigger: "auto" });
    } catch (e) {
      console.error("[自動処理] 失敗しました:", e instanceof Error ? e.message : e);
    }
  }
}

export function startScheduler() {
  if (g.__pipelineTimer) return;
  g.__pipelineTimer = setInterval(tick, CHECK_EVERY_MS);
  g.__pipelineTimer.unref?.();
}
