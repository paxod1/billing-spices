@echo off
title Trinty Group ERP - Installer
setlocal
set "SCRIPT_DIR=%~dp0"
if "%SCRIPT_DIR:~-1%"=="\" set "SCRIPT_DIR=%SCRIPT_DIR:~0,-1%"

echo ============================================================
echo   Trinty Group ERP - Automatic Setup ^& Desktop Installer
echo ============================================================
echo.

set "HAS_FULL_REPO=0"
if exist "%SCRIPT_DIR%\package.json" (
  if exist "%SCRIPT_DIR%\scripts\install-app.ps1" (
    if exist "%SCRIPT_DIR%\backend\package.json" (
      set "HAS_FULL_REPO=1"
    )
  )
)

if "%HAS_FULL_REPO%"=="1" (
  echo Installing from folder: "%SCRIPT_DIR%"
  echo ^(No Node.js needed beforehand - portable Node will install automatically if missing^)
  echo.
  powershell -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT_DIR%\scripts\install-app.ps1" -Brand trinty
  if errorlevel 1 goto :fail
  goto :success
)

echo [INFO] Setup file was opened outside the extracted project folder.
echo Downloading Trinty Group ERP cleanly into "%LOCALAPPDATA%\Programs\TrintyGroup-ERP"...
echo.
set "TARGET_DIR=%LOCALAPPDATA%\Programs\TrintyGroup-ERP"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $t='%TARGET_DIR%'; if(-not (Test-Path -LiteralPath $t)){New-Item -ItemType Directory -Path $t -Force|Out-Null}; $z=Join-Path $env:TEMP 'trinty-main.zip'; $x=Join-Path $env:TEMP ('trinty-ex-'+[Guid]::NewGuid().ToString('N')); try { Invoke-WebRequest -Uri 'https://github.com/paxod1/billing-spices/archive/refs/heads/main.zip' -OutFile $z -UseBasicParsing; Expand-Archive -Path $z -DestinationPath $x -Force; $src=(Get-ChildItem -LiteralPath $x -Directory|Select-Object -First 1).FullName; robocopy $src $t /E /XD node_modules .next .next-desktop runtime dist-zip /XF *.db *.db-journal *.db.bak brand.local.json .env | Out-Null; if($LASTEXITCODE -gt 7){throw 'Copy failed'} } finally { Remove-Item -LiteralPath $z -Force -EA SilentlyContinue; Remove-Item -LiteralPath $x -Recurse -Force -EA SilentlyContinue }; exit 0"
if errorlevel 1 goto :fail

powershell -NoProfile -ExecutionPolicy Bypass -File "%TARGET_DIR%\scripts\install-app.ps1" -Brand trinty
if errorlevel 1 goto :fail

:success
echo.
echo ============================================================
echo   SUCCESS! Trinty Group ERP is installed.
echo   - Desktop Icon: "Trinty Group ERP" on your Desktop
echo   - Database: Desktop\TrintyGroup_SQL\trinty_group.db
echo   - Login: admin / admin123  (or superadmin / superadmin123)
echo ============================================================
echo.
pause
exit /b 0

:fail
echo.
echo [ERROR] Installation failed. Please check internet connection and try again.
pause
exit /b 1
