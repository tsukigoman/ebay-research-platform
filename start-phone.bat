@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist ".next\BUILD_ID" (echo 先に setup.bat を実行してください。 & pause & exit /b 1)
if not exist "data" mkdir data
rem スマホ用の合言葉（8文字）。初回だけ作って data\phone-passcode.txt に保存し、次回からも同じものを使う
if not exist "data\phone-passcode.txt" node -e "const c='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',b=require('crypto').randomBytes(8);process.stdout.write([...b].map(x=>c[x%%32]).join(''))" > "data\phone-passcode.txt"
set /p APP_PASSCODE=<"data\phone-passcode.txt"
if "%APP_PASSCODE%"=="" (echo 合言葉を作れませんでした。 & pause & exit /b 1)
echo eBay リサーチを「スマホでも開ける」モードで起動しています...
echo このウィンドウは閉じないでください（閉じるとアプリも止まります）
echo.
echo  スマホ用の合言葉: %APP_PASSCODE%
echo  ブラウザに出る QR コードをスマホのカメラで読み取ってください。
echo  「Windows セキュリティの重要な警告」が出たら「プライベート ネットワーク」にチェックして「アクセスを許可する」を押してください。
echo.
start "" cmd /c "timeout /t 3 >nul & start http://127.0.0.1:3000/phone?pass=%APP_PASSCODE%"
set NODE_OPTIONS=--disable-warning=ExperimentalWarning
call npx next start -H 0.0.0.0
pause
