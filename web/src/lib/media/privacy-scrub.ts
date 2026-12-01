import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { deflateSync, inflateSync } from 'node:zlib';

const execFileAsync = promisify(execFile);

export type PrivacyPreprocessingErrorCode =
  | 'EU_HOST_POLICY_VIOLATION'
  | 'METADATA_STRIP_FAILED'
  | 'VIDEO_AUDIO_STRIP_FAILED'
  | 'REDACTION_FAILED'
  | 'UNREDACTED_TEXT_BLOCKED'
  | 'INVALID_MEDIA_CONTAINER'
  | 'PREPROCESSOR_UNAVAILABLE';

export class EuPrivacyPreprocessingError extends Error {
  constructor(
    readonly code: PrivacyPreprocessingErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'EuPrivacyPreprocessingError';
  }
}

export type SensitiveRegionKind =
  | 'face'
  | 'screen'
  | 'personal_document'
  | 'unrelated_text'
  | 'license_plate';

export interface RedactionBox {
  kind: SensitiveRegionKind;
  x: number;
  y: number;
  width: number;
  height: number;
  coordinateSpace?: 'normalized' | 'pixels';
}

export interface EuPreprocessPolicyConfig {
  region?: string;
  preprocessorUrl?: string;
  requireExternalPreprocessor?: boolean;
}

export type AsbestosStampPatternKind =
  | 'suspect_5_to_7_digit'
  | 'non_asbestos_8_digit_4_or_5'
  | 'non_asbestos_49_code'
  | 'non_asbestos_nt_af'
  | 'non_asbestos_paint_date_gt89'
  | 'non_asbestos_gable_digits';

export interface SanitizedAsbestosStampCandidate {
  token: string;
  patternKind: AsbestosStampPatternKind;
  ocrAloneCanClear: false;
}

export interface SanitizedElectricalOcrEvidence {
  rcdType: 'HPFI_TYPE_A' | 'HFI_TYPE_AC' | 'TYPE_B' | 'NONE_DETECTED' | 'UNKNOWN';
  rcdRatingMa: number | null;
  hasTestButtonMarking: boolean;
  fuseAmperageMarkings: string[];
  circuitLabelsSanitized: string[];
  maxAmpereMarkingPresent: boolean;
}

export interface SanitizedConstructionOcrEvidence {
  asbestosStampCandidates: SanitizedAsbestosStampCandidate[];
  electricalPanel: SanitizedElectricalOcrEvidence | null;
  materialMarkers: string[];
  filteredOutLineCount: number;
  redactedPiiCategories: string[];
  rawTextRetained: false;
}

export interface ScrubbedKeyframe {
  index: number;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  buffer: Buffer;
  sha256: string;
  redactedBoxesApplied: number;
}

export interface MediaStreamAudit {
  mediaKind: 'image' | 'video';
  originalMimeType: string;
  outboundMimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  videoTrackCount: number;
  audioStreamCount: number;
  strippedMetadataTags: string[];
  verifiedMetadataRemoved: boolean;
  redactedRegionCount: number;
  redactedRegionKinds: SensitiveRegionKind[];
  keyframeCount: number;
  euPreprocessRegion: string;
  euPreprocessHost: string;
  preprocessedAtIso: string;
}

export interface PreprocessedEuMediaResult {
  keyframes: ScrubbedKeyframe[];
  sanitizedOcr: SanitizedConstructionOcrEvidence;
  sanitizedDescription: string;
  audit: MediaStreamAudit;
  euPrivacyVerified: true;
}

export interface VideoKeyframeExtractorResult {
  keyframes: Array<{
    buffer: Buffer;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    detectedSensitiveRegions?: RedactionBox[];
    rawOcrLines?: string[];
    containsUnredactedTextFrame?: boolean;
  }>;
  audioStreamCount: number;
  videoTrackCount: number;
  strippedMetadataTags?: string[];
}

export type VideoKeyframeExtractor = (input: {
  buffer: Buffer;
  mimeType: string;
  euRegion: string;
}) => Promise<VideoKeyframeExtractorResult>;

export type LocalEuOcrExtractor = (input: {
  keyframes: Array<{ buffer: Buffer; mimeType: string }>;
  euRegion: string;
}) => Promise<{
  rawOcrLines: string[];
  detectedSensitiveRegions?: RedactionBox[];
  containsUnredactedTextFrame?: boolean;
}>;

const APPROVED_EU_REGION_PATTERN =
  /^(?:eu|europe|eea|dk|se|no|fi|de|nl|fr|ie|fr-par|nl-ams|pl-waw)(?:[-_][a-z0-9-]+)?$/i;

const DISALLOWED_NON_EU_HOST_PATTERN =
  /(?:openrouter\.ai|api\.moonshot\.ai|api\.openai\.com|api\.anthropic\.com|api\.deepseek\.com|api\.groq\.com|generativelanguage\.googleapis\.com|agent-gateway\.livekit\.cloud|(?:^|[.-])(?:us|ap|sa|me|af|ca)-(?:east|west|south|north|central|northeast|southeast|northwest|southwest)-\d|(?:^|[.-])us-[a-z]+\d)/i;

const APPROVED_REMOTE_EU_HOST_PATTERN =
  /(?:127\.0\.0\.1|localhost|::1|\.eu(?:-[a-z0-9-]+)?\.|europe-[a-z0-9-]+|eu\.(?:api|preprocess|media)|\.dk$|\.eu$|(?:fr-par|nl-ams|pl-waw)\.(?:scw|scaleway))/i;

export function assertEuPreprocessingHost(policy?: EuPreprocessPolicyConfig): {
  region: string;
  host: string;
  mode: 'eu_remote_service' | 'eu_local_host';
  preprocessorUrl?: string;
} {
  const region = (
    policy?.region ??
    process.env.EU_MEDIA_PREPROCESS_REGION ??
    'eu-north-1'
  ).trim();

  if (!region || !APPROVED_EU_REGION_PATTERN.test(region)) {
    throw new EuPrivacyPreprocessingError(
      'EU_HOST_POLICY_VIOLATION',
      `Preprocessing region "${region || 'unset'}" is not an approved EU/EEA host region.`,
    );
  }

  const rawUrl = (
    policy?.preprocessorUrl ??
    process.env.EU_MEDIA_PREPROCESSOR_URL ??
    ''
  ).trim();
  const requireExternal =
    policy?.requireExternalPreprocessor ??
    process.env.EU_MEDIA_PREPROCESSOR_REQUIRED === 'true';

  if (requireExternal && !rawUrl) {
    throw new EuPrivacyPreprocessingError(
      'PREPROCESSOR_UNAVAILABLE',
      'EU_MEDIA_PREPROCESSOR_REQUIRED=true but EU_MEDIA_PREPROCESSOR_URL is not configured.',
    );
  }

  if (rawUrl) {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new EuPrivacyPreprocessingError(
        'EU_HOST_POLICY_VIOLATION',
        'EU_MEDIA_PREPROCESSOR_URL is not a valid URL.',
      );
    }
    const isLoopback = ['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname);
    if (parsed.protocol !== 'https:' && !(isLoopback && parsed.protocol === 'http:')) {
      throw new EuPrivacyPreprocessingError(
        'EU_HOST_POLICY_VIOLATION',
        'EU media preprocessor URL must use HTTPS (or loopback HTTP in test mode).',
      );
    }
    if (DISALLOWED_NON_EU_HOST_PATTERN.test(parsed.hostname)) {
      throw new EuPrivacyPreprocessingError(
        'EU_HOST_POLICY_VIOLATION',
        `Preprocessor host "${parsed.hostname}" is outside approved EU/EEA residency.`,
      );
    }
    if (!APPROVED_REMOTE_EU_HOST_PATTERN.test(parsed.hostname)) {
      throw new EuPrivacyPreprocessingError(
        'EU_HOST_POLICY_VIOLATION',
        `Preprocessor host "${parsed.hostname}" does not declare an approved EU/EEA host identity.`,
      );
    }
    return {
      region,
      host: parsed.hostname,
      mode: 'eu_remote_service',
      preprocessorUrl: rawUrl.replace(/\/$/, ''),
    };
  }

  return {
    region,
    host: `eu-inprocess.${region}.internal`,
    mode: 'eu_local_host',
  };
}

// ============================================================================
// CRC32 & Pure-TS PNG / JPEG / WebP Binary Scrubbing & Pixel Redaction
// ============================================================================

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildPngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function resolvePixelRect(
  box: RedactionBox,
  imgWidth: number,
  imgHeight: number,
): { x0: number; y0: number; x1: number; y1: number } {
  const isNormalized =
    box.coordinateSpace === 'normalized' ||
    (box.coordinateSpace !== 'pixels' &&
      box.x >= 0 &&
      box.y >= 0 &&
      box.width > 0 &&
      box.height > 0 &&
      box.x <= 1 &&
      box.y <= 1 &&
      box.width <= 1 &&
      box.height <= 1 &&
      (imgWidth > 2 || imgHeight > 2));

  const pxX = isNormalized ? Math.floor(box.x * imgWidth) : Math.floor(box.x);
  const pxY = isNormalized ? Math.floor(box.y * imgHeight) : Math.floor(box.y);
  const pxW = isNormalized ? Math.ceil(box.width * imgWidth) : Math.ceil(box.width);
  const pxH = isNormalized ? Math.ceil(box.height * imgHeight) : Math.ceil(box.height);

  const x0 = Math.max(0, Math.min(imgWidth - 1, pxX));
  const y0 = Math.max(0, Math.min(imgHeight - 1, pxY));
  const x1 = Math.max(x0 + 1, Math.min(imgWidth, pxX + Math.max(1, pxW)));
  const y1 = Math.max(y0 + 1, Math.min(imgHeight, pxY + Math.max(1, pxH)));
  return { x0, y0, x1, y1 };
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_STRIPPED_CHUNKS = new Set([
  'eXIf',
  'tEXt',
  'zTXt',
  'iTXt',
  'tIME',
  'pCAL',
  'sCAL',
  'oFFs',
  'iCCP',
]);
const PNG_ALLOWED_CHUNKS = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'gAMA',
  'cHRM',
  'sRGB',
  'pHYs',
  'bKGD',
]);

function scrubAndRedactPng(
  buffer: Buffer,
  boxes: RedactionBox[],
): { buffer: Buffer; strippedTags: string[]; redactedBoxesApplied: number } {
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new EuPrivacyPreprocessingError('INVALID_MEDIA_CONTAINER', 'Invalid PNG signature.');
  }

  let offset = 8;
  const keptChunks: Array<{ type: string; data: Buffer }> = [];
  const strippedTags: string[] = [];
  let ihdrData: Buffer | null = null;
  let seenIend = false;
  const idatBuffers: Buffer[] = [];

  while (offset < buffer.length) {
    if (offset + 12 > buffer.length) {
      throw new EuPrivacyPreprocessingError(
        'METADATA_STRIP_FAILED',
        'Truncated PNG chunk header; cannot verify metadata removal.',
      );
    }
    const len = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    const crcEnd = dataEnd + 4;
    if (crcEnd > buffer.length) {
      throw new EuPrivacyPreprocessingError(
        'METADATA_STRIP_FAILED',
        `Truncated PNG chunk "${type}"; cannot verify metadata removal.`,
      );
    }
    const data = buffer.subarray(dataStart, dataEnd);
    offset = crcEnd;

    if (type === 'IHDR') {
      ihdrData = Buffer.from(data);
    }
    if (type === 'IEND') {
      seenIend = true;
    }

    if (PNG_STRIPPED_CHUNKS.has(type)) {
      strippedTags.push(`png:${type}`);
      continue;
    }

    if (!PNG_ALLOWED_CHUNKS.has(type)) {
      // Strip any unknown ancillary chunk (lowercase first char) for zero metadata leak;
      // fail closed on unknown critical chunk.
      if (type[0] === type[0].toLowerCase()) {
        strippedTags.push(`png:${type}`);
        continue;
      }
      throw new EuPrivacyPreprocessingError(
        'METADATA_STRIP_FAILED',
        `Unsupported critical PNG chunk "${type}".`,
      );
    }

    if (type === 'IDAT') {
      idatBuffers.push(Buffer.from(data));
    } else {
      keptChunks.push({ type, data: Buffer.from(data) });
    }

    if (type === 'IEND') break;
  }

  if (!ihdrData || ihdrData.length < 13 || !seenIend || idatBuffers.length === 0) {
    throw new EuPrivacyPreprocessingError(
      'METADATA_STRIP_FAILED',
      'PNG is missing IHDR, IDAT, or IEND chunk.',
    );
  }

  let redactedBoxesApplied = 0;
  let finalIdatChunks = idatBuffers;

  if (boxes.length > 0) {
    const width = ihdrData.readUInt32BE(0);
    const height = ihdrData.readUInt32BE(4);
    const bitDepth = ihdrData[8];
    const colorType = ihdrData[9];
    const interlace = ihdrData[12];
    const channelCountMap: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
    const channels = channelCountMap[colorType];

    if (!channels || bitDepth !== 8 || interlace !== 0 || width === 0 || height === 0) {
      throw new EuPrivacyPreprocessingError(
        'REDACTION_FAILED',
        `Cannot apply pixel redaction on PNG format (bitDepth=${bitDepth}, colorType=${colorType}, interlace=${interlace}).`,
      );
    }

    let inflated: Buffer;
    try {
      inflated = inflateSync(Buffer.concat(idatBuffers));
    } catch {
      throw new EuPrivacyPreprocessingError(
        'REDACTION_FAILED',
        'Failed to inflate PNG pixel stream for redaction.',
      );
    }

    const stride = width * channels;
    const expectedLen = height * (1 + stride);
    if (inflated.length < expectedLen) {
      throw new EuPrivacyPreprocessingError(
        'REDACTION_FAILED',
        'PNG pixel stream shorter than declared IHDR dimensions.',
      );
    }

    const pixels = Buffer.alloc(height * stride);
    for (let y = 0; y < height; y += 1) {
      const rowStart = y * (1 + stride);
      const filterType = inflated[rowStart];
      const outRowOffset = y * stride;
      for (let x = 0; x < stride; x += 1) {
        const filt = inflated[rowStart + 1 + x];
        const left = x >= channels ? pixels[outRowOffset + x - channels] : 0;
        const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
        const upLeft = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels] : 0;
        let val = filt;
        if (filterType === 1) val = (filt + left) & 0xff;
        else if (filterType === 2) val = (filt + up) & 0xff;
        else if (filterType === 3) val = (filt + Math.floor((left + up) / 2)) & 0xff;
        else if (filterType === 4) val = (filt + paethPredictor(left, up, upLeft)) & 0xff;
        else if (filterType !== 0) {
          throw new EuPrivacyPreprocessingError(
            'REDACTION_FAILED',
            `Unsupported PNG scanline filter type ${filterType}.`,
          );
        }
        pixels[outRowOffset + x] = val;
      }
    }

    for (const box of boxes) {
      const { x0, y0, x1, y1 } = resolvePixelRect(box, width, height);
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const idx = (y * width + x) * channels;
          if (channels === 1) {
            pixels[idx] = 16;
          } else if (channels === 2) {
            pixels[idx] = 16;
            pixels[idx + 1] = 255;
          } else if (channels === 3) {
            pixels[idx] = 18;
            pixels[idx + 1] = 18;
            pixels[idx + 2] = 20;
          } else {
            pixels[idx] = 18;
            pixels[idx + 1] = 18;
            pixels[idx + 2] = 20;
            pixels[idx + 3] = 255;
          }
        }
      }
      redactedBoxesApplied += 1;
    }

    const encodedRows = Buffer.alloc(height * (1 + stride));
    for (let y = 0; y < height; y += 1) {
      encodedRows[y * (1 + stride)] = 0; // filter None
      pixels.copy(encodedRows, y * (1 + stride) + 1, y * stride, (y + 1) * stride);
    }
    finalIdatChunks = [deflateSync(encodedRows)];
  }

  const outParts: Buffer[] = [PNG_SIGNATURE];
  for (const chunk of keptChunks) {
    if (chunk.type === 'IEND') {
      for (const idat of finalIdatChunks) {
        outParts.push(buildPngChunk('IDAT', idat));
      }
    }
    outParts.push(buildPngChunk(chunk.type, chunk.data));
  }
  const output = Buffer.concat(outParts);

  // Post-scrub verification pass
  verifyPngMetadataStripped(output);
  return { buffer: output, strippedTags, redactedBoxesApplied };
}

function verifyPngMetadataStripped(buffer: Buffer): void {
  let offset = 8;
  let hasIhdr = false;
  let hasIend = false;
  while (offset < buffer.length) {
    if (offset + 12 > buffer.length) {
      throw new EuPrivacyPreprocessingError('METADATA_STRIP_FAILED', 'PNG post-scrub verification failed.');
    }
    const len = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    if (PNG_STRIPPED_CHUNKS.has(type)) {
      throw new EuPrivacyPreprocessingError(
        'METADATA_STRIP_FAILED',
        `Residual PNG metadata chunk "${type}" found after scrubbing.`,
      );
    }
    if (type === 'IHDR') hasIhdr = true;
    if (type === 'IEND') {
      hasIend = true;
      break;
    }
    offset += 12 + len;
  }
  if (!hasIhdr || !hasIend) {
    throw new EuPrivacyPreprocessingError('METADATA_STRIP_FAILED', 'Scrubbed PNG structure verification failed.');
  }
}

function scrubJpegMetadata(buffer: Buffer): { buffer: Buffer; strippedTags: string[] } {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    throw new EuPrivacyPreprocessingError('INVALID_MEDIA_CONTAINER', 'Invalid JPEG SOI header.');
  }

  const out: Buffer[] = [Buffer.from([0xff, 0xd8])];
  const strippedTags: string[] = [];
  let offset = 2;
  let seenSos = false;
  let seenEoi = false;

  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) {
      throw new EuPrivacyPreprocessingError(
        'METADATA_STRIP_FAILED',
        `Invalid JPEG marker framing at offset ${offset}; cannot verify EXIF removal.`,
      );
    }
    // Skip fill 0xFF bytes
    while (offset < buffer.length && buffer[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= buffer.length) break;

    const marker = buffer[offset];
    offset += 1;

    // Standalone markers without length
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(Buffer.from([0xff, marker]));
      continue;
    }
    if (marker === 0xd9) {
      out.push(Buffer.from([0xff, 0xd9]));
      seenEoi = true;
      break;
    }
    if (offset + 2 > buffer.length) {
      throw new EuPrivacyPreprocessingError(
        'METADATA_STRIP_FAILED',
        'Truncated JPEG segment length; cannot verify EXIF removal.',
      );
    }
    const segLen = buffer.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buffer.length) {
      throw new EuPrivacyPreprocessingError(
        'METADATA_STRIP_FAILED',
        `Invalid JPEG segment length ${segLen} at marker 0x${marker.toString(16)}.`,
      );
    }
    const segData = buffer.subarray(offset + 2, offset + segLen);
    offset += segLen;

    // Strip APP1..APP15 (EXIF, XMP, ICC, IPTC, Adobe, MakerNotes) and COM (0xFE)
    if ((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe) {
      const label =
        marker === 0xfe
          ? 'jpeg:COM'
          : `jpeg:APP${marker - 0xe0}${segData.subarray(0, 4).toString('ascii') === 'Exif' ? '(EXIF)' : ''}`;
      strippedTags.push(label);
      continue;
    }

    const lenBuf = Buffer.alloc(2);
    lenBuf.writeUInt16BE(segLen, 0);
    out.push(Buffer.from([0xff, marker]), lenBuf, Buffer.from(segData));

    if (marker === 0xda) {
      seenSos = true;
      // Copy entropy-coded scan data until EOI (0xFF 0xD9)
      const scanStart = offset;
      let i = scanStart;
      while (i < buffer.length - 1) {
        if (buffer[i] === 0xff) {
          const next = buffer[i + 1];
          if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
            i += 2;
            continue;
          }
          if (next === 0xff) {
            i += 1;
            continue;
          }
          if (next === 0xd9) {
            out.push(Buffer.from(buffer.subarray(scanStart, i + 2)));
            seenEoi = true;
            i += 2;
            break;
          }
        }
        i += 1;
      }
      if (!seenEoi) {
        throw new EuPrivacyPreprocessingError(
          'METADATA_STRIP_FAILED',
          'JPEG scan stream missing EOI marker; cannot verify metadata stripping.',
        );
      }
      break;
    }
  }

  if (!seenSos || !seenEoi) {
    throw new EuPrivacyPreprocessingError(
      'METADATA_STRIP_FAILED',
      'JPEG missing SOS or EOI marker; cannot guarantee clean image.',
    );
  }

  const scrubbed = Buffer.concat(out);
  verifyJpegMetadataStripped(scrubbed);
  return { buffer: scrubbed, strippedTags };
}

function verifyJpegMetadataStripped(buffer: Buffer): void {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    throw new EuPrivacyPreprocessingError('METADATA_STRIP_FAILED', 'Scrubbed JPEG failed SOI check.');
  }
  let offset = 2;
  while (offset < buffer.length - 1) {
    if (buffer[offset] !== 0xff) {
      throw new EuPrivacyPreprocessingError('METADATA_STRIP_FAILED', 'Scrubbed JPEG marker check failed.');
    }
    const marker = buffer[offset + 1];
    if (marker === 0xda) break; // SOS reached without any APP1..APP15 or COM
    if ((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe) {
      throw new EuPrivacyPreprocessingError(
        'METADATA_STRIP_FAILED',
        `Residual JPEG metadata marker 0x${marker.toString(16)} remained after scrubbing.`,
      );
    }
    const segLen = buffer.readUInt16BE(offset + 2);
    offset += 2 + segLen;
  }
}

function scrubWebpMetadata(buffer: Buffer): { buffer: Buffer; strippedTags: string[] } {
  if (
    buffer.length < 12 ||
    buffer.toString('ascii', 0, 4) !== 'RIFF' ||
    buffer.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    throw new EuPrivacyPreprocessingError('INVALID_MEDIA_CONTAINER', 'Invalid WebP RIFF header.');
  }

  const strippedTags: string[] = [];
  const chunks: Buffer[] = [];
  let offset = 12;

  while (offset < buffer.length) {
    if (offset + 8 > buffer.length) {
      throw new EuPrivacyPreprocessingError('METADATA_STRIP_FAILED', 'Truncated WebP chunk header.');
    }
    const fourcc = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const paddedSize = size + (size % 2);
    if (offset + 8 + paddedSize > buffer.length) {
      throw new EuPrivacyPreprocessingError(
        'METADATA_STRIP_FAILED',
        `Truncated WebP chunk "${fourcc}".`,
      );
    }
    const payload = Buffer.from(buffer.subarray(offset + 8, offset + 8 + size));
    offset += 8 + paddedSize;

    if (fourcc === 'EXIF' || fourcc === 'XMP ' || fourcc === 'ICCP') {
      strippedTags.push(`webp:${fourcc.trim()}`);
      continue;
    }

    if (fourcc === 'VP8X' && payload.length >= 1) {
      // Clear EXIF (bit 3: 0x08) and XMP (bit 2: 0x04) metadata flags in VP8X
      payload[0] = payload[0] & ~0x0c;
    }

    const header = Buffer.alloc(8);
    header.write(fourcc, 0, 4, 'ascii');
    header.writeUInt32LE(payload.length, 4);
    const pad = payload.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
    chunks.push(header, payload, pad);
  }

  const body = Buffer.concat([Buffer.from('WEBP', 'ascii'), ...chunks]);
  const riffHeader = Buffer.alloc(8);
  riffHeader.write('RIFF', 0, 4, 'ascii');
  riffHeader.writeUInt32LE(body.length, 4);
  const output = Buffer.concat([riffHeader, body]);

  // Verify no EXIF/XMP chunk remains
  let checkOffset = 12;
  while (checkOffset < output.length) {
    const fourcc = output.toString('ascii', checkOffset, checkOffset + 4);
    const size = output.readUInt32LE(checkOffset + 4);
    if (fourcc === 'EXIF' || fourcc === 'XMP ') {
      throw new EuPrivacyPreprocessingError(
        'METADATA_STRIP_FAILED',
        `Residual WebP "${fourcc.trim()}" metadata remained after scrubbing.`,
      );
    }
    checkOffset += 8 + size + (size % 2);
  }

  return { buffer: output, strippedTags };
}

async function redactNonPngImageToPng(
  buffer: Buffer,
  mimeType: string,
  boxes: RedactionBox[],
): Promise<Buffer> {
  // Convert JPEG/WebP/HEIC into lossless PNG using local EU-host rasterizer (PIL or ffmpeg),
  // then pass through pure-TS scrubAndRedactPng for pixel-masking + zero-chunk verification.
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'omni-eu-redact-'));
  const ext = mimeType === 'image/webp' ? 'webp' : mimeType === 'image/heic' ? 'heic' : 'jpg';
  const inPath = path.join(tmpDir, `in.${ext}`);
  const outPath = path.join(tmpDir, 'out.png');
  try {
    await fs.writeFile(inPath, buffer);
    try {
      await execFileAsync('python3', [
        '-c',
        'import sys; from PIL import Image; Image.open(sys.argv[1]).convert("RGBA").save(sys.argv[2], "PNG")',
        inPath,
        outPath,
      ]);
      const pngBuf = await fs.readFile(outPath);
      return pngBuf;
    } catch {
      try {
        await execFileAsync('ffmpeg', ['-y', '-i', inPath, '-map_metadata', '-1', outPath]);
        const pngBuf = await fs.readFile(outPath);
        return pngBuf;
      } catch {
        throw new EuPrivacyPreprocessingError(
          boxes.length > 0 ? 'REDACTION_FAILED' : 'METADATA_STRIP_FAILED',
          `Cannot convert/redact ${mimeType} without local PNG rasterizer.`,
        );
      }
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function stripImageMetadataAndVerify(
  buffer: Buffer,
  mimeType: string,
  boxes: RedactionBox[] = [],
): Promise<{
  buffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  strippedTags: string[];
  redactedBoxesApplied: number;
}> {
  if (mimeType === 'image/png') {
    const res = scrubAndRedactPng(buffer, boxes);
    return { ...res, mimeType: 'image/png' };
  }

  if (mimeType === 'image/jpeg') {
    if (boxes.length > 0) {
      const pngBuf = await redactNonPngImageToPng(buffer, mimeType, boxes);
      const res = scrubAndRedactPng(pngBuf, boxes);
      return {
        buffer: res.buffer,
        mimeType: 'image/png',
        strippedTags: ['jpeg:transcoded_to_png', ...res.strippedTags],
        redactedBoxesApplied: res.redactedBoxesApplied,
      };
    }
    const res = scrubJpegMetadata(buffer);
    return { ...res, mimeType: 'image/jpeg', redactedBoxesApplied: 0 };
  }

  if (mimeType === 'image/webp') {
    if (boxes.length > 0) {
      const pngBuf = await redactNonPngImageToPng(buffer, mimeType, boxes);
      const res = scrubAndRedactPng(pngBuf, boxes);
      return {
        buffer: res.buffer,
        mimeType: 'image/png',
        strippedTags: ['webp:transcoded_to_png', ...res.strippedTags],
        redactedBoxesApplied: res.redactedBoxesApplied,
      };
    }
    const res = scrubWebpMetadata(buffer);
    return { ...res, mimeType: 'image/webp', redactedBoxesApplied: 0 };
  }

  if (mimeType === 'image/heic' || mimeType === 'image/avif') {
    const pngBuf = await redactNonPngImageToPng(buffer, mimeType, boxes);
    const res = scrubAndRedactPng(pngBuf, boxes);
    return {
      buffer: res.buffer,
      mimeType: 'image/png',
      strippedTags: [`${mimeType}:transcoded_to_png`, ...res.strippedTags],
      redactedBoxesApplied: res.redactedBoxesApplied,
    };
  }

  throw new EuPrivacyPreprocessingError(
    'INVALID_MEDIA_CONTAINER',
    `Unsupported image MIME type for EU privacy scrubbing: ${mimeType}`,
  );
}

// ============================================================================
// Video Container Stream Inspection & Audio-Free Keyframe Extraction
// ============================================================================

export function inspectVideoContainerStreams(
  buffer: Buffer,
  mimeType: string,
): {
  videoTrackCount: number;
  audioStreamCount: number;
  detectedMetadataTags: string[];
} {
  const detectedMetadataTags: string[] = [];
  let videoTrackCount = 0;
  let audioStreamCount = 0;

  if (mimeType === 'video/mp4' || mimeType === 'video/quicktime') {
    const scanBmffBoxes = (start: number, end: number, depth: number) => {
      if (depth > 8) return;
      let pos = start;
      while (pos + 8 <= end) {
        let size = buffer.readUInt32BE(pos);
        const type = buffer.toString('ascii', pos + 4, pos + 8);
        let headerLen = 8;
        if (size === 1 && pos + 16 <= end) {
          size = Number(buffer.readBigUInt64BE(pos + 8));
          headerLen = 16;
        } else if (size === 0) {
          size = end - pos;
        }
        if (size < headerLen || pos + size > end) break;

        if (type === 'udta' || type === 'meta' || type === '©xyz' || type === 'XMP_' || type === 'GPS ') {
          detectedMetadataTags.push(`bmff:${type.trim()}`);
        }
        if (type === 'hdlr' && pos + headerLen + 12 <= pos + size) {
          const handlerType = buffer.toString('ascii', pos + headerLen + 8, pos + headerLen + 12);
          if (handlerType === 'vide') videoTrackCount += 1;
          else if (handlerType === 'soun') audioStreamCount += 1;
        }
        if (['moov', 'trak', 'mdia', 'udta', 'meta'].includes(type)) {
          const childOffset = type === 'meta' ? pos + headerLen + 4 : pos + headerLen;
          if (childOffset < pos + size) {
            scanBmffBoxes(childOffset, pos + size, depth + 1);
          }
        }
        pos += size;
      }
    };
    scanBmffBoxes(0, buffer.length, 0);
  } else if (mimeType === 'video/webm') {
    // Lightweight EBML scan for WebM TrackType (0x83 0x81 0x01=video, 0x02=audio) & Tags (0x12 0x54 0xC3 0x67)
    for (let i = 0; i + 2 < buffer.length; i += 1) {
      if (buffer[i] === 0x83 && buffer[i + 1] === 0x81) {
        if (buffer[i + 2] === 0x01) videoTrackCount += 1;
        if (buffer[i + 2] === 0x02) audioStreamCount += 1;
      }
    }
    if (buffer.includes(Buffer.from([0x12, 0x54, 0xc3, 0x67]))) {
      detectedMetadataTags.push('ebml:Tags');
    }
  }

  return { videoTrackCount, audioStreamCount, detectedMetadataTags };
}

async function runLocalFfmpegKeyframeExtraction(input: {
  buffer: Buffer;
  mimeType: string;
}): Promise<VideoKeyframeExtractorResult> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'omni-eu-video-'));
  const ext =
    input.mimeType === 'video/quicktime'
      ? 'mov'
      : input.mimeType === 'video/webm'
        ? 'webm'
        : 'mp4';
  const inPath = path.join(tmpDir, `upload.${ext}`);
  const outPattern = path.join(tmpDir, 'frame-%02d.png');

  try {
    await fs.writeFile(inPath, input.buffer);

    let probeAudioCount = 0;
    let probeVideoCount = 0;
    try {
      const { stdout } = await execFileAsync('ffprobe', [
        '-v',
        'error',
        '-show_streams',
        '-of',
        'json',
        inPath,
      ]);
      const parsed = JSON.parse(stdout) as {
        streams?: Array<{ codec_type?: string }>;
      };
      for (const stream of parsed.streams ?? []) {
        if (stream.codec_type === 'audio') probeAudioCount += 1;
        if (stream.codec_type === 'video') probeVideoCount += 1;
      }
    } catch {
      throw new EuPrivacyPreprocessingError(
        'PREPROCESSOR_UNAVAILABLE',
        'EU local ffprobe is unavailable or failed to inspect video streams; failing closed.',
      );
    }

    if (probeVideoCount === 0) {
      throw new EuPrivacyPreprocessingError(
        'VIDEO_AUDIO_STRIP_FAILED',
        'Video container contains zero video streams; cannot emit scrubbed keyframes.',
      );
    }

    // Extract audio-free, metadata-stripped PNG keyframes (up to 6 frames)
    await execFileAsync('ffmpeg', [
      '-y',
      '-i',
      inPath,
      '-an',
      '-sn',
      '-dn',
      '-map_metadata',
      '-1',
      '-vf',
      'fps=1/3,scale=w=min(1280\\,iw):h=-2',
      '-frames:v',
      '6',
      outPattern,
    ]).catch((err: unknown) => {
      throw new EuPrivacyPreprocessingError(
        'VIDEO_AUDIO_STRIP_FAILED',
        `ffmpeg audio-free keyframe extraction failed: ${err instanceof Error ? err.message : 'unknown'}`,
      );
    });

    const files = (await fs.readdir(tmpDir))
      .filter((name) => /^frame-\d+\.png$/.test(name))
      .sort();

    if (files.length === 0) {
      throw new EuPrivacyPreprocessingError(
        'VIDEO_AUDIO_STRIP_FAILED',
        'ffmpeg extracted zero audio-free keyframes; failing closed.',
      );
    }

    const keyframes = await Promise.all(
      files.map(async (file) => ({
        buffer: await fs.readFile(path.join(tmpDir, file)),
        mimeType: 'image/png' as const,
      })),
    );

    return {
      keyframes,
      audioStreamCount: 0, // PNG frames physically carry zero audio tracks
      videoTrackCount: probeVideoCount,
      strippedMetadataTags: probeAudioCount > 0 ? [`stripped_audio_streams:${probeAudioCount}`] : [],
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

// ============================================================================
// Bounded Construction-Only OCR Filtering & PII Stripping (EU Host Only)
// ============================================================================

const ALLOWED_CIRCUIT_LABELS = new Set([
  'LYS',
  'KØKKEN',
  'BAD',
  'BADEVÆRELSE',
  'OVN',
  'KRAFT',
  'VASKEMASKINE',
  'TØRRETUMBLER',
  'OPVASKER',
  'KOMFUR',
  'STIK',
  'STIKKONTAKT',
  'STUE',
  'VÆRELSE',
  'GANG',
  'LOFT',
  'KÆLDER',
  'HPFI',
  'HFI',
  'RCD',
  'VARMEPUMPE',
  'LADER',
]);

const ALLOWED_MATERIAL_MARKERS = [
  'ETERNIT',
  'SWISSPEARL',
  'CEMBERIT',
  'ALFIX',
  'PUKKILA',
  'LIP',
  'ASBESTOLUX',
  'NAVILITE',
  'DÆMPA',
  'PURUS',
  'BLÜCHER',
  'DANFOSS',
  'LAURITZ KNUDSEN',
  'SCHNEIDER',
  'HAGER',
  'SIEMENS',
];

const CPR_PATTERN = /\b(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])\d{2}[-\s]?\d{4}\b/;
const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_PATTERN =
  /(?:\+45\s?|0045\s?)(?:\d[\s-]?){8}\b|\b\d{2}[\s-]\d{2}[\s-]\d{2}[\s-]\d{2}\b|\b(?:TLF|TELEFON|MOBIL)\s*[:.]?\s*\d{8}\b/i;

export function sanitizeConstructionOcrText(
  rawOcrLines: readonly string[],
  options?: {
    containsUnredactedTextFrame?: boolean;
    redactionApplied?: boolean;
  },
): SanitizedConstructionOcrEvidence {
  if (options?.containsUnredactedTextFrame && !options?.redactionApplied) {
    throw new EuPrivacyPreprocessingError(
      'UNREDACTED_TEXT_BLOCKED',
      'Unredacted text frame detected; outbound dispatch blocked by EU privacy policy.',
    );
  }

  const asbestosStampCandidates: SanitizedAsbestosStampCandidate[] = [];
  const seenStampTokens = new Set<string>();
  const fuseAmps = new Set<string>();
  const circuitLabels = new Set<string>();
  const materialMarkers = new Set<string>();
  const piiCategories = new Set<string>();

  let rcdType: SanitizedElectricalOcrEvidence['rcdType'] = 'UNKNOWN';
  let rcdRatingMa: number | null = null;
  let hasTestButtonMarking = false;
  let maxAmpereMarkingPresent = false;
  let electricalSignalDetected = false;
  let filteredOutLineCount = 0;

  for (const rawLine of rawOcrLines) {
    const line = rawLine.trim();
    if (!line) continue;

    let lineMatchedConstruction = false;

    // Classify PII patterns first without retaining raw PII text
    if (CPR_PATTERN.test(line)) {
      piiCategories.add('cpr_number');
      filteredOutLineCount += 1;
      continue;
    }
    if (EMAIL_PATTERN.test(line)) {
      piiCategories.add('email');
      filteredOutLineCount += 1;
      continue;
    }
    if (PHONE_PATTERN.test(line)) {
      piiCategories.add('phone');
      filteredOutLineCount += 1;
      continue;
    }
    if (/\b(?:navn|patient|recept|medicin|cpr|konto|iban|netbank|password|adgangskode|gade|vej|alle|allé|adresse)\b/i.test(line)) {
      piiCategories.add('personal_or_medical_text');
      filteredOutLineCount += 1;
      continue;
    }

    const upper = line.toUpperCase();

    // 1. Asbestos roof / sheet stamp patterns (typed bounded extraction only)
    const addStamp = (token: string, patternKind: AsbestosStampPatternKind) => {
      const normalized = token.replace(/\s+/g, ' ').trim().slice(0, 24);
      if (!normalized || seenStampTokens.has(`${patternKind}:${normalized}`)) return;
      seenStampTokens.add(`${patternKind}:${normalized}`);
      asbestosStampCandidates.push({
        token: normalized,
        patternKind,
        ocrAloneCanClear: false,
      });
      lineMatchedConstruction = true;
    };

    for (const m of upper.matchAll(/\b(?:B[5679]|SLATE|PLADE)?\s*([A-Z0-9]{1,6})\s+(NT|AF)\b/g)) {
      addStamp(`${m[1]} ${m[2]}`, 'non_asbestos_nt_af');
    }
    for (const m of upper.matchAll(/\b(49\d{4,6})\b/g)) {
      addStamp(m[1], 'non_asbestos_49_code');
    }
    for (const m of upper.matchAll(/\b([45]\d{7})\b/g)) {
      addStamp(m[1], 'non_asbestos_8_digit_4_or_5');
    }
    for (const m of upper.matchAll(/\b([01356789]\d{4,6})\b/g)) {
      // Avoid classifying standalone amperage/year unless 5-7 digits
      addStamp(m[1], 'suspect_5_to_7_digit');
    }
    for (const m of upper.matchAll(/(?:HUSGAVL|GAVLSYMBOL|GAVL)\s*[-:#]?\s*(\d{2,8})/g)) {
      addStamp(`HUSGAVL ${m[1]}`, 'non_asbestos_gable_digits');
    }
    if (/\b(?:ETERNIT|TAGPLADE|BØLGEPLADE|BAGSIDE|MALING|DATO|B[5679])\b/.test(upper)) {
      for (const m of upper.matchAll(/\b(9\d|199\d|20[0-2]\d)\b/g)) {
        addStamp(`DATE>${m[1]}`, 'non_asbestos_paint_date_gt89');
      }
    }

    // 2. Electrical panel OCR markers (HPFI/HFI, 30 mA, Test button, Diazed amperages, room labels)
    if (/\bHPFI\b|TYPE\s*A\b/.test(upper)) {
      rcdType = 'HPFI_TYPE_A';
      electricalSignalDetected = true;
      lineMatchedConstruction = true;
    } else if (/\bHFI\b|TYPE\s*AC\b/.test(upper)) {
      if (rcdType === 'UNKNOWN') rcdType = 'HFI_TYPE_AC';
      electricalSignalDetected = true;
      lineMatchedConstruction = true;
    } else if (/\bTYPE\s*B\b/.test(upper)) {
      rcdType = 'TYPE_B';
      electricalSignalDetected = true;
      lineMatchedConstruction = true;
    }

    if (/\b30\s*MA\b|0[,.]03\s*A\b/.test(upper)) {
      rcdRatingMa = 30;
      electricalSignalDetected = true;
      lineMatchedConstruction = true;
    } else if (/\b100\s*MA\b/.test(upper)) {
      rcdRatingMa = 100;
      electricalSignalDetected = true;
      lineMatchedConstruction = true;
    } else if (/\b300\s*MA\b/.test(upper)) {
      rcdRatingMa = 300;
      electricalSignalDetected = true;
      lineMatchedConstruction = true;
    }

    if (/\bTEST\b|\bPRØVEKNAP\b|\bTRYK\s*T\b/.test(upper)) {
      hasTestButtonMarking = true;
      electricalSignalDetected = true;
      lineMatchedConstruction = true;
    }
    if (/\bMAX\.?\s*(?:10|13|16|20|25|35)\s*A\b|\bMAKS\.?\s*\d+\s*A\b/.test(upper)) {
      maxAmpereMarkingPresent = true;
      electricalSignalDetected = true;
      lineMatchedConstruction = true;
    }
    for (const m of upper.matchAll(/\b(6|10|13|16|20|25|32|35)\s*A\b/g)) {
      fuseAmps.add(`${m[1]}A`);
      electricalSignalDetected = true;
      lineMatchedConstruction = true;
    }
    for (const label of ALLOWED_CIRCUIT_LABELS) {
      if (new RegExp(`\\b${label}\\b`).test(upper)) {
        circuitLabels.add(label);
        electricalSignalDetected = true;
        lineMatchedConstruction = true;
      }
    }
    for (const m of upper.matchAll(/\bGRUPPE\s*(\d{1,2})\b/g)) {
      circuitLabels.add(`GRUPPE ${m[1]}`);
      electricalSignalDetected = true;
      lineMatchedConstruction = true;
    }

    // 3. Approved construction material markers
    for (const marker of ALLOWED_MATERIAL_MARKERS) {
      if (upper.includes(marker)) {
        materialMarkers.add(marker);
        lineMatchedConstruction = true;
      }
    }

    if (!lineMatchedConstruction) {
      piiCategories.add('unclassified_text');
      filteredOutLineCount += 1;
    }
  }

  return {
    asbestosStampCandidates,
    electricalPanel: electricalSignalDetected
      ? {
          rcdType,
          rcdRatingMa,
          hasTestButtonMarking,
          fuseAmperageMarkings: [...fuseAmps],
          circuitLabelsSanitized: [...circuitLabels],
          maxAmpereMarkingPresent,
        }
      : null,
    materialMarkers: [...materialMarkers],
    filteredOutLineCount,
    redactedPiiCategories: [...piiCategories],
    rawTextRetained: false,
  };
}

export function scrubCaptionForExternalAi(description?: string): string {
  if (!description) return '';
  return description
    .replace(/\b\d{6}[-\s]?\d{4}\b/g, '[CPR-FJERNET]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL-FJERNET]')
    .replace(/(?:\+45\s?|0045\s?)(?:\d[\s-]?){8}\b/g, '[TLF-FJERNET]')
    .trim()
    .slice(0, 1200);
}

// ============================================================================
// Main EU-Host Preprocessing Pipeline (Must Succeed Before Any Provider Dispatch)
// ============================================================================

export async function preprocessMediaForEuInspection(input: {
  buffer: Buffer;
  mimeType: string;
  mediaKind: 'image' | 'video';
  description?: string;
  policy?: EuPreprocessPolicyConfig;
  detectedSensitiveRegions?: RedactionBox[];
  rawOcrLines?: string[];
  containsUnredactedTextFrame?: boolean;
  videoProcessor?: VideoKeyframeExtractor;
  ocrExtractor?: LocalEuOcrExtractor;
  remotePreprocessorFetch?: typeof fetch;
}): Promise<PreprocessedEuMediaResult> {
  const euHost = assertEuPreprocessingHost(input.policy);
  const sensitiveBoxes = input.detectedSensitiveRegions ?? [];
  const allRawOcrLines: string[] = [...(input.rawOcrLines ?? [])];
  let containsUnredactedTextFrame = Boolean(input.containsUnredactedTextFrame);

  // Remote EU microservice path (when EU_MEDIA_PREPROCESSOR_URL is configured)
  if (euHost.mode === 'eu_remote_service' && euHost.preprocessorUrl) {
    const fetchFn = input.remotePreprocessorFetch ?? fetch;
    let res: Response;
    try {
      res = await fetchFn(`${euHost.preprocessorUrl}/preprocess`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-EU-Preprocess-Region': euHost.region,
        },
        body: JSON.stringify({
          mediaKind: input.mediaKind,
          mimeType: input.mimeType,
          base64Data: input.buffer.toString('base64'),
          detectedSensitiveRegions: sensitiveBoxes,
        }),
        signal: AbortSignal.timeout(30_000),
        cache: 'no-store',
      });
    } catch (err: unknown) {
      throw new EuPrivacyPreprocessingError(
        'PREPROCESSOR_UNAVAILABLE',
        `EU media preprocessing service unreachable: ${err instanceof Error ? err.message : 'network error'}`,
      );
    }

    if (!res.ok) {
      throw new EuPrivacyPreprocessingError(
        'PREPROCESSOR_UNAVAILABLE',
        `EU media preprocessing service returned HTTP ${res.status}.`,
      );
    }

    const remotePayload = (await res.json()) as {
      keyframes?: Array<{ base64Data: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }>;
      audioStreamCount?: number;
      videoTrackCount?: number;
      strippedMetadataTags?: string[];
      rawOcrLines?: string[];
      redactedRegionCount?: number;
      redactedRegionKinds?: SensitiveRegionKind[];
      containsUnredactedTextFrame?: boolean;
    };

    if ((remotePayload.audioStreamCount ?? 1) !== 0) {
      throw new EuPrivacyPreprocessingError(
        'VIDEO_AUDIO_STRIP_FAILED',
        'EU preprocessor returned non-zero audio stream count; blocking dispatch.',
      );
    }
    if (!remotePayload.keyframes || remotePayload.keyframes.length === 0) {
      throw new EuPrivacyPreprocessingError(
        'METADATA_STRIP_FAILED',
        'EU preprocessor emitted zero keyframes; blocking dispatch.',
      );
    }

    // Independently scrub & verify every keyframe returned by remote EU preprocessor
    const keyframes: ScrubbedKeyframe[] = [];
    const strippedTags = new Set<string>(remotePayload.strippedMetadataTags ?? []);
    for (let i = 0; i < remotePayload.keyframes.length; i += 1) {
      const kf = remotePayload.keyframes[i];
      const kfBuffer = Buffer.from(kf.base64Data, 'base64');
      const scrubbed = await stripImageMetadataAndVerify(kfBuffer, kf.mimeType, []);
      scrubbed.strippedTags.forEach((t) => strippedTags.add(t));
      keyframes.push({
        index: i,
        mimeType: scrubbed.mimeType,
        buffer: scrubbed.buffer,
        sha256: createHash('sha256').update(scrubbed.buffer).digest('hex'),
        redactedBoxesApplied: remotePayload.redactedRegionCount ?? sensitiveBoxes.length,
      });
    }

    if (remotePayload.rawOcrLines) {
      allRawOcrLines.push(...remotePayload.rawOcrLines);
    }
    containsUnredactedTextFrame =
      containsUnredactedTextFrame || Boolean(remotePayload.containsUnredactedTextFrame);

    const sanitizedOcr = sanitizeConstructionOcrText(allRawOcrLines, {
      containsUnredactedTextFrame,
      redactionApplied: (remotePayload.redactedRegionCount ?? sensitiveBoxes.length) > 0,
    });

    return {
      keyframes,
      sanitizedOcr,
      sanitizedDescription: scrubCaptionForExternalAi(input.description),
      audit: {
        mediaKind: input.mediaKind,
        originalMimeType: input.mimeType,
        outboundMimeType: keyframes[0].mimeType,
        videoTrackCount: remotePayload.videoTrackCount ?? (input.mediaKind === 'video' ? 1 : 0),
        audioStreamCount: 0,
        strippedMetadataTags: [...strippedTags],
        verifiedMetadataRemoved: true,
        redactedRegionCount: remotePayload.redactedRegionCount ?? sensitiveBoxes.length,
        redactedRegionKinds:
          remotePayload.redactedRegionKinds ?? [...new Set(sensitiveBoxes.map((b) => b.kind))],
        keyframeCount: keyframes.length,
        euPreprocessRegion: euHost.region,
        euPreprocessHost: euHost.host,
        preprocessedAtIso: new Date().toISOString(),
      },
      euPrivacyVerified: true,
    };
  }

  // Local EU-host processing path
  if (input.mediaKind === 'image') {
    const scrubbed = await stripImageMetadataAndVerify(
      input.buffer,
      input.mimeType,
      sensitiveBoxes,
    );

    const imageRedactedKinds = new Set<SensitiveRegionKind>(sensitiveBoxes.map((b) => b.kind));

    if (input.ocrExtractor) {
      const ocrRes = await input.ocrExtractor({
        keyframes: [{ buffer: scrubbed.buffer, mimeType: scrubbed.mimeType }],
        euRegion: euHost.region,
      });
      allRawOcrLines.push(...ocrRes.rawOcrLines);
      if (ocrRes.containsUnredactedTextFrame) {
        containsUnredactedTextFrame = true;
      }
      if (ocrRes.detectedSensitiveRegions?.length) {
        // Always re-run pixel redaction when OCR discovers additional sensitive regions,
        // even if initial sensitiveBoxes were already applied.
        ocrRes.detectedSensitiveRegions.forEach((b) => imageRedactedKinds.add(b.kind));
        const reScrubbed = await stripImageMetadataAndVerify(
          scrubbed.buffer,
          scrubbed.mimeType,
          ocrRes.detectedSensitiveRegions,
        );
        scrubbed.buffer = reScrubbed.buffer;
        scrubbed.mimeType = reScrubbed.mimeType;
        scrubbed.redactedBoxesApplied += reScrubbed.redactedBoxesApplied;
        scrubbed.strippedTags.push(...reScrubbed.strippedTags);
      }
    }

    const sanitizedOcr = sanitizeConstructionOcrText(allRawOcrLines, {
      containsUnredactedTextFrame,
      redactionApplied: scrubbed.redactedBoxesApplied > 0,
    });

    const keyframe: ScrubbedKeyframe = {
      index: 0,
      mimeType: scrubbed.mimeType,
      buffer: scrubbed.buffer,
      sha256: createHash('sha256').update(scrubbed.buffer).digest('hex'),
      redactedBoxesApplied: scrubbed.redactedBoxesApplied,
    };

    return {
      keyframes: [keyframe],
      sanitizedOcr,
      sanitizedDescription: scrubCaptionForExternalAi(input.description),
      audit: {
        mediaKind: 'image',
        originalMimeType: input.mimeType,
        outboundMimeType: keyframe.mimeType,
        videoTrackCount: 0,
        audioStreamCount: 0,
        strippedMetadataTags: scrubbed.strippedTags,
        verifiedMetadataRemoved: true,
        redactedRegionCount: keyframe.redactedBoxesApplied,
        redactedRegionKinds: [...imageRedactedKinds],
        keyframeCount: 1,
        euPreprocessRegion: euHost.region,
        euPreprocessHost: euHost.host,
        preprocessedAtIso: new Date().toISOString(),
      },
      euPrivacyVerified: true,
    };
  }

  // Video path: NEVER dispatch raw video bytes. Must extract audio-free keyframes on EU host.
  const containerAudit = inspectVideoContainerStreams(input.buffer, input.mimeType);
  const extractor = input.videoProcessor ?? runLocalFfmpegKeyframeExtraction;
  const extracted = await extractor({
    buffer: input.buffer,
    mimeType: input.mimeType,
    euRegion: euHost.region,
  });

  if (extracted.audioStreamCount !== 0) {
    throw new EuPrivacyPreprocessingError(
      'VIDEO_AUDIO_STRIP_FAILED',
      `Video preprocessing failed audio removal check: audioStreamCount=${extracted.audioStreamCount}.`,
    );
  }
  if (!extracted.keyframes || extracted.keyframes.length === 0) {
    throw new EuPrivacyPreprocessingError(
      'VIDEO_AUDIO_STRIP_FAILED',
      'Video preprocessing produced zero audio-free keyframes; blocking dispatch.',
    );
  }

  const strippedTags = new Set<string>([
    ...containerAudit.detectedMetadataTags,
    ...(extracted.strippedMetadataTags ?? []),
  ]);
  if (containerAudit.audioStreamCount > 0) {
    strippedTags.add(`video:stripped_audio_tracks:${containerAudit.audioStreamCount}`);
  }

  const keyframes: ScrubbedKeyframe[] = [];
  const allRedactedKinds = new Set<SensitiveRegionKind>(sensitiveBoxes.map((b) => b.kind));
  let totalRedactedBoxes = 0;

  for (let i = 0; i < extracted.keyframes.length; i += 1) {
    const rawFrame = extracted.keyframes[i];
    const frameBoxes = [...sensitiveBoxes, ...(rawFrame.detectedSensitiveRegions ?? [])];
    frameBoxes.forEach((b) => allRedactedKinds.add(b.kind));

    const scrubbed = await stripImageMetadataAndVerify(
      rawFrame.buffer,
      rawFrame.mimeType,
      frameBoxes,
    );
    scrubbed.strippedTags.forEach((t) => strippedTags.add(t));
    totalRedactedBoxes += scrubbed.redactedBoxesApplied;

    if (rawFrame.rawOcrLines) {
      allRawOcrLines.push(...rawFrame.rawOcrLines);
    }
    // Enforce unredacted text blocking per frame so redacting frame 0 cannot mask an unredacted frame N.
    if (rawFrame.containsUnredactedTextFrame && scrubbed.redactedBoxesApplied === 0) {
      throw new EuPrivacyPreprocessingError(
        'UNREDACTED_TEXT_BLOCKED',
        `Unredacted text frame detected at keyframe ${i}; outbound dispatch blocked by EU privacy policy.`,
      );
    }

    keyframes.push({
      index: i,
      mimeType: scrubbed.mimeType,
      buffer: scrubbed.buffer,
      sha256: createHash('sha256').update(scrubbed.buffer).digest('hex'),
      redactedBoxesApplied: scrubbed.redactedBoxesApplied,
    });
  }

  if (input.ocrExtractor) {
    const ocrRes = await input.ocrExtractor({
      keyframes: keyframes.map((k) => ({ buffer: k.buffer, mimeType: k.mimeType })),
      euRegion: euHost.region,
    });
    allRawOcrLines.push(...ocrRes.rawOcrLines);
    if (ocrRes.detectedSensitiveRegions?.length) {
      ocrRes.detectedSensitiveRegions.forEach((b) => allRedactedKinds.add(b.kind));
      for (let i = 0; i < keyframes.length; i += 1) {
        const reScrubbed = await stripImageMetadataAndVerify(
          keyframes[i].buffer,
          keyframes[i].mimeType,
          ocrRes.detectedSensitiveRegions,
        );
        reScrubbed.strippedTags.forEach((t) => strippedTags.add(t));
        totalRedactedBoxes += reScrubbed.redactedBoxesApplied;
        keyframes[i] = {
          index: i,
          mimeType: reScrubbed.mimeType,
          buffer: reScrubbed.buffer,
          sha256: createHash('sha256').update(reScrubbed.buffer).digest('hex'),
          redactedBoxesApplied:
            keyframes[i].redactedBoxesApplied + reScrubbed.redactedBoxesApplied,
        };
      }
    }
    if (ocrRes.containsUnredactedTextFrame && !(ocrRes.detectedSensitiveRegions?.length)) {
      throw new EuPrivacyPreprocessingError(
        'UNREDACTED_TEXT_BLOCKED',
        'Unredacted text frame detected by EU OCR extractor; outbound dispatch blocked.',
      );
    }
  }

  const sanitizedOcr = sanitizeConstructionOcrText(allRawOcrLines, {
    containsUnredactedTextFrame,
    redactionApplied: totalRedactedBoxes > 0,
  });

  return {
    keyframes,
    sanitizedOcr,
    sanitizedDescription: scrubCaptionForExternalAi(input.description),
    audit: {
      mediaKind: 'video',
      originalMimeType: input.mimeType,
      outboundMimeType: keyframes[0].mimeType,
      videoTrackCount: extracted.videoTrackCount || containerAudit.videoTrackCount || 1,
      audioStreamCount: 0,
      strippedMetadataTags: [...strippedTags],
      verifiedMetadataRemoved: true,
      redactedRegionCount: totalRedactedBoxes,
      redactedRegionKinds: [...allRedactedKinds],
      keyframeCount: keyframes.length,
      euPreprocessRegion: euHost.region,
      euPreprocessHost: euHost.host,
      preprocessedAtIso: new Date().toISOString(),
    },
    euPrivacyVerified: true,
  };
}
