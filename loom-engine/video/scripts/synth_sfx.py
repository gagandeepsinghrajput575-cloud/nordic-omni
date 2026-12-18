#!/usr/bin/env python3
"""
100% Procedural Editorial UI SFX Synthesizer (Zero-GenAI, Pure Python Stdlib).
Generates subtle, restrained 48 kHz 16-bit mono WAV sound effects for Dark Architectural Editorial:
- sfx_card_slide.wav : soft air-brushed whoosh for 2.5D card reveals (0.38s)
- sfx_ui_click.wav   : crisp damped wooden/glass UI tap for app toggles & approvals (0.07s)
- sfx_phone_buzz.wav : realistic muted smartphone desk vibration for 19:15 missed call (0.65s)
- sfx_sub_whoosh.wav : deep warm sub-drop transition between major sections (0.55s)
"""

import math
import os
import random
import struct
import wave

SAMPLE_RATE = 48000


def write_mono_wav(path: str, samples: list[float], target_dbfs: float = -6.0) -> dict:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    peak = max((abs(x) for x in samples), default=1e-9)
    scale = (10.0 ** (target_dbfs / 20.0)) / max(peak, 1e-9)

    pcm = bytearray(len(samples) * 2)
    out_peak = 0
    for i, s in enumerate(samples):
        val = max(-32767, min(32767, int(round(s * scale * 32767.0))))
        out_peak = max(out_peak, abs(val))
        struct.pack_into("<h", pcm, i * 2, val)

    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm)

    return {
        "path": path,
        "duration_sec": round(len(samples) / SAMPLE_RATE, 3),
        "peak_dbfs": round(20.0 * math.log10(max(out_peak, 1) / 32767.0), 2),
        "bytes": os.path.getsize(path),
    }


def synth_card_slide() -> list[float]:
    """Soft low-passed air brush for editorial card motion (0.38s)."""
    rng = random.Random(42)
    n = int(0.38 * SAMPLE_RATE)
    out = []
    lp = 0.0
    for i in range(n):
        u = i / n
        # Bell-shaped envelope peaking around u=0.35
        env = math.sin(math.pi * u) ** 1.8 * math.exp(-1.6 * u)
        # Sweep cutoff gently from 220 Hz -> 1100 Hz -> 300 Hz
        fc = 220.0 + 880.0 * math.sin(math.pi * u)
        alpha = (1.0 / SAMPLE_RATE) / (1.0 / (2.0 * math.pi * fc) + 1.0 / SAMPLE_RATE)
        noise = rng.uniform(-1.0, 1.0)
        lp += alpha * (noise - lp)
        # Subtle tonal warmth underneath
        t = i / SAMPLE_RATE
        body = 0.25 * math.sin(2.0 * math.pi * (140.0 + 90.0 * u) * t)
        out.append((lp * 0.85 + body) * env)
    return out


def synth_ui_click() -> list[float]:
    """Damped tactile glass/wood UI click (0.07s)."""
    n = int(0.07 * SAMPLE_RATE)
    out = []
    for i in range(n):
        t = i / SAMPLE_RATE
        env = math.exp(-t * 95.0)
        # Pitch-dropping percussive transient (820 Hz -> 320 Hz)
        freq = 320.0 + 500.0 * math.exp(-t * 140.0)
        sig = math.sin(2.0 * math.pi * freq * t) + 0.35 * math.sin(2.0 * math.pi * 1640.0 * t) * math.exp(-t * 180.0)
        out.append(sig * env)
    return out


def synth_phone_buzz() -> list[float]:
    """Muted smartphone desk buzz (two short pulses over 0.65s)."""
    n = int(0.65 * SAMPLE_RATE)
    out = []
    for i in range(n):
        t = i / SAMPLE_RATE
        # Two bursts: 0.00-0.24s and 0.34-0.58s
        in_p1 = 0.0 <= t <= 0.24
        in_p2 = 0.34 <= t <= 0.58
        if in_p1:
            local = t / 0.24
            env = math.sin(math.pi * local) ** 0.6
        elif in_p2:
            local = (t - 0.34) / 0.24
            env = math.sin(math.pi * local) ** 0.6
        else:
            env = 0.0
        # 145 Hz motor fundamental + 290 Hz + slight 28 Hz mechanical rattle AM
        rattle = 0.82 + 0.18 * math.sin(2.0 * math.pi * 28.0 * t)
        sig = (
            0.70 * math.sin(2.0 * math.pi * 145.0 * t)
            + 0.25 * math.sin(2.0 * math.pi * 290.0 * t)
            + 0.10 * math.sin(2.0 * math.pi * 435.0 * t)
        )
        out.append(sig * rattle * env)
    return out


def synth_sub_whoosh() -> list[float]:
    """Calm deep sub-drop transition between major acts (0.55s)."""
    n = int(0.55 * SAMPLE_RATE)
    out = []
    phase = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        u = i / n
        env = math.sin(math.pi * min(1.0, u * 4.0)) if u < 0.25 else math.exp(-(u - 0.25) * 4.5)
        # Smooth pitch glide 115 Hz -> 46 Hz
        freq = 46.0 + 69.0 * math.exp(-t * 5.2)
        phase += 2.0 * math.pi * freq / SAMPLE_RATE
        out.append((math.sin(phase) + 0.15 * math.sin(2.0 * phase)) * env)
    return out


if __name__ == "__main__":
    script_dir = os.path.dirname(os.path.abspath(__file__))
    audio_dir = os.path.normpath(os.path.join(script_dir, "..", "public", "audio"))

    generators = [
        ("sfx_card_slide.wav", synth_card_slide, -10.0),
        ("sfx_ui_click.wav", synth_ui_click, -8.0),
        ("sfx_phone_buzz.wav", synth_phone_buzz, -10.0),
        ("sfx_sub_whoosh.wav", synth_sub_whoosh, -8.0),
    ]

    for filename, fn, target_db in generators:
        info = write_mono_wav(os.path.join(audio_dir, filename), fn(), target_db)
        print(f"Generated {filename:20s} | {info['duration_sec']:.3f}s | peak {info['peak_dbfs']} dBFS | {info['bytes']:,} bytes")
