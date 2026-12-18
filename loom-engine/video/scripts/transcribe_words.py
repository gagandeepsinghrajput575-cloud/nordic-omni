#!/usr/bin/env python3
"""
Word-level voiceover alignment extractor using faster-whisper.
Runs on the Windows 11 render machine (or any Python env with faster-whisper)
against public/master_talking_head.mp4 to produce public/timeline_words.json
with exact per-word start/end timestamps AND snapped section boundaries (01-07).
"""

import argparse
import json
import os
from typing import Any

# Anchor phrases from the Master Loom script used to snap section start times
SECTION_ANCHORS = [
    ("s01_google_visibility", "Google visibility", ["google", "referrals", "search", "visibility"], 0.0),
    ("s02_missed_calls", "Missed calls", ["seven fifteen", "7:15", "missed", "eleven in the morning"], 41.0),
    ("s03_site_visits", "Unnecessary site visits", ["forty minutes", "40 minutes", "site visit", "drive"], 96.0),
    ("s04_quoting", "Quoting", ["kitchen table", "finishing on site", "quoting", "quote"], 134.0),
    ("s05_gbp_profile", "Google Business Profile", ["before and after", "google business profile", "review link"], 165.0),
    ("s06_keep_simple", "Keeping things simple", ["keeping things simple", "someone on your team", "technical team"], 196.0),
    ("s07_try_yourself", "Try it yourself", ["try it yourself", "below this video", "pre-loaded", "test call"], 228.0),
]


def find_anchor_time(words: list[dict[str, Any]], phrases: list[str], fallback: float, min_sec: float) -> float:
    joined = [(w["word"].strip().lower(), float(w["start"])) for w in words if float(w["start"]) >= min_sec]
    for i in range(len(joined)):
        window = " ".join(tok for tok, _ in joined[i : i + 6])
        for phrase in phrases:
            if phrase in window:
                return max(min_sec, round(joined[i][1] - 0.15, 2))
    return fallback


def main() -> None:
    parser = argparse.ArgumentParser(description="Extract word-level timestamps for Remotion voice alignment.")
    parser.add_argument("--video", required=True, help="Path to master talking-head MP4")
    parser.add_argument("--out", required=True, help="Output path for timeline_words.json")
    parser.add_argument("--model", default="medium", help="Whisper model size (small, medium, large-v3)")
    parser.add_argument("--device", default="auto", help="cuda, cpu, or auto")
    args = parser.parse_args()

    from faster_whisper import WhisperModel  # type: ignore

    compute_type = "float16" if args.device == "cuda" else "int8"
    model = WhisperModel(args.model, device=args.device, compute_type=compute_type)
    segments, info = model.transcribe(args.video, word_timestamps=True, vad_filter=True)

    words: list[dict[str, Any]] = []
    for seg in segments:
        if not seg.words:
            continue
        for w in seg.words:
            words.append({
                "word": w.word.strip(),
                "start": round(float(w.start), 3),
                "end": round(float(w.end), 3),
            })

    duration = round(float(getattr(info, "duration", 290.0) or 290.0), 2)

    sections = []
    prev_start = 0.0
    for idx, (sec_id, title, phrases, fallback) in enumerate(SECTION_ANCHORS):
        start_sec = 0.0 if idx == 0 else find_anchor_time(words, phrases, fallback, prev_start + 8.0)
        sections.append({"id": sec_id, "title": title, "startSec": start_sec, "endSec": duration})
        prev_start = start_sec

    for i in range(len(sections) - 1):
        sections[i]["endSec"] = sections[i + 1]["startSec"]

    payload = {
        "fps": 30,
        "durationSec": duration,
        "language": getattr(info, "language", "en"),
        "sections": sections,
        "words": words,
    }

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)

    print(f"Wrote {len(words)} aligned words across {len(sections)} sections to {args.out}")


if __name__ == "__main__":
    main()
