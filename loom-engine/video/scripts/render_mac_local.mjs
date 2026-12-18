#!/usr/bin/env node
/**
 * Local MacBook Dark Architectural Editorial Renderer (Zero-GenAI, Zero-Chromium).
 * Uses @resvg/resvg-js to rasterize crisp 1920x1080 vector editorial plates + real
 * Nordic-Omni screenshots + circular Loom PiP mask, then composites and masters
 * with native ARM64 FFmpeg (two-pass linear EBU R128 -14 LUFS) + QA contact sheet.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VIDEO_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(VIDEO_DIR, 'public');
const OUT_DIR = path.join(VIDEO_DIR, 'out', 'heide-aps');
const PLATES_DIR = path.join(OUT_DIR, 'plates');

fs.mkdirSync(PLATES_DIR, { recursive: true });

const FFMPEG = path.join(process.env.HOME || '', 'bin', 'ffmpeg');
const MASTER_VIDEO = path.join(PUBLIC_DIR, 'video', 'Scalix_Elite_Master_Edited.mp4');
const AMBIENT_BED = path.join(PUBLIC_DIR, 'audio', 'ambient_bed.wav');
const SFX_CARD = path.join(PUBLIC_DIR, 'audio', 'sfx_card_slide.wav');
const SFX_BUZZ = path.join(PUBLIC_DIR, 'audio', 'sfx_phone_buzz.wav');
const SFX_WHOOSH = path.join(PUBLIC_DIR, 'audio', 'sfx_sub_whoosh.wav');
const SFX_CLICK = path.join(PUBLIC_DIR, 'audio', 'sfx_ui_click.wav');

const prospect = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DIR, 'prospect', 'heide-aps', 'prospect_bundle.json'), 'utf8'),
);
const COMPANY = prospect.company?.name || 'Heide ApS';
const CITY = prospect.company?.city || 'Odense';
const ACCENT = '#D4A853'; // Warm architectural brass
const DANGER = '#C86D5E';
const SUCCESS = '#5DA883';

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function imgDataUri(relPath) {
  const full = path.join(PUBLIC_DIR, relPath);
  if (!fs.existsSync(full)) return null;
  const ext = path.extname(full).toLowerCase().replace('.', '');
  const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/png';
  return `data:${mime};base64,${fs.readFileSync(full).toString('base64')}`;
}

function baseCanvas(innerSvg) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">
  <defs>
    <radialGradient id="bgGlow" cx="72%" cy="22%" r="65%">
      <stop offset="0%" stop-color="#1E232E" stop-opacity="1"/>
      <stop offset="100%" stop-color="#0E1015" stop-opacity="1"/>
    </radialGradient>
    <pattern id="bpGrid" width="64" height="64" patternUnits="userSpaceOnUse">
      <path d="M 64 0 L 0 0 0 64" fill="none" stroke="#FFFFFF" stroke-opacity="0.035" stroke-width="1"/>
    </pattern>
    <linearGradient id="cardSheen" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.07"/>
      <stop offset="45%" stop-color="#FFFFFF" stop-opacity="0.01"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0.18"/>
    </linearGradient>
    <clipPath id="cardClipRight">
      <rect x="960" y="190" width="840" height="620" rx="20"/>
    </clipPath>
  </defs>
  <rect width="1920" height="1080" fill="url(#bgGlow)"/>
  <rect width="1920" height="1080" fill="url(#bpGrid)"/>
  <!-- Subtle architectural top hairline -->
  <line x1="96" y1="74" x2="1824" y2="74" stroke="#FFFFFF" stroke-opacity="0.08" stroke-width="1"/>
  <text x="96" y="56" font-family="Helvetica Neue, Arial, sans-serif" font-size="16" font-weight="600" letter-spacing="4" fill="#9CA3AF">SCALIX ELITE  ·  ARCHITECTURAL BRIEF</text>
  <text x="1824" y="56" text-anchor="end" font-family="Helvetica Neue, Arial, sans-serif" font-size="16" font-weight="500" letter-spacing="2" fill="${ACCENT}">${esc(COMPANY.toUpperCase())} · ${esc(CITY.toUpperCase())}</text>
  ${innerSvg}
</svg>`;
}

function splitEditorialCard({ eyebrow, line1, emphasis, bullets, screenshotRel, badgeText, accentColor = ACCENT }) {
  const dataUri = screenshotRel ? imgDataUri(screenshotRel) : null;
  const bulletRows = bullets
    .map(
      (b, i) => `
    <g transform="translate(96, ${470 + i * 62})">
      <circle cx="14" cy="-7" r="11" fill="${accentColor}" fill-opacity="0.18" stroke="${accentColor}" stroke-width="1.5"/>
      <path d="M 9 -7 L 13 -3 L 20 -11" fill="none" stroke="${accentColor}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="42" y="0" font-family="Helvetica Neue, Arial, sans-serif" font-size="26" fill="#D1D5DB">${esc(b)}</text>
    </g>`,
    )
    .join('');

  const rightCard = dataUri
    ? `
    <rect x="954" y="184" width="852" height="632" rx="24" fill="#171A21" stroke="${accentColor}" stroke-opacity="0.45" stroke-width="2"/>
    <image href="${dataUri}" x="960" y="190" width="840" height="620" preserveAspectRatio="xMidYMin slice" clip-path="url(#cardClipRight)"/>
    <rect x="960" y="190" width="840" height="620" rx="20" fill="url(#cardSheen)"/>
    <rect x="984" y="838" width="800" height="44" rx="10" fill="#171A21" fill-opacity="0.88" stroke="#FFFFFF" stroke-opacity="0.1"/>
    <text x="1008" y="866" font-family="Helvetica Neue, Arial, sans-serif" font-size="19" fill="#E5E7EB">${esc(badgeText)}</text>`
    : `
    <rect x="954" y="184" width="852" height="632" rx="24" fill="#171A21" stroke="${accentColor}" stroke-opacity="0.45" stroke-width="2"/>
    <text x="1380" y="510" text-anchor="middle" font-family="Helvetica Neue, Arial, sans-serif" font-size="28" fill="#9CA3AF">${esc(badgeText)}</text>`;

  return baseCanvas(`
    <text x="96" y="218" font-family="Helvetica Neue, Arial, sans-serif" font-size="18" font-weight="700" letter-spacing="4" fill="${accentColor}">${esc(eyebrow)}</text>
    <text x="96" y="302" font-family="Helvetica Neue, Arial, sans-serif" font-size="56" font-weight="700" fill="#F4F5F7">${esc(line1)}</text>
    <text x="96" y="376" font-family="Georgia, Times New Roman, serif" font-size="60" font-style="italic" fill="${accentColor}">${esc(emphasis)}</text>
    <line x1="96" y1="414" x2="260" y2="414" stroke="${accentColor}" stroke-width="2.5" stroke-opacity="0.7"/>
    ${bulletRows}
    ${rightCard}
  `);
}

function renderSvgToPng(svg, outPath) {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: 1920 },
    font: { loadSystemFonts: true, defaultFontFamily: 'Helvetica Neue' },
  });
  fs.writeFileSync(outPath, resvg.render().asPng());
}

// 1. Generate all 8 editorial scene plates
console.log('[1/4] Rendering 1920x1080 Dark Architectural Editorial vector plates...');

const plates = [
  {
    name: 's01_gbp.png',
    svg: splitEditorialCard({
      eyebrow: `01 · GOOGLE VISIBILITY · ${COMPANY.toUpperCase()}`,
      line1: 'Even referrals search you on',
      emphasis: 'Google first.',
      bullets: [
        'Active profile & verified opening hours (07:00–17:00)',
        'Real before & after residential project photos',
        'Genuine homeowner reviews — zero SEO agency fluff',
      ],
      screenshotRel: 'app-ui/inbox.png',
      badgeText: `${COMPANY} · Google Visibility & Live Lead Capture`,
    }),
  },
  {
    name: 's02a_missed.png',
    svg: baseCanvas(`
      <text x="110" y="210" font-family="Helvetica Neue, Arial, sans-serif" font-size="20" font-weight="700" letter-spacing="4" fill="${DANGER}">02 · THE RESPONSE GAP</text>
      <text x="110" y="294" font-family="Helvetica Neue, Arial, sans-serif" font-size="64" font-weight="700" fill="#F4F5F7">Homeowners call when you</text>
      <text x="110" y="370" font-family="Georgia, Times New Roman, serif" font-size="68" font-style="italic" fill="${ACCENT}">can't pick up.</text>

      <!-- Left Card: 19:15 -->
      <rect x="110" y="450" width="820" height="420" rx="24" fill="#171A21" stroke="${DANGER}" stroke-opacity="0.65" stroke-width="2"/>
      <text x="160" y="545" font-family="Helvetica Neue, Arial, sans-serif" font-size="78" font-weight="700" fill="#F4F5F7">19:15</text>
      <rect x="615" y="498" width="265" height="46" rx="23" fill="${DANGER}" fill-opacity="0.18" stroke="${DANGER}" stroke-opacity="0.6"/>
      <text x="747" y="528" text-anchor="middle" font-family="Helvetica Neue, Arial, sans-serif" font-size="20" font-weight="600" fill="${DANGER}">Closed at 17:00</text>
      <text x="160" y="640" font-family="Helvetica Neue, Arial, sans-serif" font-size="28" fill="#D1D5DB">Homeowner is finally off work and ready</text>
      <text x="160" y="682" font-family="Helvetica Neue, Arial, sans-serif" font-size="28" fill="#D1D5DB">to book a roof or renovation inspection —</text>
      <text x="160" y="724" font-family="Helvetica Neue, Arial, sans-serif" font-size="28" font-weight="600" fill="${DANGER}">voicemail only. They call the next firm.</text>

      <!-- Right Card: 11:00 -->
      <rect x="990" y="450" width="820" height="420" rx="24" fill="#171A21" stroke="${ACCENT}" stroke-opacity="0.55" stroke-width="2"/>
      <text x="1040" y="545" font-family="Helvetica Neue, Arial, sans-serif" font-size="78" font-weight="700" fill="#F4F5F7">11:00</text>
      <rect x="1485" y="498" width="275" height="46" rx="23" fill="${ACCENT}" fill-opacity="0.16" stroke="${ACCENT}" stroke-opacity="0.6"/>
      <text x="1622" y="528" text-anchor="middle" font-family="Helvetica Neue, Arial, sans-serif" font-size="20" font-weight="600" fill="${ACCENT}">On site with tools</text>
      <text x="1040" y="640" font-family="Helvetica Neue, Arial, sans-serif" font-size="28" fill="#D1D5DB">You can't drop everything mid-job.</text>
      <text x="1040" y="682" font-family="Helvetica Neue, Arial, sans-serif" font-size="28" fill="#D1D5DB">By the time you ring back hours later,</text>
      <text x="1040" y="724" font-family="Helvetica Neue, Arial, sans-serif" font-size="28" font-weight="600" fill="${ACCENT}">the job has already gone elsewhere.</text>
    `),
  },
  {
    name: 's02b_receptionist.png',
    svg: splitEditorialCard({
      eyebrow: `24/7 DANISH RECEPTIONIST · ${COMPANY.toUpperCase()}`,
      line1: 'Answered in seconds.',
      emphasis: 'Naturally in Danish.',
      bullets: [
        'Answers your business number & website 24/7',
        'Handles interruptions naturally — never robotic',
        'Captures job scope, postcode & realistic budget',
      ],
      screenshotRel: 'app-ui/inbox.png',
      badgeText: `Nordic-Omni · ${COMPANY} Live Qualified Enquiries`,
    }),
  },
  {
    name: 's03a_drive.png',
    svg: baseCanvas(`
      <text x="110" y="220" font-family="Helvetica Neue, Arial, sans-serif" font-size="20" font-weight="700" letter-spacing="4" fill="${DANGER}">03 · UNNECESSARY SITE VISITS</text>
      <text x="110" y="308" font-family="Helvetica Neue, Arial, sans-serif" font-size="66" font-weight="700" fill="#F4F5F7">40 minutes in the van —</text>
      <text x="110" y="388" font-family="Georgia, Times New Roman, serif" font-size="70" font-style="italic" fill="${DANGER}">wrong budget.</text>

      <rect x="110" y="480" width="1700" height="360" rx="24" fill="#171A21" stroke="${DANGER}" stroke-opacity="0.5" stroke-width="2"/>
      <path d="M 240 660 C 600 530, 1220 790, 1660 630" fill="none" stroke="${DANGER}" stroke-width="5" stroke-dasharray="14 10" stroke-linecap="round"/>
      <circle cx="240" cy="660" r="16" fill="${ACCENT}"/>
      <circle cx="1660" cy="630" r="16" fill="${DANGER}"/>
      <text x="240" y="735" text-anchor="middle" font-family="Helvetica Neue, Arial, sans-serif" font-size="24" font-weight="600" fill="#F4F5F7">Workshop · 0 min</text>
      <text x="950" y="610" text-anchor="middle" font-family="Helvetica Neue, Arial, sans-serif" font-size="26" fill="#9CA3AF">Unqualified site visit · 80 min round trip lost</text>
      <text x="1660" y="715" text-anchor="middle" font-family="Helvetica Neue, Arial, sans-serif" font-size="24" font-weight="700" fill="${DANGER}">40 min out · Budget mismatch</text>
    `),
  },
  {
    name: 's03b_control.png',
    svg: splitEditorialCard({
      eyebrow: '03 · FULL OWNER CONTROL',
      line1: 'Qualified leads in your app.',
      emphasis: 'Switch off anytime.',
      bullets: [
        'Call recording + structured Danish summary per lead',
        'One tap to switch AI Receptionist ON or OFF',
        'You stay 100% in charge of your business',
      ],
      screenshotRel: 'app-ui/receptionist_toggle.png',
      badgeText: 'Nordic-Omni · Instant AI Receptionist Control',
      accentColor: SUCCESS,
    }),
  },
  {
    name: 's04a_kitchen.png',
    svg: baseCanvas(`
      <text x="110" y="260" font-family="Helvetica Neue, Arial, sans-serif" font-size="20" font-weight="700" letter-spacing="4" fill="${ACCENT}">04 · QUOTING WITHOUT THE SECOND SHIFT</text>
      <text x="110" y="365" font-family="Helvetica Neue, Arial, sans-serif" font-size="72" font-weight="700" fill="#F4F5F7">Finish on site at 16:00.</text>
      <text x="110" y="458" font-family="Georgia, Times New Roman, serif" font-size="74" font-style="italic" fill="${ACCENT}">Not at the kitchen table at 20:00.</text>

      <rect x="110" y="560" width="790" height="240" rx="22" fill="#171A21" stroke="#FFFFFF" stroke-opacity="0.14"/>
      <text x="160" y="645" font-family="Helvetica Neue, Arial, sans-serif" font-size="48" font-weight="700" fill="#F4F5F7">16:00 · On Site</text>
      <text x="160" y="715" font-family="Helvetica Neue, Arial, sans-serif" font-size="26" fill="#9CA3AF">Speak, type, or snap a photo of measurements.</text>

      <rect x="1020" y="560" width="790" height="240" rx="22" fill="#171A21" stroke="${ACCENT}" stroke-opacity="0.6"/>
      <text x="1070" y="645" font-family="Helvetica Neue, Arial, sans-serif" font-size="48" font-weight="700" fill="${ACCENT}">Minutes · Draft Ready</text>
      <text x="1070" y="715" font-family="Helvetica Neue, Arial, sans-serif" font-size="26" fill="#D1D5DB">Your rates + 25% Danish moms. Nothing sent without approval.</text>
    `),
  },
  {
    name: 's04b_quote.png',
    svg: splitEditorialCard({
      eyebrow: `04 · DRAFT QUOTE · ${COMPANY.toUpperCase()}`,
      line1: 'Voice, notes, or photo →',
      emphasis: 'Danish VAT draft in minutes.',
      bullets: [
        'Uses your own hourly & material rates stored privately',
        'Calculates 25% Danish moms automatically',
        'Nothing gets sent without your explicit approval',
      ],
      screenshotRel: 'app-ui/draft_quote_vat.png',
      badgeText: `${COMPANY} · Vejledende overslag inkl. 25% moms`,
    }),
  },
  {
    name: 's05_gbp_upload.png',
    svg: splitEditorialCard({
      eyebrow: '05 · GOOGLE BUSINESS PROFILE',
      line1: 'Drop site photos in.',
      emphasis: 'One-tap homeowner reviews.',
      bullets: [
        'Before-and-after photos keep your profile active',
        'Send a 1-tap Google review link right when the job wraps',
        'Compounds local trust automatically every week',
      ],
      screenshotRel: 'app-ui/gbp_upload.png',
      badgeText: `${COMPANY} · Project Photo Drop & 1-Tap Review Link`,
    }),
  },
  {
    name: 's06_assistant.png',
    svg: splitEditorialCard({
      eyebrow: '06–07 · TRY IT YOURSELF BELOW',
      line1: 'Talk to your AI Assistant',
      emphasis: 'in Danish.',
      bullets: [
        'Pre-loaded with your website — 5–10 min setup by voice',
        'Internal rates stay private; you choose what customers hear',
        'Give your receptionist a live test call & interrupt it',
      ],
      screenshotRel: 'app-ui/ai_assistant.png',
      badgeText: `Nordic-Omni · Private AI Assistant for ${COMPANY}`,
    }),
  },
];

for (const p of plates) {
  renderSvgToPng(p.svg, path.join(PLATES_DIR, p.name));
}

// Generate circular Loom PiP alpha mask (248x248) + brass border ring overlay (260x260)
const pipMaskSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="248" height="248" viewBox="0 0 248 248">
  <rect width="248" height="248" fill="#000000"/>
  <circle cx="124" cy="124" r="122" fill="#FFFFFF"/>
</svg>`;
const pipRingSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="260" height="260" viewBox="0 0 260 260">
  <circle cx="130" cy="130" r="124" fill="none" stroke="${ACCENT}" stroke-width="4" stroke-opacity="0.92"/>
</svg>`;

const pipMaskPath = path.join(PLATES_DIR, 'pip_mask.png');
const pipRingPath = path.join(PLATES_DIR, 'pip_ring.png');
fs.writeFileSync(pipMaskPath, new Resvg(pipMaskSvg).render().asPng());
fs.writeFileSync(pipRingPath, new Resvg(pipRingSvg).render().asPng());

// 2. Build FFmpeg filter_complex for Hybrid 4:50 edit + 48 kHz voice-first audio mix
console.log('[2/4] Compositing 4:50 Hybrid Dark Architectural Editorial master via native ARM64 FFmpeg...');

const RAW_MP4 = path.join(OUT_DIR, 'heide-aps_raw.mp4');
const FINAL_MP4 = path.join(OUT_DIR, 'heide-aps_Scalix_Elite_Pilot_Mac.mp4');
const QA_SHEET = path.join(OUT_DIR, 'heide-aps_qa_contact_sheet.jpg');

// Exact Hybrid timeline intervals (matching MasterScenes.tsx):
// Hybrid PiP scenes:
//   01:  4..32  (s01_gbp)
//   02B: 63..94 (s02b_receptionist)
//   03B: 110..129 (s03b_control)
//   04B: 145..161 (s04b_quote)
//   05:  168..192 (s05_gbp_upload)
//   06-07: 200..276 (s06_assistant)
// Full-screen 2.5D Story Animations (speaker hidden, voice continues):
//   02A: 42..63 (s02a_missed)
//   03A: 98..110 (s03a_drive)
//   04A: 136..145 (s04a_kitchen)
// Full-screen Speaker (trust beats):
//   0..4, 32..42, 94..98, 129..136, 161..168, 192..200, 276..290.17

const pipEnable =
  "between(t,4,32)+between(t,63,94)+between(t,110,129)+between(t,145,161)+between(t,168,192)+between(t,200,276)";

const filterComplex = [
  // Base full-screen talking head scaled to 1920x1080 (clean 16:9 crop)
  "[0:v]scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1,split=2[full_vid][pip_src]",
  // Circular Loom PiP bubble (248x248 center-cropped around face, masked)
  "[pip_src]crop=1080:1080:420:0,scale=248:248,format=rgba[pip_sq]",
  "[10:v]format=gray[mask_g]",
  "[pip_sq][mask_g]alphamerge[pip_circle]",
  // Overlay all 9 editorial scene plates on their exact story windows
  "[full_vid][1:v]overlay=0:0:enable='between(t,4,32)'[v1]",
  "[v1][2:v]overlay=0:0:enable='between(t,42,63)'[v2]",
  "[v2][3:v]overlay=0:0:enable='between(t,63,94)'[v3]",
  "[v3][4:v]overlay=0:0:enable='between(t,98,110)'[v4]",
  "[v4][5:v]overlay=0:0:enable='between(t,110,129)'[v5]",
  "[v5][6:v]overlay=0:0:enable='between(t,136,145)'[v6]",
  "[v6][7:v]overlay=0:0:enable='between(t,145,161)'[v7]",
  "[v7][8:v]overlay=0:0:enable='between(t,168,192)'[v8]",
  "[v8][9:v]overlay=0:0:enable='between(t,200,276)'[v9]",
  // Overlay circular Loom PiP + brass ring ONLY during Hybrid PiP windows
  `[v9][pip_circle]overlay=56:780:enable='${pipEnable}'[v10]`,
  `[v10][11:v]overlay=50:774:enable='${pipEnable}',format=yuv420p[vout]`,
  // Audio mix: crystal-clear voiceover + looped ambient bed (-24 dB) + timed SFX
  "[0:a]aresample=48000,aformat=channel_layouts=stereo[voice]",
  "[12:a]aresample=48000,volume=-24dB,atrim=0:290.17,afade=t=in:st=0:d=1.5,afade=t=out:st=287.5:d=2.5[bed]",
  "[13:a]aresample=48000,aformat=channel_layouts=stereo,volume=-12dB,adelay=4000|4000[sfx1]",
  "[14:a]aresample=48000,aformat=channel_layouts=stereo,volume=-13dB,adelay=42000|42000[sfx2]",
  "[15:a]aresample=48000,aformat=channel_layouts=stereo,volume=-12dB,adelay=98000|98000[sfx3]",
  "[13:a]aresample=48000,aformat=channel_layouts=stereo,volume=-12dB,adelay=145000|145000[sfx4]",
  "[16:a]aresample=48000,aformat=channel_layouts=stereo,volume=-10dB,adelay=168000|168000[sfx5]",
  "[voice][bed][sfx1][sfx2][sfx3][sfx4][sfx5]amix=inputs=7:duration=first:dropout_transition=0:normalize=0[aout]",
].join(';');

const ffmpegArgs = [
  '-y',
  '-i', MASTER_VIDEO,
  '-i', path.join(PLATES_DIR, 's01_gbp.png'),
  '-i', path.join(PLATES_DIR, 's02a_missed.png'),
  '-i', path.join(PLATES_DIR, 's02b_receptionist.png'),
  '-i', path.join(PLATES_DIR, 's03a_drive.png'),
  '-i', path.join(PLATES_DIR, 's03b_control.png'),
  '-i', path.join(PLATES_DIR, 's04a_kitchen.png'),
  '-i', path.join(PLATES_DIR, 's04b_quote.png'),
  '-i', path.join(PLATES_DIR, 's05_gbp_upload.png'),
  '-i', path.join(PLATES_DIR, 's06_assistant.png'),
  '-i', pipMaskPath,
  '-i', pipRingPath,
  '-stream_loop', '-1', '-i', AMBIENT_BED,
  '-i', SFX_CARD,
  '-i', SFX_BUZZ,
  '-i', SFX_WHOOSH,
  '-i', SFX_CLICK,
  '-filter_complex', filterComplex,
  '-map', '[vout]',
  '-map', '[aout]',
  '-c:v', 'libx264',
  '-preset', 'veryfast',
  '-crf', '18',
  '-pix_fmt', 'yuv420p',
  '-c:a', 'aac',
  '-b:a', '192k',
  '-ar', '48000',
  '-shortest',
  RAW_MP4,
];

execFileSync(FFMPEG, ffmpegArgs, { stdio: 'inherit' });

// 3. Two-pass linear EBU R128 mastering (-14 LUFS)
console.log('[3/4] Running two-pass linear EBU R128 mastering (-14 LUFS)...');
const pass1 = execFileSync(
  FFMPEG,
  ['-y', '-i', RAW_MP4, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
);
// loudnorm JSON prints to stderr; re-run capturing stderr cleanly
let stderrOut = '';
try {
  execFileSync(
    FFMPEG,
    ['-y', '-i', RAW_MP4, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
} catch (e) {
  // won't throw on exit 0
}
const p1Res = execFileSync(
  '/bin/sh',
  ['-c', `"${FFMPEG}" -y -i "${RAW_MP4}" -af "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json" -f null - 2>&1`],
  { encoding: 'utf8' },
);
const jsonStart = p1Res.lastIndexOf('{');
const jsonEnd = p1Res.lastIndexOf('}');
const stats = JSON.parse(p1Res.slice(jsonStart, jsonEnd + 1));

const loudFilter = `loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=${stats.input_i}:measured_TP=${stats.input_tp}:measured_LRA=${stats.input_lra}:measured_thresh=${stats.input_thresh}:offset=${stats.target_offset}:linear=true`;

execFileSync(
  FFMPEG,
  [
    '-y',
    '-i', RAW_MP4,
    '-c:v', 'copy',
    '-af', loudFilter,
    '-c:a', 'aac',
    '-b:a', '192k',
    '-ar', '48000',
    '-movflags', '+faststart',
    FINAL_MP4,
  ],
  { stdio: 'inherit' },
);

// 4. Generate 6x5 QA contact sheet (1 frame every 10s)
console.log('[4/4] Generating 6x5 visual QA contact sheet...');
execFileSync(
  FFMPEG,
  ['-y', '-i', FINAL_MP4, '-vf', 'fps=1/10,scale=320:-1,tile=6x5', '-frames:v', '1', QA_SHEET],
  { stdio: 'inherit' },
);

const stat = fs.statSync(FINAL_MP4);
console.log(`\nRENDER COMPLETE!`);
console.log(`  Final Master : ${FINAL_MP4} (${(stat.size / (1024 * 1024)).toFixed(1)} MB)`);
console.log(`  QA Sheet     : ${QA_SHEET}`);
console.log(`  Measured I   : ${stats.input_i} LUFS -> mastered to -14.0 LUFS`);
