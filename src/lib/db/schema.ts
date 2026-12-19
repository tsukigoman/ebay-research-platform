import { integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { PRODUCT_STATUSES } from "../status";

export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  /** 計算用固定レート */
  fxRate: real("fx_rate").notNull(),
  /** 旧：為替バッファ（v3 以降は未使用） */
  fxBuffer: real("fx_buffer").notNull(),
  /** 実勢レート（フェーズ2で自動取得） */
  marketRate: real("market_rate").notNull().default(150),
  marketRateUpdatedAt: text("market_rate_updated_at"),
  /** 固定レートを決めた（見直した）時点の実勢レート */
  marketRateAtReview: real("market_rate_at_review").notNull().default(150),
  /** 実勢 − この円数 を固定レートの目安にする */
  fxMarginYen: real("fx_margin_yen").notNull().default(5),
  /** 実勢がこの円数以上動いたら見直し */
  fxReviewThresholdYen: real("fx_review_threshold_yen").notNull().default(5),
  /** 前回の見直しからこの日数が過ぎたら見直し */
  fxReviewDays: integer("fx_review_days").notNull().default(30),
  salesTaxRate: real("sales_tax_rate").notNull().default(8),
  nonInvoiceCreditRate: real("non_invoice_credit_rate").notNull().default(70),
  /** 固定レートを最後に見直した日時 */
  fxUpdatedAt: text("fx_updated_at"),
  adRate: real("ad_rate").notNull(),
  payoneerRate: real("payoneer_rate").notNull(),
  /** eBay 手数料にかかる消費税率 (%)。日本のセラーは手数料に 10% 上乗せされる */
  feeTaxRate: real("fee_tax_rate").notNull().default(10),
  packagingJpy: real("packaging_jpy").notNull(),
  volumetricDivisor: real("volumetric_divisor").notNull(),
  taxRefundEnabled: integer("tax_refund_enabled", { mode: "boolean" }).notNull(),
  ddpEnabled: integer("ddp_enabled", { mode: "boolean" }).notNull(),
  dutyRate: real("duty_rate").notNull(),
  ddpFeeJpy: real("ddp_fee_jpy").notNull(),
  targetMinProfit: real("target_min_profit").notNull(),
  targetMinMargin: real("target_min_margin").notNull(),
  defaultFeeProfileId: integer("default_fee_profile_id"),
  defaultShippingServiceId: integer("default_shipping_service_id"),
  /** 自動リサーチで重量が分からない商品に使う重量 (g) */
  defaultWeightG: real("default_weight_g").notNull().default(500),
  /** eBay 相場の基準：p25=安い方から25%の価格（控えめ） / median=中央値 */
  ebayPriceBasis: text("ebay_price_basis", { enum: ["p25", "median"] }).notNull().default("p25"),
  defaultDomesticShippingJpy: real("default_domestic_shipping_jpy").notNull().default(1000),
  aiVerifyModel: text("ai_verify_model").notNull().default("claude-opus-5-5"),
  /** 検証・利益計算を一定間隔で自動実行する */
  pipelineAuto: integer("pipeline_auto", { mode: "boolean" }).notNull().default(false),
  pipelineIntervalMin: integer("pipeline_interval_min").notNull().default(30),
  /** 自動検証で AI（有料）を使う */
  pipelineAiVerify: integer("pipeline_ai_verify", { mode: "boolean" }).notNull().default(false),
  /** 1回の実行で AI に確認させる上限件数 */
  pipelineAiLimit: integer("pipeline_ai_limit").notNull().default(10),
  pipelineLastRunAt: text("pipeline_last_run_at"),
  pipelineLastSummary: text("pipeline_last_summary"),
  /** eBay 出品に使うビジネスポリシー（送料・支払い・返品）と発送元 */
  ebayFulfillmentPolicyId: text("ebay_fulfillment_policy_id"),
  ebayPaymentPolicyId: text("ebay_payment_policy_id"),
  ebayReturnPolicyId: text("ebay_return_policy_id"),
  ebayLocationKey: text("ebay_location_key"),
  /** 発送元の住所（郵便番号・都道府県・市区町村）JSON */
  ebayLocationJson: text("ebay_location_json"),
  ebayUserConnectedAt: text("ebay_user_connected_at"),
  ebayRefreshExpiresAt: text("ebay_refresh_expires_at"),
  /** 売れ行きチェック（eBay の注文確認）。eBay 出品の連携が済んでいるときだけ動く */
  salesWatch: integer("sales_watch", { mode: "boolean" }).notNull().default(true),
  salesIntervalMin: integer("sales_interval_min").notNull().default(15),
  salesLastCheckAt: text("sales_last_check_at"),
  salesLastResult: text("sales_last_result"),
  /** 売れたときの通知メールの宛先 */
  notifyEmailTo: text("notify_email_to"),
  /** インボイス・宛名ラベルの差出人（英語） */
  senderName: text("sender_name"),
  senderAddress: text("sender_address"),
  senderPhone: text("sender_phone"),
  excludeWords: text("exclude_words").notNull().default("オリパ 福袋 くじ ガチャ スリーブ ローダー デッキシールド 空箱 ストレージ"),
});

/** API キー（この PC の DB にだけ保存。画面には伏せ字で表示） */
export const apiCredentials = sqliteTable("api_credentials", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** ストアごとの国内送料（リサーチ画面で直した値を覚えておき、次回から使う） */
export const storeShipping = sqliteTable(
  "store_shipping",
  {
    platform: text("platform").notNull(),
    shop: text("shop").notNull(),
    shippingJpy: real("shipping_jpy").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.platform, t.shop] })],
);

export const feeProfiles = sqliteTable("fee_profiles", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  fvfRate: real("fvf_rate").notNull(),
  fixedFeeLowUsd: real("fixed_fee_low_usd").notNull(),
  fixedFeeHighUsd: real("fixed_fee_high_usd").notNull(),
  intlFeeRate: real("intl_fee_rate").notNull(),
});

export const shippingServices = sqliteTable("shipping_services", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  carrier: text("carrier").notNull(),
  name: text("name").notNull(),
  destination: text("destination").notNull().default("US"),
  note: text("note"),
});

export const shippingRates = sqliteTable("shipping_rates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  serviceId: integer("service_id").notNull(),
  weightToG: real("weight_to_g").notNull(),
  priceJpy: real("price_jpy").notNull(),
});

export const products = sqliteTable("products", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  condition: text("condition", { enum: ["new", "used"] }).notNull().default("new"),
  feeProfileId: integer("fee_profile_id"),
  shippingServiceId: integer("shipping_service_id"),
  weightG: real("weight_g").notNull().default(0),
  lengthCm: real("length_cm").notNull().default(0),
  widthCm: real("width_cm").notNull().default(0),
  heightCm: real("height_cm").notNull().default(0),
  imageUrl: text("image_url"),
  status: text("status", { enum: PRODUCT_STATUSES }).notNull().default("candidate"),
  /** JAN コード（分かる場合） */
  jan: text("jan"),
  /** eBay で同じ商品を探すのに使った語（JAN・型番・キーワード） */
  ebayQuery: text("ebay_query"),
  matchMethod: text("match_method"),
  matchConfidence: text("match_confidence"),
  assignee: text("assignee"),
  memo: text("memo"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const ebayListings = sqliteTable("ebay_listings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  productId: integer("product_id").notNull(),
  ebayItemId: text("ebay_item_id"),
  url: text("url"),
  imageUrl: text("image_url"),
  priceUsd: real("price_usd").notNull(),
  shippingUsd: real("shipping_usd").notNull().default(0),
  competitorCount: integer("competitor_count"),
  sold30d: integer("sold_30d"),
  sold90d: integer("sold_90d"),
  soldSource: text("sold_source", { enum: ["api", "terapeak", "manual"] }).default("manual"),
  fetchedAt: text("fetched_at"),
});

export const sourceOffers = sqliteTable("source_offers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  productId: integer("product_id").notNull(),
  platform: text("platform", { enum: ["rakuten", "yahoo", "amazon", "mercari", "other"] }).notNull(),
  url: text("url"),
  priceJpy: real("price_jpy").notNull(),
  domesticShippingJpy: real("domestic_shipping_jpy").notNull().default(0),
  inStock: integer("in_stock", { mode: "boolean" }).notNull().default(true),
  /** invoice=インボイス登録あり / none=登録なし（経過措置） / kobutsu=古物商特例 */
  taxTreatment: text("tax_treatment", { enum: ["invoice", "none", "kobutsu"] }).notNull().default("invoice"),
  fetchedAt: text("fetched_at"),
});

export const priceHistory = sqliteTable("price_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sourceOfferId: integer("source_offer_id"),
  ebayListingId: integer("ebay_listing_id"),
  price: real("price").notNull(),
  inStock: integer("in_stock", { mode: "boolean" }),
  recordedAt: text("recorded_at").notNull(),
});

export const alerts = sqliteTable("alerts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  productId: integer("product_id").notNull(),
  type: text("type", { enum: ["out_of_stock", "price_up", "unprofitable", "sold"] }).notNull(),
  message: text("message").notNull(),
  notifiedVia: text("notified_via"),
  readAt: text("read_at"),
  createdAt: text("created_at").notNull(),
});

/** 同じ商品かの検証結果（検証担当が書き込む） */
export const verifications = sqliteTable("verifications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  productId: integer("product_id").notNull(),
  verdict: text("verdict", { enum: ["same", "different", "unsure"] }).notNull(),
  /** jan=JAN一致（ルール） / ai=AI 調査員 / manual=人が確認 / rule=付属品・BOXとバラなどの自動チェック */
  method: text("method", { enum: ["jan", "ai", "manual", "rule"] }).notNull(),
  reason: text("reason").notNull(),
  model: text("model"),
  createdAt: text("created_at").notNull(),
});

/** 純利益の計算記録（利益計算担当が書き込む） */
export const profitChecks = sqliteTable("profit_checks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  productId: integer("product_id").notNull(),
  fxRate: real("fx_rate").notNull(),
  priceUsd: real("price_usd").notNull(),
  sourcePriceJpy: real("source_price_jpy").notNull(),
  profitJpy: real("profit_jpy"),
  marginPct: real("margin_pct"),
  passed: integer("passed", { mode: "boolean" }).notNull(),
  reason: text("reason").notNull(),
  createdAt: text("created_at").notNull(),
});

/** 状態の変更履歴（いつ・どの担当が・どの状態にしたか） */
export const statusHistory = sqliteTable("status_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  productId: integer("product_id").notNull(),
  fromStatus: text("from_status"),
  toStatus: text("to_status").notNull(),
  /** research / verify / profit / user */
  actor: text("actor").notNull(),
  note: text("note"),
  createdAt: text("created_at").notNull(),
});

/** 出品の下書き（英語タイトル・説明文・商品情報）。eBay に下書き保存 → 人が「出品OK」で公開 */
export const listingDrafts = sqliteTable("listing_drafts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  productId: integer("product_id").notNull().unique(),
  sku: text("sku").notNull(),
  titleEn: text("title_en").notNull().default(""),
  descriptionEn: text("description_en").notNull().default(""),
  /** [{ name, value }] の JSON */
  aspectsJson: text("aspects_json").notNull().default("[]"),
  /** カテゴリで必須の商品情報の名前（JSON 配列） */
  requiredAspectsJson: text("required_aspects_json").notNull().default("[]"),
  categoryId: text("category_id"),
  categoryName: text("category_name"),
  /** 中古のときの状態の説明（英語） */
  conditionNote: text("condition_note"),
  /** 画像 URL（改行区切り） */
  imageUrls: text("image_urls").notNull().default(""),
  quantity: integer("quantity").notNull().default(1),
  offerId: text("offer_id"),
  listingId: text("listing_id"),
  /** editing=作成中 / drafted=eBay に下書き保存済み / published=公開済み */
  state: text("state", { enum: ["editing", "drafted", "published"] }).notNull().default("editing"),
  lastError: text("last_error"),
  aiModel: text("ai_model"),
  draftedAt: text("drafted_at"),
  publishedAt: text("published_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** eBay の注文（売れた商品）。買い手の住所などの個人情報は保存しない */
export const orders = sqliteTable("orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  productId: integer("product_id"),
  orderId: text("order_id").notNull(),
  lineItemId: text("line_item_id").notNull(),
  legacyItemId: text("legacy_item_id"),
  sku: text("sku"),
  title: text("title").notNull(),
  quantity: integer("quantity").notNull(),
  totalUsd: real("total_usd").notNull(),
  buyerUsername: text("buyer_username"),
  orderedAt: text("ordered_at").notNull(),
  cancelled: integer("cancelled", { mode: "boolean" }).notNull().default(false),
  notifiedAt: text("notified_at"),
  notifyResult: text("notify_result"),
  createdAt: text("created_at").notNull(),
});

/** 仕入れの記録（人が仕入れ先で購入した後に「購入しました」で記録） */
export const purchases = sqliteTable("purchases", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  productId: integer("product_id").notNull(),
  ebayOrderId: text("ebay_order_id"),
  platform: text("platform"),
  supplierUrl: text("supplier_url"),
  priceJpy: real("price_jpy").notNull(),
  shippingJpy: real("shipping_jpy").notNull().default(0),
  supplierOrderNo: text("supplier_order_no"),
  /** 実際の仕入れ値で計算した純利益 */
  profitJpy: real("profit_jpy"),
  memo: text("memo"),
  purchasedAt: text("purchased_at").notNull(),
  /** 仕入れ先からの荷物（入荷）の配送会社と追跡番号 */
  inboundCarrier: text("inbound_carrier"),
  inboundTracking: text("inbound_tracking"),
  receivedAt: text("received_at"),
});

/** 発送の記録（eBay に追跡番号を登録したか） */
export const shipments = sqliteTable("shipments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  productId: integer("product_id").notNull(),
  ebayOrderId: text("ebay_order_id"),
  carrierCode: text("carrier_code").notNull(),
  trackingNumber: text("tracking_number"),
  uploaded: integer("uploaded", { mode: "boolean" }).notNull().default(false),
  fulfillmentId: text("fulfillment_id"),
  shippedAt: text("shipped_at").notNull(),
});

/** 日本発の売れ筋ベスト50（調べた結果を JSON で保存。画面は最新の1件を表示） */
export const bestsellerRuns = sqliteTable("bestseller_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ranAt: text("ran_at").notNull(),
  data: text("data").notNull(),
});
