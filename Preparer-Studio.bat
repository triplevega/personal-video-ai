@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if exist "runtime\python.exe" (
  "runtime\python.exe" -X utf8 "scripts\start_studio.py" --prepare
  goto finished
)
where py >nul 2>nul
if errorlevel 1 goto python
py -3 -X utf8 "scripts\start_studio.py" --prepare
goto finished
:python
python -X utf8 "scripts\start_studio.py" --prepare
:finished
set "PVA_EXIT=%ERRORLEVEL%"
pause
exit /b %PVA_EXIT%
