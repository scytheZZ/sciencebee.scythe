@echo off
chcp 65001 >nul
cd /d "%~dp0"
node scripts\build-site.mjs --add-draft
if errorlevel 1 goto :end
start "" "%~dp0content\topics.csv"
:end
echo.
pause
