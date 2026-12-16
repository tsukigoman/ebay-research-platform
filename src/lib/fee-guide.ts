/**
 * 手数料ガイドの表データ（eBay.com の落札手数料率。100ドル前後の商品の場合）。
 * 料率は変わることがあるので、出品前に必ず eBay 公式の料金表で確かめる。
 */

export type CategoryFee = {
  name: string;
  /** ストア未契約・Starter の料率 (%) */
  starter: number;
  /** Basic / Premium / Anchor / Enterprise の料率 (%) */
  basic: number;
};

export const CATEGORY_FEES: CategoryFee[] = [
  { name: "指定の重機・商用印刷機・フードトラック等", starter: 3, basic: 2.5 },
  { name: "指定 NFT カテゴリー", starter: 5, basic: 5 },
  { name: "ギター・ベース（Guitars & Basses）", starter: 6.7, basic: 6.7 },
  { name: "ゲーム機本体（Video Game Consoles）", starter: 13.6, basic: 7.35 },
  { name: "指定 PC 本体・CPU・RAM・マザーボード・HDD/SSD/NAS・モニター・プリンター等", starter: 13.6, basic: 7.35 },
  { name: "地金（Bullion）", starter: 13.6, basic: 7.5 },
  { name: "硬貨・紙幣（地金以外）", starter: 13.25, basic: 9 },
  { name: "カメラ・写真機器の多く", starter: 13.6, basic: 9.35 },
  { name: "携帯電話、PC・電子機器の多く（指定例外を除く）", starter: 13.6, basic: 9.35 },
  { name: "DJ 機器・業務用音響機器", starter: 13.6, basic: 9.35 },
  { name: "指定の車載技術・GPS・セキュリティ", starter: 13.6, basic: 9.35 },
  { name: "指定の車両タイヤ類", starter: 13.6, basic: 9.5 },
  { name: "切手（Stamps）", starter: 13.6, basic: 9.7 },
  { name: "その他の楽器・機材の多く", starter: 13.6, basic: 10.35 },
  { name: "自動車部品・工具等の多く", starter: 13.6, basic: 11.5 },
  { name: "トレカ・CCG・Comic Books & Memorabilia（NFT 除く）", starter: 13.25, basic: 12.35 },
  { name: "時計・時計部品（Watches, Parts & Accessories）", starter: 15, basic: 12.5 },
  { name: "フィギュア等の一般 Toys & Hobbies、映画グッズ等の Entertainment Memorabilia", starter: 13.6, basic: 12.7 },
  { name: "衣類・日用品・スポーツ用品等の一般カテゴリー", starter: 13.6, basic: 12.7 },
  { name: "ゲームソフト・ゲーム用アクセサリー、指定のカメラ／携帯／PC 周辺品", starter: 13.6, basic: 12.7 },
  { name: "レコード（Vinyl Records）", starter: 13.6, basic: 12.7 },
  { name: "レディースのバッグ（Women's Bags & Handbags）", starter: 15, basic: 13 },
  { name: "ジュエリー等（時計区分を除く）", starter: 15, basic: 13 },
  { name: "本・雑誌、映画・TV、音楽（レコード・NFT 除く）", starter: 15.3, basic: 15.3 },
];

/** 商品ごとの利益に出てくるお金の一覧 */
export const MONEY_ITEMS: { item: string; what: string; source: string; inflow?: boolean }[] = [
  { item: "商品代", what: "商品の売値", source: "自分で決めた価格。売れたら注文の金額", inflow: true },
  { item: "お客さまの送料", what: "商品代とは別にいただく送料", source: "出品の送料設定。送料無料なら 0", inflow: true },
  { item: "仕入れ代", what: "商品を手に入れるのに払ったお金", source: "レシートや購入履歴" },
  { item: "海外送料", what: "配送会社に払う送料", source: "梱包した重さ・大きさ・送り先で見積もる" },
  { item: "eBay の手数料", what: "売れたときにかかる費用", source: "下の料率表。売れたら eBay の明細" },
  { item: "広告費", what: "広告を使ったときの費用", source: "広告の設定率と明細" },
  { item: "梱包費・国内送料", what: "箱や緩衝材、仕入れ先から届くまでの送料", source: "資材代と購入明細" },
  {
    item: "関税・立替費用",
    what: "輸入にかかる税や立替の手数料",
    source: "送り先・商品・配送方法から見積もる。送料に含まれていたら二重に入れない",
  },
];

/** eBay で引かれるお金の一覧 */
export const EBAY_FEE_ITEMS: { fee: string; how: string; note: string }[] = [
  {
    fee: "落札手数料（Final value fee）",
    how: "（商品代＋送料＋税）× カテゴリーごとの料率",
    note: "いちばん大きい手数料。カテゴリーとストアのプランで変わる",
  },
  {
    fee: "注文ごとの固定手数料",
    how: "注文の合計が 10 ドル以下なら 0.30 ドル、10 ドル超なら 0.40 ドル",
    note: "商品 1 個ごとではなく、注文 1 回ごと",
  },
  { fee: "海外決済手数料（International fee）", how: "日本から海外に売ると、通常 1.35%", note: "売上の合計にかかる" },
  {
    fee: "広告費（Promoted Listings General）",
    how: "広告経由で売れたとき、売上 × 設定した広告率",
    note: "広告を使わなければかからない",
  },
  { fee: "日本の消費税（JCT）", how: "eBay の手数料 × 10%", note: "商品代の 10% ではありません" },
  { fee: "ストアの月額", how: "毎月の固定費", note: "1 商品ずつではなく、月の利益から引くのが分かりやすい" },
];
