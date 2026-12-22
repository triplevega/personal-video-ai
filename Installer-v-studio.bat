@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if not exist "v studio.exe" (
  echo Extrayez le kit complet v studio avant de creer le raccourci.
  pause
  exit /b 1
)
set "VSTUDIO_INSTALL_DIR=%~dp0"
powershell.exe -NoProfile -Command "$dir=$env:VSTUDIO_INSTALL_DIR; $app=Join-Path $dir 'v studio.exe'; $shell=New-Object -ComObject WScript.Shell; foreach($folder in @([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Programs'))){if($folder){$path=Join-Path $folder 'v studio (application).lnk'; $shortcut=$shell.CreateShortcut($path); $shortcut.TargetPath=$app; $shortcut.WorkingDirectory=$dir; $shortcut.IconLocation=$app+',0'; $shortcut.Description='Atelier video et image local'; $shortcut.Save()}}"
if errorlevel 1 (
  echo Impossible de creer les raccourcis. Lancez v studio.exe directement.
  pause
  exit /b 1
)
echo Raccourcis v studio crees sur le bureau et dans le menu Demarrer.
pause
