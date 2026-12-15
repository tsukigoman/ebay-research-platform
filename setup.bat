@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo  eBay リサーチ  セットアップ（初回・更新後に実行）
echo ============================================
where node >nul 2>nul || (echo Node.js が見つかりません。https://nodejs.org から LTS 版をインストールしてください。 & pause & exit /b 1)
echo [1/2] 部品をインストールしています...
call npm install || goto :error
echo [2/2] アプリを組み立てています...
call npm run build || goto :error
echo.
echo セットアップ完了！ start.bat をダブルクリックして起動してください。
pause
exit /b 0
:error
echo.
echo エラーが発生しました。上のメッセージを Claude に貼り付けて相談してください。
pause
exit /b 1
