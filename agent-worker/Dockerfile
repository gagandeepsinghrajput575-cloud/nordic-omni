# NORDIC-OMNI voice worker (LiveKit Agents 1.8.10). Build from agent-worker/:
#   docker build -t nordic-omni-worker .
# Runs `python main.py start` (production mode), not `dev`.

FROM python:3.12-slim
WORKDIR /app

# ffmpeg for PyAV/atempo and recordings; portaudio for sounddevice import.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg libportaudio2 ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

ENV RECORDINGS_DIR=/data/recordings \
    PYTHONUNBUFFERED=1

CMD ["python", "main.py", "start"]
