@echo off
cd /d "%~dp0"
where ffmpeg || goto fail
where ffprobe || goto fail
if not exist .venv\Scripts\python.exe py -3.12 -m venv .venv || goto fail
.venv\Scripts\python.exe -m pip install "Pillow>=10.4" "opencv-python-headless>=4.10" "numpy>=1.25" || goto fail
.venv\Scripts\python.exe scripts\benchmark_pilot.py || goto fail
echo Read results.json and out\plate-lab
pause
exit /b 0
:fail
echo Check Python 3.12 and FFmpeg with ffprobe on PATH.
pause
exit /b 1
