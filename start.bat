@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist ".next\BUILD_ID" (echo 先に setup.bat を実行してください。 & pause & exit /b 1)
echo eBay リサーチを起動しています... このウィンドウは閉じないでください（閉じるとアプリも止まります）
start "" cmd /c "timeout /t 3 >nul & start http://127.0.0.1:3000"
set NODE_OPTIONS=--disable-warning=ExperimentalWarning
call npm run start
pause
