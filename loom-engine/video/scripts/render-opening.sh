#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p out
bash scripts/prepare-opening.sh
python3 scripts/english-captions.py
node_modules/.bin/tsc --noEmit
node_modules/.bin/remotion render src/Opening.tsx Opening out/slice.mp4 --concurrency="${LOOM_CONCURRENCY:-1}" --muted --crf=15 --jpeg-quality=97 --overwrite "$@"
python3 scripts/mix-opening.py
bash scripts/verify-opening.sh
