#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p out/master
args=()
if [ -n "${LOOM_BROWSER:-}" ]; then
  args+=("--browser-executable=$LOOM_BROWSER")
elif [ -x /tmp/loom-chromium ]; then
  args+=("--browser-executable=/tmp/loom-chromium")
fi
node_modules/.bin/remotion render src/Continuation.tsx Continuation "out/master/$1.mp4" --frames="$2-$3" ${args[@]+"${args[@]}"} --concurrency="${LOOM_CONCURRENCY:-1}" --muted --crf=16 --jpeg-quality=96 --overwrite
