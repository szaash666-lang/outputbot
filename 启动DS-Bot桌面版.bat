@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo Starting DS-Bot desktop app...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0dsbot\start.ps1" %*

if errorlevel 1 (
  echo.
  echo DS-Bot failed to start. Read the error above.
  pause
)
endlocal
