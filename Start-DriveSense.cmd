@echo off
setlocal
cd /d "%~dp0desktop"
if not exist "node_modules\electron\package.json" (
  echo First run: install the desktop dependencies with npm.cmd ci in the desktop folder.
  pause
  exit /b 1
)
call npm.cmd start
if errorlevel 1 pause
endlocal
