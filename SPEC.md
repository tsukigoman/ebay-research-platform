# 仕様サマリー：eBay 無在庫リサーチ＆利益計算プラットフォーム

（grill-me ヒアリング結果 2026-12-15。詳細な回答は SPEC_NOTES.md）

## 1. 前提
| 項目 | 決定事項 |
|---|---|
| 実行環境 | Windows ローカルPCで開始 → 将来クラウド（VPS）へ移行可能な構成 |
| 利用者 | 当面1人。将来スタッフ（梱包含む）追加 → データに「担当者」列を持たせ、ログインは後付け |
| 開発経験 | なし → ダブルクリック起動用バッチ（start.bat）とセットアップ手順書を用意 |
| 商材 | 新品中心（楽天・Yahoo!・Amazon）、中古はスポット（メルカリ等） |
| サイズ | 主に小型・軽量（〜500g） |

## 2. データ取得
| 対象 | 方法 |
|---|---|
| eBay 出品中の相場・競合数 | eBay Browse API（公式） |
| eBay 過去30日販売数 | Product Research（旧Terapeak）の数字を手入力 / CSV・貼り付け取り込み。未入力時は出品数等で補助表示 |
| eBay Advanced Search の結果 | URL・貼り付け取り込み |
| 楽天市場 | 楽天ウェブサービス API（価格・在庫） |
| Yahoo!ショッピング | Yahoo! ショッピング API（価格・在庫） |
| Amazon | URL 貼り付けで手動取り込み（PA-API は使わない） |
| メルカリ等（公式APIなし） | URL・手入力のみ。自動巡回はしない（規約リスク回避） |
| 為替 USD/JPY | 実勢レートは比較用に1日1回自動取得（フェーズ2。現在は手入力）。利益計算は下記の固定レートを使う |

リサーチ起点：eBay起点（売れている商品 → 日本の仕入れ先を紐付け）と日本起点（仕入れ候補 → eBay相場を照合）の両方。

## 3. 利益計算（profit-logic スキル準拠）
- 売上 = 販売価格(USD) × **計算用固定レート**
  - 固定レートは「実勢より数円〜10円ほど円高」に設定した安全マージン込みの値（初期の目安：実勢 − 5円）。基本は放置
  - 見直しの合図：実勢が前回見直し時から **5円以上** 動いた時、または前回見直しから **30日**（月1回）たった時に、一覧と設定画面に警告を表示。固定レートが実勢より円安側（利益を甘く見積もる状態）になった時も警告
  - 基準の円数・日数・マージンは設定で変更可
- 原価 = 仕入れ価格(税込) + 国内送料
- eBay手数料 = カテゴリ別FVF + 固定費 + 海外決済手数料 + 広告費（すべて設定可）
- Payoneer 受取・円転手数料（%）
- 国際送料 = max(実重量, 容積重量) をキャリア料金表に当てはめ。初期は SpeedPAK（CPaSS）・eLogi、後から FedEx/DHL/UPS/日本郵便の表を追加可能 + 梱包資材費
- 関税：DDP（関税込み）モード切替
- 消費税還付：本則課税モード ON がデフォルト（OFF にすれば還付なしでも比較可）
- 出力：純利益（円）・利益率・ROI・損益分岐販売価格（USD）

## 4. 画面
- 一覧の主列順：**純利益 → 過去30日販売数 → 仕入れ先在庫**、続いて利益率・競合数・ROI
- 狙い目：純利益 ≥ 2,000円 かつ 利益率 ≥ 15% を緑ハイライト＋フィルタ（設定で変更可）
- 左サイドバー：リサーチ一覧 / 利益シミュレーター / 監視・アラート / 送料・手数料設定
- 上部KPI：平均利益率、狙い目候補数、監視中件数、最新レート
- 行クリックで詳細ドロワー（手数料内訳・競合リスト）
- デザインは modern-ui スキル準拠（ダーク/ライト、tabular-nums）

## 5. 監視・通知・自動出品停止（2026-12-15 改訂）
- 監視対象：「出品中」にした商品の仕入れ先価格・在庫
- 頻度：**30分ごと**（旧：6時間ごと）。間隔は設定で変更可
- 自動取得できる仕入れ先：楽天・Yahoo!（公式API）。Amazon・メルカリは自動監視の対象外とし「要手動確認」表示で毎日確認を促す。楽天・Yahoo! に同じ商品があれば、そちらを監視用の仕入れ先として登録できる
- 在庫切れ時：**即座に eBay の在庫数を 0 にする（Out of Stock 設定）**。出品は終了せず販売履歴・検索順位を残す
- 在庫が復活したら：**自動で在庫数を戻して再開**。ただし再計算した純利益が赤字（損益分岐割れ）の場合は再開せず警告のみ
- 「在庫切れ間近」の警告：値上がりで純利益が狙い目基準を下回ったら警告（API で在庫数が取れないため）
- 値上がりで赤字化した場合も警告
- 通知：画面内 + メール + Discord（Webhook）
- 必要なもの：eBay の出品操作用の権限（OAuth ユーザートークン）、eBay 商品番号（Item ID）と仕入れ先の紐付け
- 注意：30分ごとの監視は PC が起動している間しか動かない → 24時間動かすならクラウド（VPS）移行を前倒し

## 6. システム構成（案）
- Next.js（App Router）+ TypeScript + Tailwind + shadcn/ui + TanStack Table
- DB：SQLite + Drizzle ORM（ファイル1つで完結、後で PostgreSQL にも移行可）
- スケジューラー：node-cron（Next.js と同じプロセスで起動）
- APIキー等は `.env.local` に保存（Git に含めない）

## 7. DB スキーマ（案）
- **products**：id, title, condition(new/used), category, weight_g, length/width/height_cm, image_url, status(候補/出品中/除外), assignee, memo, created_at
- **ebay_listings**：id, product_id, ebay_item_id, url, price_usd, shipping_usd, competitor_count, sold_30d, sold_90d, sold_source(api/terapeak/manual), fetched_at
- **source_offers**（仕入れ先）：id, product_id, platform(rakuten/yahoo/amazon/mercari/other), url, price_jpy, domestic_shipping_jpy, in_stock, fetched_at
- **price_history**：id, source_offer_id / ebay_listing_id, price, in_stock, recorded_at
- **settings**：為替バッファ、狙い目基準、Payoneer手数料、広告率、梱包費、消費税モード、関税モード 等
- **fee_profiles**：category, fvf_rate, fixed_fee_usd, intl_fee_rate
- **shipping_rate_tables**：carrier, service, zone/country, weight_from_g, weight_to_g, price_jpy
- **alerts**：id, product_id, type(在庫切れ/値上がり/赤字化), message, notified_via, read_at, created_at

## 8. 開発フェーズ（MVP）
1. **フェーズ1（土台）**：環境セットアップ手順 → 利益シミュレーター（手入力）→ 商品一覧（ソート・フィルタ・狙い目ハイライト）→ 設定画面（手数料・送料表・為替）
- **自動リサーチ（前倒しで実装）**：キーワードで eBay Browse API（出品中の価格の25%点または中央値を相場とする）と楽天・Yahoo! の商品検索 API を呼び、利益順に表示して保存できる。API キーは設定画面から入力し、ローカル DB に保存
2. **フェーズ2（取り込み）**：URL貼り付け・CSV取り込み（Product Research / Advanced Search / Amazon）、為替自動取得
3. **フェーズ3（API連携）**：eBay Browse API・楽天・Yahoo! API で価格・在庫・競合数を自動取得
4. **フェーズ4（監視・通知・自動停止）**：30分ごとの在庫監視、在庫切れで eBay 在庫を自動で 0 に、画面内・メール・Discord 通知
5. **フェーズ5（拡張）**：クラウド移行、スタッフ用ログイン・権限、梱包・発送管理
