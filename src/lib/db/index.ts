import "server-only";
import { BetterSQLiteSession } from "drizzle-orm/better-sqlite3/session";
import { BaseSQLiteDatabase, SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { SqliteDatabase } from "./sqlite";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";

type RunResult = { changes: number; lastInsertRowid: number | bigint };

/**
 * マイグレーション（DB構造の変更履歴）。PRAGMA user_version で適用済みの番号を管理する。
 * 列やテーブルを追加するときは、配列の末尾に新しい SQL を足すこと（既存の要素は書き換えない）。
 */
const MIGRATIONS: string[] = [
  // v1: 初期スキーマ
  `
CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY,
  fx_rate REAL NOT NULL, fx_buffer REAL NOT NULL, fx_updated_at TEXT,
  ad_rate REAL NOT NULL, payoneer_rate REAL NOT NULL, packaging_jpy REAL NOT NULL,
  volumetric_divisor REAL NOT NULL,
  tax_refund_enabled INTEGER NOT NULL, ddp_enabled INTEGER NOT NULL,
  duty_rate REAL NOT NULL, ddp_fee_jpy REAL NOT NULL,
  target_min_profit REAL NOT NULL, target_min_margin REAL NOT NULL,
  default_fee_profile_id INTEGER, default_shipping_service_id INTEGER
);
CREATE TABLE IF NOT EXISTS fee_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
  fvf_rate REAL NOT NULL, fixed_fee_low_usd REAL NOT NULL, fixed_fee_high_usd REAL NOT NULL,
  intl_fee_rate REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS shipping_services (
  id INTEGER PRIMARY KEY AUTOINCREMENT, carrier TEXT NOT NULL, name TEXT NOT NULL,
  destination TEXT NOT NULL DEFAULT 'US', note TEXT
);
CREATE TABLE IF NOT EXISTS shipping_rates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, service_id INTEGER NOT NULL,
  weight_to_g REAL NOT NULL, price_jpy REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL,
  condition TEXT NOT NULL DEFAULT 'new', fee_profile_id INTEGER, shipping_service_id INTEGER,
  weight_g REAL NOT NULL DEFAULT 0, length_cm REAL NOT NULL DEFAULT 0,
  width_cm REAL NOT NULL DEFAULT 0, height_cm REAL NOT NULL DEFAULT 0,
  image_url TEXT, status TEXT NOT NULL DEFAULT 'candidate', assignee TEXT, memo TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ebay_listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, ebay_item_id TEXT,
  url TEXT, image_url TEXT, price_usd REAL NOT NULL, shipping_usd REAL NOT NULL DEFAULT 0,
  competitor_count INTEGER, sold_30d INTEGER, sold_90d INTEGER,
  sold_source TEXT DEFAULT 'manual', fetched_at TEXT
);
CREATE TABLE IF NOT EXISTS source_offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, platform TEXT NOT NULL,
  url TEXT, price_jpy REAL NOT NULL, domestic_shipping_jpy REAL NOT NULL DEFAULT 0,
  in_stock INTEGER NOT NULL DEFAULT 1, fetched_at TEXT
);
CREATE TABLE IF NOT EXISTS price_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, source_offer_id INTEGER, ebay_listing_id INTEGER,
  price REAL NOT NULL, in_stock INTEGER, recorded_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, type TEXT NOT NULL,
  message TEXT NOT NULL, notified_via TEXT, read_at TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ebay_product ON ebay_listings(product_id);
CREATE INDEX IF NOT EXISTS idx_source_product ON source_offers(product_id);
CREATE INDEX IF NOT EXISTS idx_rates_service ON shipping_rates(service_id);
`,
  // v2: 売上税率・インボイス区分
  `
ALTER TABLE settings ADD COLUMN sales_tax_rate REAL NOT NULL DEFAULT 8;
ALTER TABLE settings ADD COLUMN non_invoice_credit_rate REAL NOT NULL DEFAULT 70;
ALTER TABLE source_offers ADD COLUMN tax_treatment TEXT NOT NULL DEFAULT 'invoice';
CREATE INDEX IF NOT EXISTS idx_history_offer ON price_history(source_offer_id);
CREATE INDEX IF NOT EXISTS idx_alerts_product ON alerts(product_id);
`,
  // v3: 為替を「安全マージン込みの固定レート」方式に変更
  `
ALTER TABLE settings ADD COLUMN market_rate REAL NOT NULL DEFAULT 150;
ALTER TABLE settings ADD COLUMN market_rate_updated_at TEXT;
ALTER TABLE settings ADD COLUMN market_rate_at_review REAL NOT NULL DEFAULT 150;
ALTER TABLE settings ADD COLUMN fx_margin_yen REAL NOT NULL DEFAULT 5;
ALTER TABLE settings ADD COLUMN fx_review_threshold_yen REAL NOT NULL DEFAULT 5;
ALTER TABLE settings ADD COLUMN fx_review_days INTEGER NOT NULL DEFAULT 30;
UPDATE settings SET market_rate = fx_rate, market_rate_at_review = fx_rate,
  fx_rate = fx_rate - fx_buffer, fx_updated_at = COALESCE(fx_updated_at, datetime('now'));
`,
  // v4: 自動リサーチ（API キーの保存・既定重量・eBay 相場の基準）
  `
CREATE TABLE IF NOT EXISTS api_credentials (
  key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL
);
ALTER TABLE settings ADD COLUMN default_weight_g REAL NOT NULL DEFAULT 500;
ALTER TABLE settings ADD COLUMN ebay_price_basis TEXT NOT NULL DEFAULT 'p25';
`,
  // v5: 国内送料が分からない商品に使う概算送料
  `
ALTER TABLE settings ADD COLUMN default_domestic_shipping_jpy REAL NOT NULL DEFAULT 600;
`,
  // v6: AI 調査員（二重チェック）に使うモデル
  `
ALTER TABLE settings ADD COLUMN ai_verify_model TEXT NOT NULL DEFAULT 'claude-opus-5-5';
`,
  // v7: 自動リサーチで除外するワード（オリパ・福袋・付属品など）
  `
ALTER TABLE settings ADD COLUMN exclude_words TEXT NOT NULL DEFAULT 'オリパ 福袋 くじ ガチャ スリーブ ローダー デッキシールド 空箱 ストレージ';
`,
  // v8: ストアごとに覚えた国内送料。概算送料の初期値を 600円 → 1,000円（控えめ）に
  `
CREATE TABLE IF NOT EXISTS store_shipping (
  platform TEXT NOT NULL, shop TEXT NOT NULL, shipping_jpy REAL NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (platform, shop)
);
UPDATE settings SET default_domestic_shipping_jpy = 1000 WHERE default_domestic_shipping_jpy = 600;
`,
  // v9: eBay 手数料にかかる消費税（10%）
  `
ALTER TABLE settings ADD COLUMN fee_tax_rate REAL NOT NULL DEFAULT 10;
`,
  // v10: 商品の状態（候補→検証済→利益OK→…→発送済）と、各担当（検証・利益計算）の記録
  `
ALTER TABLE products ADD COLUMN jan TEXT;
ALTER TABLE products ADD COLUMN ebay_query TEXT;
ALTER TABLE products ADD COLUMN match_method TEXT;
ALTER TABLE products ADD COLUMN match_confidence TEXT;
CREATE TABLE IF NOT EXISTS verifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL,
  verdict TEXT NOT NULL, method TEXT NOT NULL, reason TEXT NOT NULL, model TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS profit_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL,
  fx_rate REAL NOT NULL, price_usd REAL NOT NULL, source_price_jpy REAL NOT NULL,
  profit_jpy REAL, margin_pct REAL, passed INTEGER NOT NULL, reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL,
  from_status TEXT, to_status TEXT NOT NULL, actor TEXT NOT NULL, note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_verif_product ON verifications(product_id);
CREATE INDEX IF NOT EXISTS idx_profitck_product ON profit_checks(product_id);
CREATE INDEX IF NOT EXISTS idx_statushist_product ON status_history(product_id);
ALTER TABLE settings ADD COLUMN pipeline_auto INTEGER NOT NULL DEFAULT 0;
ALTER TABLE settings ADD COLUMN pipeline_interval_min INTEGER NOT NULL DEFAULT 30;
ALTER TABLE settings ADD COLUMN pipeline_ai_verify INTEGER NOT NULL DEFAULT 0;
ALTER TABLE settings ADD COLUMN pipeline_ai_limit INTEGER NOT NULL DEFAULT 10;
ALTER TABLE settings ADD COLUMN pipeline_last_run_at TEXT;
ALTER TABLE settings ADD COLUMN pipeline_last_summary TEXT;
`,
  // v11: 出品（英語の出品文・eBay への下書き保存・人の「出品OK」で公開）
  `
CREATE TABLE IF NOT EXISTS listing_drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL UNIQUE,
  sku TEXT NOT NULL, title_en TEXT NOT NULL DEFAULT '', description_en TEXT NOT NULL DEFAULT '',
  aspects_json TEXT NOT NULL DEFAULT '[]', required_aspects_json TEXT NOT NULL DEFAULT '[]', category_id TEXT, category_name TEXT,
  condition_note TEXT, image_urls TEXT NOT NULL DEFAULT '', quantity INTEGER NOT NULL DEFAULT 1,
  offer_id TEXT, listing_id TEXT, state TEXT NOT NULL DEFAULT 'editing', last_error TEXT, ai_model TEXT,
  drafted_at TEXT, published_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
ALTER TABLE settings ADD COLUMN ebay_fulfillment_policy_id TEXT;
ALTER TABLE settings ADD COLUMN ebay_payment_policy_id TEXT;
ALTER TABLE settings ADD COLUMN ebay_return_policy_id TEXT;
ALTER TABLE settings ADD COLUMN ebay_location_key TEXT;
ALTER TABLE settings ADD COLUMN ebay_location_json TEXT;
ALTER TABLE settings ADD COLUMN ebay_user_connected_at TEXT;
ALTER TABLE settings ADD COLUMN ebay_refresh_expires_at TEXT;
`,
  // v12: 売れ行きチェック（eBay の注文）と通知
  `
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER,
  order_id TEXT NOT NULL, line_item_id TEXT NOT NULL, legacy_item_id TEXT, sku TEXT,
  title TEXT NOT NULL, quantity INTEGER NOT NULL, total_usd REAL NOT NULL, buyer_username TEXT,
  ordered_at TEXT NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0, notified_at TEXT, notify_result TEXT,
  created_at TEXT NOT NULL, UNIQUE (order_id, line_item_id)
);
CREATE INDEX IF NOT EXISTS idx_orders_product ON orders(product_id);
ALTER TABLE settings ADD COLUMN sales_watch INTEGER NOT NULL DEFAULT 1;
ALTER TABLE settings ADD COLUMN sales_interval_min INTEGER NOT NULL DEFAULT 15;
ALTER TABLE settings ADD COLUMN sales_last_check_at TEXT;
ALTER TABLE settings ADD COLUMN sales_last_result TEXT;
ALTER TABLE settings ADD COLUMN notify_email_to TEXT;
`,
  // v13: 仕入れの記録（人が購入ボタンを押した後に「購入しました」で記録）
  `
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, ebay_order_id TEXT,
  platform TEXT, supplier_url TEXT, price_jpy REAL NOT NULL, shipping_jpy REAL NOT NULL DEFAULT 0,
  supplier_order_no TEXT, profit_jpy REAL, memo TEXT, purchased_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_purchases_product ON purchases(product_id);
`,
  // v14: 入荷（仕入れ先からの荷物の追跡）と発送（eBay への追跡番号の登録）
  `
ALTER TABLE purchases ADD COLUMN inbound_carrier TEXT;
ALTER TABLE purchases ADD COLUMN inbound_tracking TEXT;
ALTER TABLE purchases ADD COLUMN received_at TEXT;
CREATE TABLE IF NOT EXISTS shipments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, ebay_order_id TEXT,
  carrier_code TEXT NOT NULL, tracking_number TEXT, uploaded INTEGER NOT NULL DEFAULT 0,
  fulfillment_id TEXT, shipped_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shipments_product ON shipments(product_id);
ALTER TABLE settings ADD COLUMN sender_name TEXT;
ALTER TABLE settings ADD COLUMN sender_address TEXT;
ALTER TABLE settings ADD COLUMN sender_phone TEXT;
`,
  // v15: 日本発の売れ筋ベスト50（調べた結果をまるごと JSON で残す）
  `
CREATE TABLE IF NOT EXISTS bestseller_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ran_at TEXT NOT NULL, data TEXT NOT NULL
);
`,
];

function migrate(sqlite: SqliteDatabase) {
  const current = sqlite.pragma("user_version", { simple: true }) as number;
  for (let v = current; v < MIGRATIONS.length; v++) {
    sqlite.transaction(() => {
      sqlite.exec(MIGRATIONS[v]);
      sqlite.pragma(`user_version = ${v + 1}`);
    })();
  }
}

function seed(sqlite: SqliteDatabase) {
  const has = sqlite.prepare("SELECT COUNT(*) AS c FROM settings").get() as { c: number };
  if (has.c > 0) return;
  const tx = sqlite.transaction(() => {
    const fee = sqlite
      .prepare(
        "INSERT INTO fee_profiles (name, fvf_rate, fixed_fee_low_usd, fixed_fee_high_usd, intl_fee_rate) VALUES (?,?,?,?,?)",
      )
      .run("標準カテゴリ（要確認）", 13.6, 0.3, 0.4, 1.35);
    // ※料金はサンプル値です。必ず契約中の最新料金表に更新してください。
    const svc = sqlite
      .prepare("INSERT INTO shipping_services (carrier, name, destination, note) VALUES (?,?,?,?)");
    const rate = sqlite.prepare("INSERT INTO shipping_rates (service_id, weight_to_g, price_jpy) VALUES (?,?,?)");
    const sp = svc.run("SpeedPAK", "SpeedPAK Economy", "US", "サンプル料金（要更新）").lastInsertRowid;
    for (const [w, p] of [[100, 1500], [250, 1900], [500, 2600], [750, 3300], [1000, 4000], [1500, 5300], [2000, 6600]])
      rate.run(sp, w, p);
    const el = svc.run("eLogi", "eLogi（FedEx）", "US", "サンプル料金（要更新）").lastInsertRowid;
    for (const [w, p] of [[500, 2900], [1000, 3800], [1500, 4700], [2000, 5600]]) rate.run(el, w, p);
    sqlite
      .prepare(
        `INSERT INTO settings (id, fx_rate, fx_buffer, fx_updated_at, ad_rate, payoneer_rate, packaging_jpy,
          volumetric_divisor, tax_refund_enabled, ddp_enabled, duty_rate, ddp_fee_jpy,
          target_min_profit, target_min_margin, default_fee_profile_id, default_shipping_service_id,
          default_domestic_shipping_jpy)
         VALUES (1, 145, 0, ?, 0, 2, 150, 5000, 1, 0, 0, 0, 2000, 15, ?, ?, 1000)`,
      )
      .run(new Date().toISOString(), fee.lastInsertRowid, sp);
    // 実勢 150円・安全マージン 5円 → 固定レート 145円（初期値。設定画面で必ず更新すること）
    sqlite.prepare("UPDATE settings SET market_rate = 150, market_rate_at_review = 150 WHERE id = 1").run();
  });
  tx();
}

function dbFile() {
  return process.env.DATABASE_PATH ?? path.join(process.cwd(), "data", "app.db");
}

function open() {
  const file = dbFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new SqliteDatabase(file);
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  migrate(sqlite);
  seed(sqlite);
  // Drizzle の better-sqlite3 用セッションに、互換ラッパー経由で node:sqlite を渡す
  // （drizzle-orm/better-sqlite3 の入口は better-sqlite3 本体を読み込むため使わない）
  const dialect = new SQLiteSyncDialect();
  const session = new BetterSQLiteSession(sqlite as never, dialect, undefined, {});
  const orm = new BaseSQLiteDatabase("sync", dialect, session, undefined) as BaseSQLiteDatabase<"sync", RunResult>;
  return { sqlite, orm };
}

/** オンラインバックアップ（アプリ起動中でも安全に、WAL の内容も含めて1ファイルに保存） */
export async function backupDatabase(): Promise<string> {
  const dir = path.join(path.dirname(dbFile()), "backups");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const dest = path.join(dir, `app-${stamp}.db`);
  rawSqlite().backupTo(dest);
  return dest;
}

// 初回アクセス時に接続する（ビルド時に DB を開かないため）
const g = globalThis as unknown as { __db?: ReturnType<typeof open> };
const conn = () => g.__db ?? (g.__db = open());
const rawSqlite = () => conn().sqlite;
type Orm = ReturnType<typeof open>["orm"];
export const db = new Proxy({} as Orm, {
  get(_t, prop) {
    const orm = conn().orm;
    const v = Reflect.get(orm, prop, orm);
    return typeof v === "function" ? v.bind(orm) : v;
  },
});
export { schema };
