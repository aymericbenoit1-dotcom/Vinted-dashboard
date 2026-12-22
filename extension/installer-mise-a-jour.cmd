@echo off
rem Une seule fois : double-clique ce fichier. Il programme la mise a jour
rem automatique de l'extension Resold toutes les heures (Planificateur de taches
rem de Windows), puis la lance tout de suite. Pour l'arreter : desinstaller-mise-a-jour.cmd
set "SCRIPT=%~dp0mise-a-jour.ps1"
schtasks /Create /TN "Resold - mise a jour extension" /SC HOURLY /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"%SCRIPT%\"" /F
if errorlevel 1 (
  echo.
  echo La tache n'a pas pu etre creee.
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%"
echo.
echo C'est fait : l'extension Resold se mettra a jour toute seule, toutes les heures.
echo Chrome la recharge dans les 5 minutes qui suivent chaque mise a jour.
pause
