@echo off
title Trinty Group ERP - Installer
cd /d "%~dp0"

echo ============================================================
echo   Trinty Group ERP - Spice Billing ^& Accounting Setup
echo ============================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js is not installed on this laptop.
  echo Please download and install Node.js LTS from https://nodejs.org
  echo Then run Install-Trinty-Group.bat again.
  echo.
  pause
  exit /b 1
)

echo Node.js detected:
node -v
echo.
echo Installing packages and setting up Trinty Group Desktop Icon ^& Database...
echo This may take 1-2 minutes on first install. Please wait...
echo.

call npm run setup:trinty
if %errorlevel% neq 0 (
  echo.
  echo [ERROR] Setup failed. Make sure internet is connected for npm install.
  pause
  exit /b 1
)

echo.
echo ============================================================
echo   SUCCESS! Trinty Group ERP is ready.
echo   - Desktop Icon: "Trinty Group ERP" on your Desktop
echo   - Database Folder: Desktop\TrintyGroup_SQL\trinty_group.db
echo   - Default Login: admin / admin123  (or superadmin / superadmin123)
echo ============================================================
echo.
pause
