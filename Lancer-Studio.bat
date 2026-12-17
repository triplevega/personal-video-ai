@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if exist "runtime\python.exe" (
  "runtime\python.exe" -X utf8 "scripts\start_studio.py"
  goto finished
)
if exist "backend\.venv\Scripts\python.exe" (
  "backend\.venv\Scripts\python.exe" -X utf8 "scripts\start_studio.py"
  goto finished
)
where py >nul 2>nul
if errorlevel 1 goto python
py -3 -X utf8 "scripts\start_studio.py"
goto finished
:python
where python >nul 2>nul
if errorlevel 1 goto missing
python -X utf8 "scripts\start_studio.py"
goto finished
:missing
echo Python non trouve. Extrayez le kit Windows complet ou installez Python 3.11+.
pause
exit /b 1
:finished
set "PVA_EXIT=%ERRORLEVEL%"
if not "%PVA_EXIT%"=="0" pause
exit /b %PVA_EXIT%
