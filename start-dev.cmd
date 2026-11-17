@echo off
rem Starts the repair scheduler on this computer (http://localhost:5173). Double-click to run; close the window to stop.
cd /d "%~dp0"

rem The first time, find Node (the portable copy in OneDrive) and remember where it is in node-path.txt.
if not exist node-path.txt (
  echo Looking for Node. This happens only the first time and can take a minute...
  powershell -NoProfile -Command "$f = Get-ChildItem \"$env:USERPROFILE\OneDrive - MEI Total Elevator Solutions\Desktop\Service Operations\" -Recurse -Filter node.exe -ErrorAction SilentlyContinue | Select-Object -First 1; if (-not $f) { $f = Get-ChildItem $env:USERPROFILE -Recurse -Filter node.exe -ErrorAction SilentlyContinue | Select-Object -First 1 }; if ($f) { $f.DirectoryName }" > node-path.txt
)
set /p NODEDIR=<node-path.txt
if "%NODEDIR%"=="" (
  del node-path.txt
  echo Could not find Node on this computer.
  pause
  exit /b 1
)
echo Using Node in: %NODEDIR%
set "PATH=%NODEDIR%;%PATH%"

if not exist node_modules call npm.cmd install
call npm.cmd run dev
pause
