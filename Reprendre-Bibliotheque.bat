@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "runtime\python.exe" (
  echo Le runtime Python du kit est introuvable. Extrais d'abord tout le ZIP.
  pause
  exit /b 1
)
"runtime\python.exe" -X utf8 "scripts\import_archives.py"
pause
