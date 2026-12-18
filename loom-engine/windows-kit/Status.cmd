@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
if "%~1"=="" (
    echo Usage: Status.cmd "C:\Scalix\OutreachShare"
    exit /b 2
)
if not exist ".venv\Scripts\python.exe" (
    echo Run Setup.cmd first.
    exit /b 2
)
".venv\Scripts\python.exe" -u status_page.py "%~1"
exit /b %errorlevel%
