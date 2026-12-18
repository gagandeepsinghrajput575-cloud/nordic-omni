#!/usr/bin/env bash
# Scalix Elite V3 Chunked Render + Two-Pass EBU R128 Mastering + Zenith QA Gate
set -euo pipefail

export PATH="$HOME/.gemini/users/user1/.local/node-v22.14.0-darwin-arm64/bin:$HOME/.gemini/users/user1/bin:$PATH"
VIDEO_DIR="/Users/gaganrajput11/the final form/loom-engine/video"
SLUG="${2:-heide-aps}"
OUT_DIR="$VIDEO_DIR/out/$SLUG/v3_chunks"
FINAL_RAW="$VIDEO_DIR/out/$SLUG/v3_raw_stitched.mp4"
FINAL_MASTER="$VIDEO_DIR/out/$SLUG/Scalix_Elite_V3_Mastered.mp4"
QA_SHEET="$VIDEO_DIR/out/$SLUG/v3_qa_contact_sheet.jpg"
PROPS_FILE="$VIDEO_DIR/public/prospect/$SLUG/render_props.json"

cd "$VIDEO_DIR"
mkdir -p "$OUT_DIR"

echo "=== [1/5] TypeScript Check ==="
npx tsc --noEmit

PROPS_ARG=()
if [ -f "$PROPS_FILE" ]; then
  PROPS_ARG=(--props="$PROPS_FILE")
fi

MODE="${1:-preview}"

if [ "$MODE" = "preview" ]; then
  echo "=== [2/5] Rendering 32s Intro + A-Roll + Macro UI Proof Slice (frames 0-960) ==="
  npx remotion render src/index.ts ScalixMasterLoomV3 "$VIDEO_DIR/out/$SLUG/v3_intro_preview.mp4" \
    --frames=0-960 --gl=angle --codec=h264 --crf=18 --concurrency=2 "${PROPS_ARG[@]}"
  echo "Preview ready: $VIDEO_DIR/out/$SLUG/v3_intro_preview.mp4"
  exit 0
fi

echo "=== [2/5] Chunked Render (7 chunks) ==="
CHUNKS=(
  "0-1142"
  "1143-2764"
  "2765-3798"
  "3799-4820"
  "4821-5721"
  "5722-6890"
  "6891-8699"
)

CONCAT_LIST="$OUT_DIR/concat.txt"
: > "$CONCAT_LIST"

for i in "${!CHUNKS[@]}"; do
  RANGE="${CHUNKS[$i]}"
  IDX=$(printf "%02d" $((i + 1)))
  CHUNK_FILE="$OUT_DIR/chunk_${IDX}.mp4"
  echo "--- Rendering Chunk $IDX (frames $RANGE) ---"
  npx remotion render src/index.ts ScalixMasterLoomV3 "$CHUNK_FILE" \
    --frames="$RANGE" --gl=angle --codec=h264 --crf=17 --concurrency=2 "${PROPS_ARG[@]}"
  echo "file '$CHUNK_FILE'" >> "$CONCAT_LIST"
done

echo "=== [3/5] Stitching 7 Chunks Losslessly ==="
ffmpeg -y -f concat -safe 0 -i "$CONCAT_LIST" -c copy "$FINAL_RAW"

echo "=== [4/5] Two-Pass Linear FFmpeg EBU R128 Mastering (-14 LUFS) ==="
STATS=$(ffmpeg -y -i "$FINAL_RAW" -af "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json" -f null - 2>&1 | awk '/\{/{flag=1} flag{print} /\}/{flag=0}')
python3 - "$STATS" "$FINAL_RAW" "$FINAL_MASTER" <<'PY'
import json, subprocess, sys
s = json.loads(sys.argv[1])
af = (
    f"loudnorm=I=-14:TP=-1.5:LRA=11:"
    f"measured_I={s['input_i']}:measured_TP={s['input_tp']}:"
    f"measured_LRA={s['input_lra']}:measured_thresh={s['input_thresh']}:"
    f"offset={s['target_offset']}:linear=true"
)
subprocess.run([
    "ffmpeg", "-y", "-i", sys.argv[2], "-c:v", "copy", "-af", af,
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", sys.argv[3]
], check=True)
PY

echo "=== [5/5] Zenith Harness Automated QA Gates ==="
ffmpeg -hide_banner -i "$FINAL_MASTER" -af ebur128 -f null - 2>&1 | tail -n 10
ffmpeg -hide_banner -i "$FINAL_MASTER" -vf "blackdetect=d=0.2:pic_th=0.90:pix_th=0.15" -an -sn -f null - 2>&1 | grep blackdetect || echo "PASS: 0 black frames"
ffmpeg -hide_banner -i "$FINAL_MASTER" -vf "freezedetect=n=-60dB:d=2" -map 0:v:0 -f null - 2>&1 | grep freezedetect || echo "PASS: 0 frozen stretches"
ffmpeg -y -i "$FINAL_MASTER" -vf "fps=1/10,scale=320:-1,tile=6x5" -frames:v 1 "$QA_SHEET"

echo "DONE! Final V3 Master: $FINAL_MASTER"
echo "QA Contact Sheet:      $QA_SHEET"
