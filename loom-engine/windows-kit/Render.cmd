@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
if "%~1"=="" goto :usage
if not "%~2"=="" if not "%~2"=="--preview" goto :usage
if not "%~3"=="" goto :usage
if not exist ".venv\Scripts\python.exe" (
    echo Run Setup.cmd first.
    exit /b 1
)
".venv\Scripts\python.exe" "loom-engine\video\scripts\render_prospect.py" --props "loom-engine\video\public\prospect\%~1\render_props.json" --intro "takes\intro-gagan.mov" --outro "takes\outro.mov" %~2
exit /b %errorlevel%
:usage
echo Usage: Render.cmd company-slug [--preview]
exit /b 1
