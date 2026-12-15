# Project: eBay 無在庫リサーチ＆利益計算プラットフォーム

## 1. プロジェクト概要
日本のEC・フリマ（メルカリ、Yahoo!ショッピング、Amazon、楽天市場など）とeBayの価格・販売データを比較し、諸経費（手数料・国際送料・税金・為替）を差し引いた純利益、競合数、過去販売ペース（回転率）を可視化・多条件ソートできる個人運用向けWebアプリケーション。

## 2. 開発の進め方（最重要ルール）
- 実装を始める前に、必ず `grill-me` スキルを発動し、ユーザーの運用スタイルや前提条件（APIキーの有無、対象カテゴリ、配送方法、PC環境など）を徹底的にヒアリングすること。
- ヒアリング完了後、システムアーキテクチャとDBスキーマの設計書を提示し、ユーザーの合意を得てから実装に入ること。
- 規約違反やアカウント停止リスクを避けるため、データ取得は公式API（eBay API、楽天API、Yahoo! API、Amazon PA-API等）およびユーザーによるCSV/URL手動・半自動取り込みを優先設計とすること。

## 3. 推奨技術スタック（モダン・個人運用向け）
- Frontend: Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, TanStack Table (高度なソート・フィルタ用), Lucide Icons
- Backend / DB: Next.js API Routes (または Python FastAPI) + SQLite (Prisma または Drizzle ORM。実装は Node.js 組み込みの node:sqlite + Drizzle) ※ローカル〜小規模VPSで完結しやすく保守が容易な構成
- 定期実行・監視: Node-cron または Python スケジューラー（在庫切れ・価格変動アラート用）

## 4. 参照すべきスキル
- 仕様策定・ヒアリング時: `.claude/skills/grill-me/SKILL.md`
- 利益・手数料計算の実装時: `.claude/skills/profit-logic/SKILL.md`
- UI/画面構築時: `.claude/skills/modern-ui/SKILL.md`
