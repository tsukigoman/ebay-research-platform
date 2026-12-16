/** アプリ（サーバー）の起動時に1回だけ呼ばれる。自動処理のタイマーを始める */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PHASE !== "phase-production-build") {
    const { startScheduler } = await import("./lib/pipeline/scheduler");
    startScheduler();
  }
}
