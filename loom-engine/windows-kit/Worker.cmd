@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
if "%~1"=="" (
    echo Usage: Worker.cmd "C:\Scalix\OutreachShare"
    exit /b 2
)
if not exist ".venv\Scripts\python.exe" (
    echo Run Setup.cmd first.
    exit /b 2
)
if not exist "%~1\." (
    echo Shared folder does not exist. Create it first and use the same folder mounted on the Mac.
    exit /b 2
)
".venv\Scripts\python.exe" -u worker.py "%~1" --watch
exit /b %errorlevel%
