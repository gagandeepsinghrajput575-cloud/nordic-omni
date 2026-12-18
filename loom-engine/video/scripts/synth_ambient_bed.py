#!/usr/bin/env python3
"""
100% Procedural Warm Ambient Documentary Bed (Zero-GenAI, Pure Python Stdlib).
Generates a seamless 32-second 48 kHz 16-bit stereo WAV loop designed specifically
to sit calmly underneath a talking-head voiceover (-24 dB ducked in mix):
- Warm low-passed Rhodes/felt-pad chord progression (Dm9 -> Bbmaj7 -> Fmaj7 -> Csus2)
- Gentle architectural sub-pulse (75 BPM = 0.8s per beat, 32s = 40 beats = 10 bars)
- Strictly rolled off above ~1.4 kHz so it NEVER competes with human vocal intelligibility.
"""

import math
import os
import struct
import wave

SAMPLE_RATE = 48000
DURATION_SEC = 32.0  # Exact 4-chord cycle (8s per chord) for seamless looping
NUM_SAMPLES = int(SAMPLE_RATE * DURATION_SEC)

# Warm architectural progression in D minor / F major (frequencies in Hz)
# Voiced low-mid and open so vocal formants (1-4 kHz) stay completely clear.
CHORDS = [
    # Dm9: D2, A2, F3, C4, E4
    [73.42, 110.00, 174.61, 261.63, 329.63],
    # Bbmaj7: Bb1, F2, D3, A3, C4
    [58.27, 87.31, 146.83, 220.00, 261.63],
    # Fmaj7: F2, C3, A3, E4
    [87.31, 130.81, 220.00, 329.63, 174.61],
    # C6/9: C2, G2, D3, A3, E4
    [65.41, 98.00, 146.83, 220.00, 329.63],
]


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def generate_ambient_bed(output_path: str) -> dict:
    os.makedirs(os.path.dirname(output_path), exist_ok=True)

    # First-order low-pass filter state (stereo) for warm analog roll-off (~950 Hz)
    cutoff_hz = 950.0
    rc = 1.0 / (2.0 * math.pi * cutoff_hz)
    dt = 1.0 / SAMPLE_RATE
    alpha = dt / (rc + dt)
    lp_l = 0.0
    lp_r = 0.0

    # Precompute stereo buffer as floats first so we can do a seamless loop crossfade
    # and peak-normalize cleanly to -6 dBFS (headroom before Remotion/FFmpeg ducking).
    buf_l = [0.0] * NUM_SAMPLES
    buf_r = [0.0] * NUM_SAMPLES

    chord_len = DURATION_SEC / len(CHORDS)  # 8.0s per chord
    two_pi = 2.0 * math.pi

    for i in range(NUM_SAMPLES):
        t = i / SAMPLE_RATE
        chord_idx = int(t // chord_len) % len(CHORDS)
        local_t = t - (chord_idx * chord_len)

        # Smooth crossfade envelope at chord boundaries (0.9s attack & release)
        env_in = smoothstep(0.0, 0.9, local_t)
        env_out = 1.0 - smoothstep(chord_len - 0.9, chord_len, local_t)
        chord_env = env_in * env_out

        # Very gentle breathing LFO (0.125 Hz = 1 breath per 8s bar)
        breath = 0.86 + 0.14 * math.sin(two_pi * 0.125 * t - math.pi / 2.0)

        # Subtle architectural pulse at 75 BPM (1.25 Hz), soft sine swell
        pulse = 0.92 + 0.08 * math.sin(two_pi * 1.25 * t)

        notes = CHORDS[chord_idx]
        sig_l = 0.0
        sig_r = 0.0

        for idx, freq in enumerate(notes):
            # Subtle stereo detune (+/- 0.35 Hz) for wide, calm room feel
            detune = 0.32 if (idx % 2 == 0) else -0.32
            weight = 0.32 if idx == 0 else (0.22 if idx == 1 else 0.15)

            # Fundamental + soft 2nd harmonic (warm Rhodes/felt character)
            p_l = two_pi * (freq + detune * 0.5) * t
            p_r = two_pi * (freq - detune * 0.5) * t
            tone_l = math.sin(p_l) + 0.18 * math.sin(2.0 * p_l) + 0.04 * math.sin(3.0 * p_l)
            tone_r = math.sin(p_r) + 0.18 * math.sin(2.0 * p_r) + 0.04 * math.sin(3.0 * p_r)

            # Gentle stereo panning across voices
            pan = 0.35 + 0.30 * (idx / max(1, len(notes) - 1))
            sig_l += weight * tone_l * (1.0 - pan * 0.45)
            sig_r += weight * tone_r * (0.55 + pan * 0.45)

        # Soft sub-bass anchor on root note with gentle pulse
        root_freq = notes[0]
        sub = 0.24 * math.sin(two_pi * root_freq * t) * pulse
        raw_l = (sig_l * chord_env * breath) + sub * chord_env
        raw_r = (sig_r * chord_env * breath) + sub * chord_env

        # Apply warm low-pass filter
        lp_l += alpha * (raw_l - lp_l)
        lp_r += alpha * (raw_r - lp_r)

        buf_l[i] = lp_l
        buf_r[i] = lp_r

    # Seamless 50ms edge fade-in/out so looping in Remotion has zero click
    fade_samples = int(0.05 * SAMPLE_RATE)
    for i in range(fade_samples):
        g = i / fade_samples
        buf_l[i] *= g
        buf_r[i] *= g
        buf_l[NUM_SAMPLES - 1 - i] *= g
        buf_r[NUM_SAMPLES - 1 - i] *= g

    # Peak normalize to -6.0 dBFS (~0.501) for clean, distortion-free headroom
    peak = max(max(abs(x) for x in buf_l), max(abs(x) for x in buf_r), 1e-9)
    target_peak = 10.0 ** (-6.0 / 20.0)
    scale = target_peak / peak

    pcm = bytearray(NUM_SAMPLES * 4)
    out_peak = 0
    for i in range(NUM_SAMPLES):
        sl = max(-32767, min(32767, int(round(buf_l[i] * scale * 32767.0))))
        sr = max(-32767, min(32767, int(round(buf_r[i] * scale * 32767.0))))
        out_peak = max(out_peak, abs(sl), abs(sr))
        struct.pack_into("<hh", pcm, i * 4, sl, sr)

    with wave.open(output_path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm)

    peak_dbfs = 20.0 * math.log10(max(out_peak, 1) / 32767.0)
    return {
        "path": output_path,
        "sample_rate": SAMPLE_RATE,
        "channels": 2,
        "duration_sec": DURATION_SEC,
        "peak_dbfs": round(peak_dbfs, 2),
        "bytes": os.path.getsize(output_path),
    }


if __name__ == "__main__":
    script_dir = os.path.dirname(os.path.abspath(__file__))
    out_file = os.path.normpath(os.path.join(script_dir, "..", "public", "audio", "ambient_bed.wav"))
    info = generate_ambient_bed(out_file)
    print(f"Generated {info['path']} | {info['sample_rate']}Hz {info['channels']}ch | "
          f"{info['duration_sec']:.1f}s | peak {info['peak_dbfs']} dBFS | {info['bytes']:,} bytes")
