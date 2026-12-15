@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo  eBay リサーチ  更新（新しいバージョンにする）
echo ============================================
echo.
echo 1. 先に GitHub の Code ボタン → Download ZIP で最新版をダウンロードしてください。
echo    （「ダウンロード」フォルダの ebay-research-platform で始まる ZIP を自動で使います）
echo 2. アプリの黒いウィンドウ（start.bat）を閉じてから続けてください。
echo.
pause
set "ZIP="
for /f "delims=" %%z in ('dir /b /o-d "%USERPROFILE%\Downloads\ebay-research-platform*.zip" 2^>nul') do if not defined ZIP set "ZIP=%USERPROFILE%\Downloads\%%z"
if not "%~1"=="" set "ZIP=%~1"
if "%ZIP%"=="" goto :nozip
echo 使う ZIP： %ZIP%
echo.
echo [1/4] 今のデータを backup-before-update フォルダに控えています...
if exist data robocopy data backup-before-update /E /NFL /NDL /NJH /NJS /NP >nul
echo [2/4] ZIP を展開しています...
set "TMPDIR=%TEMP%\ebay-research-update"
if exist "%TMPDIR%" rmdir /s /q "%TMPDIR%"
powershell -NoProfile -Command "Expand-Archive -LiteralPath $env:ZIP -DestinationPath $env:TMPDIR -Force" || goto :error
set "SRC="
for /d %%d in ("%TMPDIR%\*") do set "SRC=%%d"
if "%SRC%"=="" goto :error
if not exist "%SRC%\package.json" goto :badzip
echo [3/4] 新しいファイルに入れ替えています（data フォルダはそのまま残します）...
robocopy "%SRC%" "%~dp0." /E /XD data node_modules .next .git backup-before-update /XF update.bat /NFL /NDL /NJH /NJS /NP
if errorlevel 8 goto :error
rmdir /s /q "%TMPDIR%"
echo [4/4] セットアップを実行します...
echo.
call "%~dp0setup.bat"
exit /b 0
:nozip
echo.
echo 「ダウンロード」フォルダに ebay-research-platform で始まる ZIP が見つかりませんでした。
echo GitHub のリポジトリのページで Code → Download ZIP を押してから、もう一度実行してください。
pause
exit /b 1
:badzip
echo.
echo ZIP の中身がこのアプリではないようです： %ZIP%
pause
exit /b 1
:error
echo.
echo 更新中にエラーが発生しました。上のメッセージを Claude に貼り付けて相談してください。
echo （データは backup-before-update フォルダに控えてあります）
pause
exit /b 1
