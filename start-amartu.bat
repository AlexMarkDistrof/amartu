@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js 22+ is required. Install Node.js LTS, then reopen this file.
  pause
  exit /b 1
)
node.exe scripts\start.mjs %*
set "AMARTU_EXIT=%ERRORLEVEL%"
popd
if not "%AMARTU_EXIT%"=="0" if not "%~1"=="--smoke" pause
exit /b %AMARTU_EXIT%
