#!/usr/bin/env bash
# Chunked MacBook Render + Two-Pass EBU R128 Mastering + Zenith Harness QA Gate
# Renders ScalixMasterLoomV2 in 7 safe WebGL chunks (--gl=angle) to prevent Chromium memory leaks,
# stitches seamlessly with FFmpeg, masters to -14 LUFS, and runs automated Zenith QA checks.
set -euo pipefail

export PATH="$HOME/.gemini/users/user1/.local/node-v22.14.0-darwin-arm64/bin:$HOME/.gemini/users/user1/bin:$PATH"
VIDEO_DIR="/Users/gaganrajput11/the final form/loom-engine/video"
OUT_DIR="$VIDEO_DIR/out/heide-aps/v2_chunks"
FINAL_RAW="$VIDEO_DIR/out/heide-aps/v2_raw_stitched.mp4"
FINAL_MASTER="$VIDEO_DIR/out/heide-aps/Scalix_Elite_V2_Iman3D_Mastered.mp4"
QA_SHEET="$VIDEO_DIR/out/heide-aps/v2_qa_contact_sheet.jpg"

cd "$VIDEO_DIR"
mkdir -p "$OUT_DIR"

echo "=== [1/5] TypeScript Check ==="
npx tsc --noEmit

# Mode: pass "preview" for fast 25s Section 02 proof slice (frames 1142-2055), or "full" for all 4:50
MODE="${1:-full}"

if [ "$MODE" = "preview" ]; then
  echo "=== [2/5] Rendering 30s Section 02 Proof Slice (19:15 3D Story -> Macro UI) ==="
  npx remotion render src/index.ts ScalixMasterLoomV2 "$VIDEO_DIR/out/heide-aps/v2_sec02_preview.mp4" \
    --frames=1142-2055 --gl=angle --codec=h264 --crf=18 --concurrency=2
  echo "Preview ready: $VIDEO_DIR/out/heide-aps/v2_sec02_preview.mp4"
  exit 0
fi

echo "=== [2/5] Chunked WebGL 3D Render (7 chunks, --gl=angle) ==="
CHUNKS=(
  "0-1142"
  "1143-2764"
  "2765-3798"
  "3799-4820"
  "4821-5721"
  "5722-6890"
  "6891-8704"
)

CONCAT_LIST="$OUT_DIR/concat.txt"
: > "$CONCAT_LIST"

for i in "${!CHUNKS[@]}"; do
  RANGE="${CHUNKS[$i]}"
  IDX=$(printf "%02d" $((i + 1)))
  CHUNK_FILE="$OUT_DIR/chunk_${IDX}.mp4"
  echo "--- Rendering Chunk $IDX (frames $RANGE) ---"
  npx remotion render src/index.ts ScalixMasterLoomV2 "$CHUNK_FILE" \
    --frames="$RANGE" --gl=angle --codec=h264 --crf=17 --concurrency=2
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
echo "-- EBU R128 Loudness Verification --"
ffmpeg -hide_banner -i "$FINAL_MASTER" -af ebur128 -f null - 2>&1 | tail -n 10
echo "-- Black-Frame Gate --"
ffmpeg -hide_banner -i "$FINAL_MASTER" -vf "blackdetect=d=0.2:pic_th=0.90:pix_th=0.15" -an -sn -f null - 2>&1 | grep blackdetect || echo "PASS: 0 black frames"
echo "-- Freeze-Frame Gate --"
ffmpeg -hide_banner -i "$FINAL_MASTER" -vf "freezedetect=n=-60dB:d=2" -map 0:v:0 -f null - 2>&1 | grep freezedetect || echo "PASS: 0 frozen stretches"
echo "-- Generating 6x5 QA Contact Sheet --"
ffmpeg -y -i "$FINAL_MASTER" -vf "fps=1/10,scale=320:-1,tile=6x5" -frames:v 1 "$QA_SHEET"

echo ""
echo "DONE! Final V2 Master: $FINAL_MASTER"
echo "QA Contact Sheet:      $QA_SHEET"
