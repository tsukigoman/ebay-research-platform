@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo  eBay リサーチ  セットアップ（初回・更新後に実行）
echo ============================================
where node >nul 2>nul || goto :nonode
for /f "delims=" %%v in ('node -v') do set NODEVER=%%v
echo Node.js %NODEVER% を使います。
node -e "require('node:sqlite')" >nul 2>nul || goto :oldnode
echo [1/2] 部品をインストールしています...
call npm install || goto :error
echo [2/2] アプリを組み立てています...
call npm run build || goto :error
echo.
echo セットアップ完了！ start.bat をダブルクリックして起動してください。
pause
exit /b 0
:nonode
echo.
echo Node.js が見つかりません。
echo https://nodejs.org/ja/download から「LTS」版（バージョン 24 推奨）をインストールしてから、もう一度実行してください。
pause
exit /b 1
:oldnode
echo.
echo この Node.js（%NODEVER%）は古すぎて使えません。バージョン 22.13 以上が必要です。
echo https://nodejs.org/ja/download から「LTS」版（バージョン 24 推奨）をインストールしてから、もう一度実行してください。
pause
exit /b 1
:error
echo.
echo エラーが発生しました。上のメッセージを Claude に貼り付けて相談してください。
pause
exit /b 1
