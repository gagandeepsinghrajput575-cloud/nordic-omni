@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
if not exist ".venv\Scripts\python.exe" (
    echo Run Setup.cmd first.
    exit /b 1
)
".venv\Scripts\python.exe" -u benchmark_render.py %*
exit /b %errorlevel%
