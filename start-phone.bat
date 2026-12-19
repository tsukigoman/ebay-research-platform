@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist ".next\BUILD_ID" (echo Please run setup.bat first. & pause & exit /b 1)
set "APP_PASSCODE="
for /f "delims=" %%p in ('node scripts\phone-passcode.mjs') do set "APP_PASSCODE=%%p"
if "%APP_PASSCODE%"=="" (echo Could not create the passcode. & pause & exit /b 1)
start "" cmd /c "timeout /t 3 >nul & start http://127.0.0.1:3000/phone?pass=%APP_PASSCODE%"
set NODE_OPTIONS=--disable-warning=ExperimentalWarning
call npx next start -H 0.0.0.0
pause
