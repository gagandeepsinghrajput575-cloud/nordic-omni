// Deterministic 16-bit 48kHz PCM WAV synthesizer (zero GenAI, zero external deps)
import fs from "node:fs";
import path from "node:path";

const SAMPLE_RATE = 48000;

function writeMonoWav16(filePath, samples) {
  const dataSize = samples.length * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buf);
}

function synthWhoosh(durationSec = 0.42) {
  const n = Math.floor(SAMPLE_RATE * durationSec);
  const out = new Float32Array(n);
  let seed = 1337;
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const white = (seed / 0xffffffff) * 2 - 1;
    const env = Math.sin(Math.PI * t) ** 1.8;
    const alpha = 0.04 + 0.22 * Math.sin(Math.PI * t);
    lp = lp + alpha * (white - lp);
    out[i] = lp * env * 0.7;
  }
  return out;
}

function synthUiClick(durationSec = 0.055) {
  const n = Math.floor(SAMPLE_RATE * durationSec);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const freq = 920 * Math.exp(-t * 48) + 210;
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const env = Math.exp(-t * 95);
    out[i] = Math.sin(phase) * env * 0.85;
  }
  return out;
}

writeMonoWav16("public/sfx/whoosh-in.wav", synthWhoosh());
writeMonoWav16("public/sfx/ui-click.wav", synthUiClick());
console.log("Synthesized deterministic 48kHz WAV kit into public/sfx/");
