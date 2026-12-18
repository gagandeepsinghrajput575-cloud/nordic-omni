@echo off
setlocal
cd /d "%~dp0"
where py.exe >nul 2>&1
if errorlevel 1 goto :missing
where node.exe >nul 2>&1
if errorlevel 1 goto :missing
where ffmpeg.exe >nul 2>&1
if errorlevel 1 goto :missing
where ffprobe.exe >nul 2>&1
if errorlevel 1 goto :missing
py -3.12 -m venv .venv
if errorlevel 1 goto :failed
".venv\Scripts\python.exe" -m pip install -r "loom-engine\scraper\requirements.txt"
if errorlevel 1 goto :failed
".venv\Scripts\python.exe" -m playwright install chromium
if errorlevel 1 goto :failed
pushd "loom-engine\video"
call npm.cmd ci
set "npm_exit=%errorlevel%"
popd
if not "%npm_exit%"=="0" goto :failed
echo Setup complete. Run Render.cmd heide-aps --preview
exit /b 0
:missing
echo Install Python 3.12 with the py launcher, Node.js, and FFmpeg with ffprobe on PATH.
exit /b 1
:failed
echo Setup failed. See the error above and rerun Setup.cmd after fixing it.
exit /b 1
