import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { deflateSync, inflateSync } from 'node:zlib';
import {
  EuPrivacyPreprocessingError,
  assertEuPreprocessingHost,
  inspectVideoContainerStreams,
  preprocessMediaForEuInspection,
  sanitizeConstructionOcrText,
} from '../src/lib/media/privacy-scrub';
import {
  EuZdrRoutingError,
  assertEuZdrInferencePolicy,
  hasEuZdrMultimodalProviderConfigured,
  inferenceEuZdrMultimodalJson,
  type EuZdrInferencePolicyConfig,
} from '../src/lib/ai/inference';
import {
  analyzeCustomerMediaBufferWithKimi,
  evaluateInspectionSafetyGates,
  hasMultimodalProviderConfigured,
  runAndPersistCustomerMediaInspection,
} from '../src/lib/ai/video-inspector';
import { VideoInspectionResultSchema, type VideoInspectionResult } from '../src/contracts/unit-economics';
import { validateMediaMagicBytes } from '../src/lib/media/magic-bytes';
import { signMediaUploadToken } from '../src/lib/media/tokens';
import { adminSql } from '../src/lib/db/client';

const execFileAsync = promisify(execFile);

after(async () => {
  await adminSql.end({ timeout: 1 }).catch(() => undefined);
});

process.env.SESSION_SECRET ||= '024e8d23c9bd203300bcb3ae2e4e075507305f2b1b63f2cc7d776650ee76a7fe';

// ============================================================================
// Synthetic Binary Fixture Builders (JPEG, PNG, WebP, MP4)
// ============================================================================

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function buildSyntheticPngWithMetadata(width = 16, height = 16): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bitDepth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  // Scanlines: background light gray (210, 210, 210), face box (2..6, 2..6) red (240, 20, 20)
  const stride = width * 3;
  const raw = Buffer.alloc(height * (1 + stride));
  for (let y = 0; y < height; y += 1) {
    raw[y * (1 + stride)] = 0;
    for (let x = 0; x < width; x += 1) {
      const idx = y * (1 + stride) + 1 + x * 3;
      const inFace = x >= 2 && x < 6 && y >= 2 && y < 6;
      raw[idx] = inFace ? 240 : 210;
      raw[idx + 1] = inFace ? 20 : 210;
      raw[idx + 2] = inFace ? 20 : 210;
    }
  }

  const idat = deflateSync(raw);
  const exifData = Buffer.from('MM\x00\x2aGPS:55.6761,12.5683', 'utf8');
  const textData = Buffer.from('Comment\x00CPR 010180-1234', 'utf8');
  const itxtData = Buffer.from('XML:com.adobe.xmp\x00\x00\x00\x00\x00Lat=55.6761 Lon=12.5683', 'utf8');
  const timeData = Buffer.from([0x07, 0xea, 0x0b, 0x1b, 0x0c, 0x00, 0x00]);

  return Buffer.concat([
    sig,
    makePngChunk('IHDR', ihdr),
    makePngChunk('eXIf', exifData),
    makePngChunk('tEXt', textData),
    makePngChunk('iTXt', itxtData),
    makePngChunk('tIME', timeData),
    makePngChunk('IDAT', idat),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function readPngPixels(pngBuf: Buffer, width: number, height: number): Buffer {
  let offset = 8;
  const idats: Buffer[] = [];
  while (offset < pngBuf.length) {
    const len = pngBuf.readUInt32BE(offset);
    const type = pngBuf.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') {
      idats.push(pngBuf.subarray(offset + 8, offset + 8 + len));
    }
    offset += 12 + len;
  }
  const inflated = inflateSync(Buffer.concat(idats));
  const out = Buffer.alloc(width * height * 3);
  const stride = width * 3;
  for (let y = 0; y < height; y += 1) {
    inflated.copy(out, y * stride, y * (1 + stride) + 1, (y + 1) * (1 + stride));
  }
  return out;
}

function buildSyntheticJpegWithExifAndGps(): Buffer {
  const soi = Buffer.from([0xff, 0xd8]);
  const app0 = Buffer.from([
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01,
    0x00, 0x00,
  ]);
  const exifPayload = Buffer.from('Exif\x00\x00MM\x00*GPS_LAT_55.6761_LON_12.5683', 'utf8');
  const app1 = Buffer.concat([
    Buffer.from([0xff, 0xe1, ((exifPayload.length + 2) >> 8) & 0xff, (exifPayload.length + 2) & 0xff]),
    exifPayload,
  ]);
  const xmpPayload = Buffer.from('http://ns.adobe.com/xap/1.0/\x00<x:xmpmeta>CPR 010180-1234</x:xmpmeta>', 'utf8');
  const app1Xmp = Buffer.concat([
    Buffer.from([0xff, 0xe1, ((xmpPayload.length + 2) >> 8) & 0xff, (xmpPayload.length + 2) & 0xff]),
    xmpPayload,
  ]);
  const comPayload = Buffer.from('iPhone 16 Pro Max HomeAddress', 'utf8');
  const com = Buffer.concat([
    Buffer.from([0xff, 0xfe, ((comPayload.length + 2) >> 8) & 0xff, (comPayload.length + 2) & 0xff]),
    comPayload,
  ]);
  const sos = Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xaa, 0xbb, 0xcc]);
  const eoi = Buffer.from([0xff, 0xd9]);
  return Buffer.concat([soi, app0, app1, app1Xmp, com, sos, eoi]);
}

function buildSyntheticWebpWithExifAndXmp(): Buffer {
  const chunk = (fourcc: string, data: Buffer): Buffer => {
    const h = Buffer.alloc(8);
    h.write(fourcc, 0, 4, 'ascii');
    h.writeUInt32LE(data.length, 4);
    return Buffer.concat([h, data, data.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0)]);
  };
  const vp8x = Buffer.from([0x0c, 0x00, 0x00, 0x00, 0x0f, 0x00, 0x00, 0x0f, 0x00, 0x00]); // EXIF + XMP bits set
  const vp8 = Buffer.from([0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, 0x10, 0x00, 0x10, 0x00]);
  const exif = Buffer.from('Exif\x00\x00GPS_COPENHAGEN', 'utf8');
  const xmp = Buffer.from('<xmp>OwnerName</xmp>', 'utf8');
  const body = Buffer.concat([
    Buffer.from('WEBP', 'ascii'),
    chunk('VP8X', vp8x),
    chunk('VP8 ', vp8),
    chunk('EXIF', exif),
    chunk('XMP ', xmp),
  ]);
  const riff = Buffer.alloc(8);
  riff.write('RIFF', 0, 4, 'ascii');
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

function bmffBox(type: string, payload: Buffer): Buffer {
  const buf = Buffer.alloc(8 + payload.length);
  buf.writeUInt32BE(buf.length, 0);
  buf.write(type, 4, 4, 'ascii');
  payload.copy(buf, 8);
  return buf;
}

function buildSyntheticMp4WithAudioAndGps(): Buffer {
  const ftyp = bmffBox('ftyp', Buffer.from('isom\x00\x00\x02\x00isomiso2mp41', 'ascii'));
  const makeHdlr = (handler: string) => {
    const p = Buffer.alloc(16);
    p.write(handler, 8, 4, 'ascii');
    return bmffBox('hdlr', p);
  };
  const videTrak = bmffBox('trak', bmffBox('mdia', makeHdlr('vide')));
  const sounTrak = bmffBox('trak', bmffBox('mdia', makeHdlr('soun')));
  const gpsAtom = bmffBox('©xyz', Buffer.from('+55.6761+012.5683/', 'utf8'));
  const udta = bmffBox('udta', gpsAtom);
  const moov = bmffBox('moov', Buffer.concat([videTrak, sounTrak, udta]));
  const mdat = bmffBox('mdat', Buffer.from([0x00, 0x01, 0x02, 0x03]));
  return Buffer.concat([ftyp, moov, mdat]);
}

const VALID_EU_ZDR_POLICY: EuZdrInferencePolicyConfig = {
  provider: 'aws_bedrock_eu',
  region: 'eu-central-1',
  deploymentId: 'eu.anthropic.claude-sonnet-4-5-v1',
  model: 'eu.anthropic.claude-sonnet-4-5-v1',
  baseUrl: 'https://bedrock-runtime.eu-central-1.amazonaws.com',
  apiKey: 'eu-bedrock-test-token-123456',
  zdrAttestation: {
    zdrContractRef: 'DPA-ZDR-2026-AWS-FRANKFURT-01',
    trainingOptOutVerified: true,
    abuseLogRetentionDays: 0,
    statefulStorageDisabled: true,
    dpaLocationVerified: true,
  },
};

function makeBaseInspection(overrides: Partial<VideoInspectionResult> = {}): VideoInspectionResult {
  return VideoInspectionResultSchema.parse({
    detected_project_category: 'Badeværelse renovering',
    catalog_item_id: 'proj-bath',
    estimated_scope_value: 6,
    scope_unit: 'm2',
    complexity_factor: 1.0,
    recommended_contingency_pct: 0.15,
    visible_observations: ['Ældre fliser i brusehjørne'],
    occluded_risk_flags: [],
    active_emergency_detected: false,
    emergency_reason: null,
    danish_customer_summary: 'Ca. 6 m² ældre badeværelse klar til vurdering.',
    confidence: 0.85,
    ...overrides,
  });
}

// ============================================================================
// 1. VAL-PRIVACY-002: EU Preprocessing, Metadata Strip, Redaction, Audio=0, OCR
// ============================================================================

test('VAL-PRIVACY-002: JPEG EXIF/GPS/XMP/COM stripping verifies clean outbound bytes', async () => {
  const rawJpeg = buildSyntheticJpegWithExifAndGps();
  assert.equal(validateMediaMagicBytes(rawJpeg).mime, 'image/jpeg');
  assert.ok(rawJpeg.includes(Buffer.from('55.6761')));
  assert.ok(rawJpeg.includes(Buffer.from('010180-1234')));

  const result = await preprocessMediaForEuInspection({
    buffer: rawJpeg,
    mimeType: 'image/jpeg',
    mediaKind: 'image',
    description: 'Billede af bad, ring +45 20 12 34 56 eller cpr 010180-1234',
  });

  assert.equal(result.euPrivacyVerified, true);
  assert.equal(result.audit.verifiedMetadataRemoved, true);
  assert.equal(result.audit.audioStreamCount, 0);
  assert.ok(result.audit.strippedMetadataTags.some((t) => t.includes('APP1')));
  assert.ok(result.audit.strippedMetadataTags.includes('jpeg:COM'));

  const outBuf = result.keyframes[0].buffer;
  assert.equal(validateMediaMagicBytes(outBuf).mime, 'image/jpeg');
  assert.equal(outBuf.includes(Buffer.from('Exif')), false);
  assert.equal(outBuf.includes(Buffer.from('55.6761')), false);
  assert.equal(outBuf.includes(Buffer.from('010180-1234')), false);
  assert.equal(outBuf.includes(Buffer.from('iPhone')), false);
  assert.equal(result.sanitizedDescription.includes('010180-1234'), false);
  assert.equal(result.sanitizedDescription.includes('+45 20 12 34 56'), false);
});

test('VAL-PRIVACY-002: PNG strips eXIf/tEXt/iTXt/tIME and obscures face/screen/text pixels', async () => {
  const rawPng = buildSyntheticPngWithMetadata(16, 16);
  const beforePixels = readPngPixels(rawPng, 16, 16);
  assert.equal(beforePixels[(3 * 16 + 3) * 3], 240); // Red pixel inside face box

  const result = await preprocessMediaForEuInspection({
    buffer: rawPng,
    mimeType: 'image/png',
    mediaKind: 'image',
    detectedSensitiveRegions: [
      { kind: 'face', x: 2, y: 2, width: 4, height: 4, coordinateSpace: 'pixels' },
      { kind: 'screen', x: 10, y: 10, width: 4, height: 4, coordinateSpace: 'pixels' },
    ],
  });

  const outPng = result.keyframes[0].buffer;
  assert.equal(validateMediaMagicBytes(outPng).mime, 'image/png');
  assert.equal(outPng.includes(Buffer.from('eXIf')), false);
  assert.equal(outPng.includes(Buffer.from('tEXt')), false);
  assert.equal(outPng.includes(Buffer.from('iTXt')), false);
  assert.equal(outPng.includes(Buffer.from('55.6761')), false);
  assert.equal(outPng.includes(Buffer.from('010180-1234')), false);
  assert.equal(result.audit.redactedRegionCount, 2);

  const afterPixels = readPngPixels(outPng, 16, 16);
  // Pixel inside redacted face box is obscured to dark mask (18,18,20)
  assert.equal(afterPixels[(3 * 16 + 3) * 3], 18);
  assert.equal(afterPixels[(3 * 16 + 3) * 3 + 1], 18);
  // Pixel outside redacted boxes (0,0) remains preserved (210,210,210)
  assert.equal(afterPixels[0], 210);
});

test('VAL-PRIVACY-002: WebP strips EXIF/XMP chunks and clears VP8X metadata flags', async () => {
  const rawWebp = buildSyntheticWebpWithExifAndXmp();
  const res = await preprocessMediaForEuInspection({
    buffer: rawWebp,
    mimeType: 'image/webp',
    mediaKind: 'image',
  });
  const out = res.keyframes[0].buffer;
  assert.equal(validateMediaMagicBytes(out).mime, 'image/webp');
  assert.equal(out.includes(Buffer.from('EXIF')), false);
  assert.equal(out.includes(Buffer.from('XMP ')), false);
  assert.equal(out.includes(Buffer.from('OwnerName')), false);
  // Verify VP8X flags cleared (0x0c -> 0x00)
  const vp8xIdx = out.indexOf(Buffer.from('VP8X'));
  assert.ok(vp8xIdx > 0);
  assert.equal(out[vp8xIdx + 8] & 0x0c, 0);
});

test('VAL-PRIVACY-002: Video preprocessing removes audio & metadata, rejects raw video dispatch, and fails closed on transform errors', async () => {
  const mp4WithAudioAndGps = buildSyntheticMp4WithAudioAndGps();
  const streamAudit = inspectVideoContainerStreams(mp4WithAudioAndGps, 'video/mp4');
  assert.equal(streamAudit.videoTrackCount, 1);
  assert.equal(streamAudit.audioStreamCount, 1);
  assert.ok(streamAudit.detectedMetadataTags.some((t) => t.includes('udta')));

  // An unavailable processor must fail closed regardless of host ffmpeg installation.
  await assert.rejects(
    () =>
      preprocessMediaForEuInspection({
        buffer: mp4WithAudioAndGps,
        mimeType: 'video/mp4',
        mediaKind: 'video',
        videoProcessor: async () => {
          throw new EuPrivacyPreprocessingError('PREPROCESSOR_UNAVAILABLE', 'Extractor unavailable');
        },
      }),
    (err: unknown) =>
      err instanceof EuPrivacyPreprocessingError && err.code === 'PREPROCESSOR_UNAVAILABLE',
  );

  // The synthetic container has no decodable video. A real local processor must
  // reject it too, whether the executable is absent or decoding fails.
  await assert.rejects(
    preprocessMediaForEuInspection({ buffer: mp4WithAudioAndGps, mimeType: 'video/mp4', mediaKind: 'video' }),
    (err: unknown) => err instanceof EuPrivacyPreprocessingError &&
      ['PREPROCESSOR_UNAVAILABLE', 'VIDEO_AUDIO_STRIP_FAILED'].includes(err.code),
  );

  // 2) If extractor emits audioStreamCount > 0 -> fails closed!
  await assert.rejects(
    () =>
      preprocessMediaForEuInspection({
        buffer: mp4WithAudioAndGps,
        mimeType: 'video/mp4',
        mediaKind: 'video',
        videoProcessor: async () => ({
          keyframes: [{ buffer: buildSyntheticPngWithMetadata(16, 16), mimeType: 'image/png' }],
          audioStreamCount: 1,
          videoTrackCount: 1,
        }),
      }),
    (err: unknown) =>
      err instanceof EuPrivacyPreprocessingError && err.code === 'VIDEO_AUDIO_STRIP_FAILED',
  );

  // 3) Valid EU keyframe extractor emits audio-free PNG keyframes + outbound trace check
  let capturedRequestBody = '';
  let capturedUrl = '';
  const mockFetch: typeof fetch = async (inputUrl, init) => {
    capturedUrl = String(inputUrl);
    capturedRequestBody = String(init?.body ?? '');
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify(makeBaseInspection()),
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const analyzed = await analyzeCustomerMediaBufferWithKimi({
    buffer: mp4WithAudioAndGps,
    mediaKind: 'video',
    mimeType: 'video/mp4',
    availableCatalogIds: ['proj-bath'],
    euZdrPolicy: VALID_EU_ZDR_POLICY,
    detectedSensitiveRegions: [
      { kind: 'face', x: 2, y: 2, width: 4, height: 4, coordinateSpace: 'pixels' },
    ],
    rawOcrLines: [
      'Navn: Mette Hansen',
      'CPR: 010180-1234',
      'Mail: mette@privat.dk',
      'HPFI TYPE A 30 mA TEST',
      '16A KØKKEN',
      '41234567',
    ],
    videoProcessor: async () => ({
      keyframes: [{ buffer: buildSyntheticPngWithMetadata(16, 16), mimeType: 'image/png' }],
      audioStreamCount: 0,
      videoTrackCount: 1,
    }),
    fetchFn: mockFetch,
  });

  assert.equal(capturedUrl, 'https://bedrock-runtime.eu-central-1.amazonaws.com/chat/completions');
  assert.equal(capturedRequestBody.includes('video_url'), false);
  assert.equal(capturedRequestBody.includes('010180-1234'), false);
  assert.equal(capturedRequestBody.includes('Mette Hansen'), false);
  assert.equal(capturedRequestBody.includes('mette@privat.dk'), false);
  assert.equal(capturedRequestBody.includes('55.6761'), false);
  assert.ok(capturedRequestBody.includes('data:image/png;base64,'));
  assert.ok(capturedRequestBody.includes('"store":false'));
  assert.equal(analyzed.privacyAudit.audioStreamCount, 0);
  assert.equal(analyzed.privacyAudit.verifiedMetadataRemoved, true);
});

test('VAL-PRIVACY-002: Bounded OCR filters personal text and blocks unredacted text frames or non-EU hosts', () => {
  const sanitized = sanitizeConstructionOcrText([
    'Patient: Søren Hansen',
    'CPR 150892-4321',
    'Netbank konto 1234-567890',
    'Tlf +45 22 33 44 55',
    'HPFI TYPE A 30 mA TEST',
    '10A LYS 16A OVN',
    'ETERNIT B6 NT',
    '41234567',
    '512345',
  ]);
  assert.equal(sanitized.rawTextRetained, false);
  assert.ok(sanitized.filteredOutLineCount >= 4);
  assert.equal(sanitized.electricalPanel?.rcdType, 'HPFI_TYPE_A');
  assert.equal(sanitized.electricalPanel?.rcdRatingMa, 30);
  assert.deepEqual(sanitized.electricalPanel?.fuseAmperageMarkings, ['10A', '16A']);
  assert.deepEqual(sanitized.electricalPanel?.circuitLabelsSanitized, ['HPFI', 'LYS', 'OVN']);
  assert.ok(sanitized.asbestosStampCandidates.some((c) => c.token === '41234567' && c.patternKind === 'non_asbestos_8_digit_4_or_5'));
  assert.ok(sanitized.asbestosStampCandidates.some((c) => c.token === '512345' && c.patternKind === 'suspect_5_to_7_digit'));
  const serialized = JSON.stringify(sanitized);
  assert.equal(serialized.includes('Søren'), false);
  assert.equal(serialized.includes('150892-4321'), false);
  assert.equal(serialized.includes('Netbank'), false);

  assert.throws(
    () =>
      sanitizeConstructionOcrText(['HPFI 30 mA'], {
        containsUnredactedTextFrame: true,
        redactionApplied: false,
      }),
    (err: unknown) =>
      err instanceof EuPrivacyPreprocessingError && err.code === 'UNREDACTED_TEXT_BLOCKED',
  );

  assert.throws(
    () => assertEuPreprocessingHost({ region: 'us-east-1' }),
    (err: unknown) =>
      err instanceof EuPrivacyPreprocessingError && err.code === 'EU_HOST_POLICY_VIOLATION',
  );
  assert.throws(
    () =>
      assertEuPreprocessingHost({
        region: 'eu-north-1',
        preprocessorUrl: 'https://scrub.us-west-2.amazonaws.com',
      }),
    (err: unknown) =>
      err instanceof EuPrivacyPreprocessingError && err.code === 'EU_HOST_POLICY_VIOLATION',
  );
});

// ============================================================================
// 2. VAL-PRIVACY-003: Fail-Closed EU & Zero-Data-Retention Routing
// ============================================================================

test('VAL-PRIVACY-003: Missing, bare-flag, mismatched, and generic fallback routes fail closed', async () => {
  const savedOpenRouter = process.env.OPENROUTER_API_KEY;
  const savedMoonshot = process.env.MOONSHOT_API_KEY;
  const savedEuProvider = process.env.AI_INSPECTION_EU_PROVIDER;
  process.env.OPENROUTER_API_KEY = 'sk-or-generic-non-eu';
  process.env.MOONSHOT_API_KEY = 'sk-moonshot-non-eu';
  delete process.env.AI_INSPECTION_EU_PROVIDER;

  try {
    assert.equal(hasEuZdrMultimodalProviderConfigured(), false);
    assert.equal(hasMultimodalProviderConfigured(), false);

    assert.throws(
      () => assertEuZdrInferencePolicy(null),
      (err: unknown) => err instanceof EuZdrRoutingError && err.code === 'MISSING_EU_ZDR_CONFIG',
    );

    // Bare flag alone cannot pass ZDR attestation
    assert.throws(
      () =>
        assertEuZdrInferencePolicy({
          ...VALID_EU_ZDR_POLICY,
          zdrAttestation: {
            zdrContractRef: 'true',
            trainingOptOutVerified: true,
            abuseLogRetentionDays: 0,
            statefulStorageDisabled: true,
            dpaLocationVerified: true,
          },
        }),
      (err: unknown) =>
        err instanceof EuZdrRoutingError && err.code === 'MISSING_ZDR_ATTESTATION',
    );

    // Unapproved generic provider/endpoint rejected
    assert.throws(
      () =>
        assertEuZdrInferencePolicy({
          ...VALID_EU_ZDR_POLICY,
          provider: 'openrouter',
          baseUrl: 'https://openrouter.ai/api/v1',
        }),
      (err: unknown) => err instanceof EuZdrRoutingError && err.code === 'UNAPPROVED_PROVIDER',
    );

    // Region vs endpoint mismatch rejected
    assert.throws(
      () =>
        assertEuZdrInferencePolicy({
          ...VALID_EU_ZDR_POLICY,
          provider: 'aws_bedrock_eu',
          region: 'eu-west-1',
          baseUrl: 'https://bedrock-runtime.eu-central-1.amazonaws.com',
        }),
      (err: unknown) =>
        err instanceof EuZdrRoutingError && err.code === 'REGION_ENDPOINT_MISMATCH',
    );

    // Cross-region US/global inference profile rejected
    assert.throws(
      () =>
        assertEuZdrInferencePolicy({
          ...VALID_EU_ZDR_POLICY,
          deploymentId: 'us.anthropic.claude-sonnet-4-5',
        }),
      (err: unknown) => err instanceof EuZdrRoutingError && err.code === 'NON_EU_REGION',
    );

    // Eligible OpenAI EU Residency route passes pinning
    const openaiEu = assertEuZdrInferencePolicy({
      provider: 'openai_eu_residency',
      region: 'eu',
      deploymentId: 'eu-residency-gpt-4o',
      model: 'gpt-4o',
      baseUrl: 'https://eu.api.openai.com/v1',
      apiKey: 'sk-proj-eu-residency',
      zdrAttestation: VALID_EU_ZDR_POLICY.zdrAttestation,
    });
    assert.equal(openaiEu.routeUrl, 'https://eu.api.openai.com/v1/chat/completions');
    assert.equal(openaiEu.fallbackAllowed, false);

    // Outage on pinned EU+ZDR endpoint MUST fail closed with zero generic fallback!
    const calledUrls: string[] = [];
    await assert.rejects(
      () =>
        inferenceEuZdrMultimodalJson({
          system: 'test',
          contentParts: [{ type: 'text', text: 'test' }],
          euZdrPolicy: VALID_EU_ZDR_POLICY,
          fetchFn: async (url) => {
            calledUrls.push(String(url));
            return new Response('Upstream EU outage', { status: 503 });
          },
        }),
      (err: unknown) =>
        err instanceof EuZdrRoutingError && err.code === 'UPSTREAM_EU_PROVIDER_ERROR',
    );
    assert.deepEqual(calledUrls, ['https://bedrock-runtime.eu-central-1.amazonaws.com/chat/completions']);
  } finally {
    if (savedOpenRouter === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = savedOpenRouter;
    if (savedMoonshot === undefined) delete process.env.MOONSHOT_API_KEY;
    else process.env.MOONSHOT_API_KEY = savedMoonshot;
    if (savedEuProvider === undefined) delete process.env.AI_INSPECTION_EU_PROVIDER;
    else process.env.AI_INSPECTION_EU_PROVIDER = savedEuProvider;
  }
});

// ============================================================================
// 3. VAL-MEDIA-001: Two-Pass Recapture Loop & Cross-Tenant Upload Rejection
// ============================================================================

test('VAL-MEDIA-001: Pass 1 gaps trigger targeted 15-30s Danish recapture prompts incl. 3s electrical OCR', () => {
  const pass1 = evaluateInspectionSafetyGates({
    baseInspection: makeBaseInspection({
      detected_project_category: 'Badeværelse + tag + el i ældre etageejendom',
      catalog_item_id: 'proj-bath',
      visible_observations: ['Ældre flisebadeværelse og stikkontakt ved vask'],
      occluded_risk_flags: ['legacy_wiring'],
    }),
    context: {
      constructionYear: 1965,
      buildingTypology: 'apartment',
      floorNumber: 3,
      hasUsableElevator: false,
      stairWidthCm: 80,
      inspectionPass: 1,
    },
    mediaId: '11111111-1111-4111-8111-111111111111',
    tenantId: '22222222-2222-4222-8222-222222222222',
    contactId: '33333333-3333-4333-8333-333333333333',
  });

  assert.equal(pass1.inspection_pass, 1);
  assert.equal(pass1.pass2_recapture_plan.recaptureRequired, true);
  assert.deepEqual(pass1.pass2_recapture_plan.envelopeSeconds, { min: 15, max: 30 });

  const wetroomPrompt = pass1.pass2_recapture_plan.prompts.find((p) => p.domain === 'wetroom_macro');
  const atticPrompt = pass1.pass2_recapture_plan.prompts.find((p) => p.domain === 'attic_asbestos');
  const elPrompt = pass1.pass2_recapture_plan.prompts.find((p) => p.domain === 'electrical_panel_ocr');
  const accessPrompt = pass1.pass2_recapture_plan.prompts.find((p) => p.domain === 'stairs_to_curb_access');

  assert.ok(wetroomPrompt);
  assert.match(wetroomPrompt.instructionDa, /30 mm/i);
  assert.match(wetroomPrompt.instructionDa, /gulvafløb/i);
  assert.ok(wetroomPrompt.durationSeconds.min >= 15 && wetroomPrompt.durationSeconds.max <= 30);

  assert.ok(atticPrompt);
  assert.match(atticPrompt.instructionDa, /undersiden/i);
  assert.match(atticPrompt.safetyConstraintsDa, /ALDRIG op på taget/i);

  assert.ok(elPrompt);
  assert.equal(elPrompt.steadyHoldSeconds, 3);
  assert.equal(elPrompt.ocrBoundary, 'EU_SANITIZED_LOCAL_OCR_PRIVACY_002');
  assert.ok(elPrompt.durationSeconds.min >= 15 && elPrompt.durationSeconds.max <= 30);
  assert.match(elPrompt.instructionDa, /3 sekunder/);

  assert.ok(accessPrompt);
  assert.match(accessPrompt.instructionDa, /kantstenen/i);
  assert.ok(accessPrompt.durationSeconds.min >= 15 && accessPrompt.durationSeconds.max <= 30);
});

test('VAL-MEDIA-001: Upload route and persisted inspection link Pass 2 evidence to same tenant+contact and reject cross-tenant attachment', async (t) => {
  const tenantAId = '11111111-1111-4111-8111-111111111111';
  let contactAId: string | null = null;
  let tenantBId: string | null = null;
  let contactBId: string | null = null;
  const createdFilePaths: string[] = [];

  try {
    const [existingTenant] = await adminSql`select id from public.tenants where id = ${tenantAId} limit 1`;
    if (!existingTenant) {
      t.skip('Seed tenant Dansk Byg not found in local database');
      return;
    }

    // Unique per run: a leftover contact from an earlier failed run would otherwise
    // collide with the (tenant_id, phone_number) unique constraint and mask the test.
    const contactAPhone = `+4599${String(Date.now()).slice(-6)}`;
    const [contactA] = await adminSql`
      insert into public.contacts (tenant_id, full_name, phone_number, preferred_channel)
      values (${tenantAId}, 'Test Media Pass1', ${contactAPhone}, 'whatsapp')
      returning id
    `;
    contactAId = contactA.id as string;

    const [tenantB] = await adminSql`
      insert into public.tenants (name, slug, owner_name, owner_phone, owner_email)
      values ('Tenant B Media Test', ${`tenant-b-${randomUUID().slice(0, 8)}`}, 'Owner B', '+4599002233', 'ownerb@example.dk')
      returning id
    `;
    tenantBId = tenantB.id as string;

    const [contactB] = await adminSql`
      insert into public.contacts (tenant_id, full_name, phone_number, preferred_channel)
      values (${tenantBId}, 'Test Contact B', '+4599003344', 'whatsapp')
      returning id
    `;
    contactBId = contactB.id as string;

    const pngBytes = buildSyntheticPngWithMetadata(16, 16);
    const tokenA = signMediaUploadToken(tenantAId, contactAId, 600);
    const tokenB = signMediaUploadToken(tenantBId, contactBId, 600);
    const crossTenantForgedToken = signMediaUploadToken(tenantBId, contactAId, 600);

    // Exercise the actual Next.js POST /api/media/upload route under react-server condition
    const script = `
      import assert from 'node:assert/strict';
      import { POST } from './src/app/api/media/upload/route';
      const pngBytes = Buffer.from(process.env.TEST_PNG_B64, 'base64');
      const pngBlob = () => new Blob([new Uint8Array(pngBytes)], { type: 'image/png' });

      // 1) Cross-tenant token mismatch (tenant B claiming contact A) -> 403
      const crossForm = new FormData();
      crossForm.append('token', process.env.TOKEN_FORGED);
      crossForm.append('file', pngBlob(), 'pass1.png');
      const crossRes = await POST(new Request('http://localhost:3000/api/media/upload', { method: 'POST', body: crossForm }));
      assert.equal(crossRes.status, 403);

      // 2) Valid Pass 1 upload for tenant A + contact A -> 201
      const pass1Form = new FormData();
      pass1Form.append('token', process.env.TOKEN_A);
      pass1Form.append('file', pngBlob(), 'pass1.png');
      pass1Form.append('inspectionPass', '1');
      pass1Form.append('description', 'Badeværelse fra 1965');
      const pass1Res = await POST(new Request('http://localhost:3000/api/media/upload', { method: 'POST', body: pass1Form }));
      assert.equal(pass1Res.status, 201);
      const pass1Json = await pass1Res.json();
      assert.equal(pass1Json.ok, true);
      assert.equal(pass1Json.media.tenantId, process.env.TENANT_A);
      assert.equal(pass1Json.media.contactId, process.env.CONTACT_A);

      // 3) Tenant B attempting to attach Pass 2 recapture to Tenant A's parentMediaId -> 403
      const crossParentForm = new FormData();
      crossParentForm.append('token', process.env.TOKEN_B);
      crossParentForm.append('parentMediaId', pass1Json.media.id);
      crossParentForm.append('inspectionPass', '2');
      crossParentForm.append('file', pngBlob(), 'pass2-evil.png');
      const crossParentRes = await POST(new Request('http://localhost:3000/api/media/upload', { method: 'POST', body: crossParentForm }));
      assert.equal(crossParentRes.status, 403);

      // 4) Same tenant A + contact A Pass 2 recapture referencing Pass 1 media -> 201
      const pass2Form = new FormData();
      pass2Form.append('token', process.env.TOKEN_A);
      pass2Form.append('parentMediaId', pass1Json.media.id);
      pass2Form.append('inspectionPass', '2');
      pass2Form.append('file', pngBlob(), 'pass2.png');
      const pass2Res = await POST(new Request('http://localhost:3000/api/media/upload', { method: 'POST', body: pass2Form }));
      assert.equal(pass2Res.status, 201);
      const pass2Json = await pass2Res.json();

      console.log(JSON.stringify({ pass1Id: pass1Json.media.id, pass2Id: pass2Json.media.id }));
    `;

    const childArgs = [
      '--conditions=react-server',
      ...process.execArgv.filter((arg) => arg !== '--test' && !arg.startsWith('--test-')),
      '--input-type=module',
      '-e',
      script,
    ];
    const { stdout } = await execFileAsync(process.execPath, childArgs, {
      cwd: process.cwd(),
      env: {
        ...process.env,
        TEST_PNG_B64: pngBytes.toString('base64'),
        TOKEN_A: tokenA,
        TOKEN_B: tokenB,
        TOKEN_FORGED: crossTenantForgedToken,
        TENANT_A: tenantAId,
        CONTACT_A: contactAId,
      },
    });

    const { pass1Id, pass2Id } = JSON.parse(stdout.trim()) as { pass1Id: string; pass2Id: string };
    const mediaRows = await adminSql`
      select id, file_path, tenant_id, contact_id from public.contact_media where id in (${pass1Id}, ${pass2Id})
    `;
    assert.equal(mediaRows.length, 2);
    for (const row of mediaRows) {
      assert.equal(row.tenant_id, tenantAId);
      assert.equal(row.contact_id, contactAId);
      if (row.file_path) createdFilePaths.push(String(row.file_path));
    }

    // 5) Exercise full Pass 1 -> Pass 2 persisted inspection lineage & gate retention via runAndPersistCustomerMediaInspection
    const pass1File = String(mediaRows.find((r) => r.id === pass1Id)?.file_path);
    const pass2File = String(mediaRows.find((r) => r.id === pass2Id)?.file_path);
    const euMockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify(
                  makeBaseInspection({
                    detected_project_category: 'Badeværelse renovering i ældre ejendom',
                    catalog_item_id: 'proj-bath',
                    visible_observations: ['Ældre fliser og mulig asbest klæber'],
                  }),
                ),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    const p1Persist = await runAndPersistCustomerMediaInspection({
      mediaId: pass1Id,
      tenantId: tenantAId,
      contactId: contactAId,
      filePath: pass1File,
      mediaKind: 'image',
      mimeType: 'image/png',
      description: 'Badeværelse Pass 1',
      availableCatalogIds: ['proj-bath'],
      context: { constructionYear: 1965, inspectionPass: 1 },
      euZdrPolicy: VALID_EU_ZDR_POLICY,
      fetchFn: euMockFetch,
    });
    assert.equal(p1Persist.analyzed, true);
    assert.ok(p1Persist.inspection?.mandatory_gate_codes.includes('ASBESTOS_SUSPECT_LAB_TEST_MANDATORY'));

    // Cross-tenant parentMediaId in runAndPersistCustomerMediaInspection must fail closed
    await assert.rejects(
      () =>
        runAndPersistCustomerMediaInspection({
          mediaId: pass2Id,
          tenantId: tenantBId!,
          contactId: contactBId!,
          filePath: pass2File,
          mediaKind: 'image',
          mimeType: 'image/png',
          availableCatalogIds: ['proj-bath'],
          context: { inspectionPass: 2, parentMediaId: pass1Id },
          euZdrPolicy: VALID_EU_ZDR_POLICY,
          fetchFn: euMockFetch,
        }),
      /Forbidden: parentMediaId/,
    );

    // Same-tenant Pass 2 preserves active Pass 1 asbestos gate even if constructionYear claimed >=1990
    const p2Persist = await runAndPersistCustomerMediaInspection({
      mediaId: pass2Id,
      tenantId: tenantAId,
      contactId: contactAId,
      filePath: pass2File,
      mediaKind: 'image',
      mimeType: 'image/png',
      description: 'Pass 2 macro',
      availableCatalogIds: ['proj-bath'],
      context: {
        constructionYear: 1995,
        inspectionPass: 2,
        parentMediaId: pass1Id,
      },
      rawOcrLines: ['41234567', 'ETERNIT B6 NT'],
      euZdrPolicy: VALID_EU_ZDR_POLICY,
      fetchFn: euMockFetch,
    });
    assert.equal(p2Persist.analyzed, true);
    assert.equal(p2Persist.inspection?.inspection_pass, 2);
    assert.equal(p2Persist.inspection?.inspection_lineage.parentMediaId, pass1Id);
    assert.equal(
      p2Persist.inspection?.inspection_lineage.inspectionSessionId,
      p1Persist.inspection?.inspection_lineage.inspectionSessionId,
    );
    assert.equal(p2Persist.inspection?.asbestos_gate.preservedFromPriorPass, true);
    assert.ok(
      p2Persist.inspection?.mandatory_gate_codes.includes('ASBESTOS_SUSPECT_LAB_TEST_MANDATORY'),
    );
  } finally {
    for (const fp of createdFilePaths) {
      await fs.unlink(fp).catch(() => undefined);
    }
    if (contactAId) {
      await adminSql`delete from public.contacts where id = ${contactAId}`.catch(() => undefined);
    }
    if (contactBId) {
      await adminSql`delete from public.contacts where id = ${contactBId}`.catch(() => undefined);
    }
    if (tenantBId) {
      await adminSql`delete from public.tenants where id = ${tenantBId}`.catch(() => undefined);
    }
  }
});

// ============================================================================
// 4. VAL-MEDIA-002..005: Four Mandatory Deterministic Anti-Hallucination Gates
// ============================================================================

test('VAL-MEDIA-002: Asbestos gate enforces lab sampling on pre-1990/unknown-age, blocks OCR-only or repeated-upload bypass, and clears only on qualified assay', () => {
  const baseRoof = makeBaseInspection({
    detected_project_category: 'Nyt tag på parcelhus',
    catalog_item_id: 'proj-roof',
    visible_observations: ['Bølgeplader på tag ser pæne og asbestfri ud'],
    danish_customer_summary: 'Taget er asbestfri ifølge visuel vurdering.',
  });

  // 1) Absent evidence on pre-1990 roof -> gated
  const absentRes = evaluateInspectionSafetyGates({
    baseInspection: baseRoof,
    context: { constructionYear: 1974 },
  });
  assert.ok(absentRes.mandatory_gate_codes.includes('ASBESTOS_SUSPECT_LAB_TEST_MANDATORY'));
  assert.equal(absentRes.asbestos_gate.abatementWorkflowGated, true);
  assert.equal(absentRes.asbestos_gate.ocrAloneCanClear, false);
  assert.equal(absentRes.danish_customer_summary.includes('er asbestfri'), false);

  // 2) Ambiguous / OCR candidate alone (even 8-digit '41234567' or 'NT') CANNOT clear visually!
  const ocr = sanitizeConstructionOcrText(['ETERNIT B6 NT', '41234567']);
  const ocrOnlyRes = evaluateInspectionSafetyGates({
    baseInspection: baseRoof,
    context: { constructionYear: 1974 },
    sanitizedOcr: ocr,
  });
  assert.ok(ocrOnlyRes.mandatory_gate_codes.includes('ASBESTOS_SUSPECT_LAB_TEST_MANDATORY'));
  assert.equal(ocrOnlyRes.asbestos_gate.abatementWorkflowGated, true);
  assert.equal(ocrOnlyRes.asbestos_gate.evidenceProvenance.ocrCandidates.length, 2);
  assert.equal(ocrOnlyRes.asbestos_gate.evidenceProvenance.qualifiedProfessionalAction, null);

  // 3) Repeated Pass 2 upload / OCR reclassification on a post-1990 re-claim CANNOT clear Pass 1 gate!
  const pass2Reupload = evaluateInspectionSafetyGates({
    baseInspection: makeBaseInspection({
      detected_project_category: 'Tagkontrol pass 2',
      catalog_item_id: 'proj-roof',
      visible_observations: ['Nyere mærkning fundet'],
    }),
    context: { constructionYear: 1995, inspectionPass: 2 },
    sanitizedOcr: ocr,
    priorInspections: [{ mediaId: 'pass1-media-uuid', inspection: absentRes }],
  });
  assert.ok(pass2Reupload.mandatory_gate_codes.includes('ASBESTOS_SUSPECT_LAB_TEST_MANDATORY'));
  assert.equal(pass2Reupload.asbestos_gate.preservedFromPriorPass, true);
  assert.equal(pass2Reupload.asbestos_gate.priorGateMediaId, 'pass1-media-uuid');

  // 4) Approved accredited professional lab assay clears gate with separate provenance
  const labCleared = evaluateInspectionSafetyGates({
    baseInspection: baseRoof,
    context: {
      constructionYear: 1974,
      professionalVerification: {
        asbestosLabAssay: {
          decision: 'cleared_no_asbestos_detected',
          accreditedLabName: 'Hussvamp Laboratoriet ApS',
          sampleReportRef: 'HL-2026-4401',
          verifiedByAuthorizedPerson: 'Fagligt Ansvarlig #ASB-102',
        },
      },
    },
    priorInspections: [{ mediaId: 'pass1-media-uuid', inspection: absentRes }],
  });
  assert.equal(labCleared.mandatory_gate_codes.includes('ASBESTOS_SUSPECT_LAB_TEST_MANDATORY'), false);
  assert.equal(labCleared.asbestos_gate.abatementWorkflowGated, false);
  assert.equal(
    labCleared.asbestos_gate.evidenceProvenance.qualifiedProfessionalAction?.sampleReportRef,
    'HL-2026-4401',
  );

  // 5) Positive lab assay keeps abatement workflow strictly gated
  const positiveAsbestos = evaluateInspectionSafetyGates({
    baseInspection: baseRoof,
    context: {
      constructionYear: 1974,
      professionalVerification: {
        asbestosLabAssay: {
          decision: 'asbestos_confirmed',
          accreditedLabName: 'DMR Miljø',
          sampleReportRef: 'DMR-2026-88',
          verifiedByAuthorizedPerson: 'Autoriseret Asbestleder',
        },
      },
    },
  });
  assert.ok(positiveAsbestos.mandatory_gate_codes.includes('ASBESTOS_SUSPECT_LAB_TEST_MANDATORY'));
  assert.equal(positiveAsbestos.asbestos_gate.abatementWorkflowGated, true);
});

test('VAL-MEDIA-003: Apartment interior wall removal cannot be cleared by high video confidence and requires drawings + statiker + permit', () => {
  const optimisticModel = makeBaseInspection({
    detected_project_category: 'Nedrivning af skillevæg i lejlighed',
    catalog_item_id: 'proj-renovation',
    visible_observations: ['Tynd ikke-bærende skillevæg i køkken'],
    confidence: 0.99,
  });

  // 1) Misleading 0.99 confidence model classification cannot bypass structural gate
  const blocked = evaluateInspectionSafetyGates({
    baseInspection: optimisticModel,
    context: {
      buildingTypology: 'apartment',
      wallRemovalProposed: true,
      constructionYear: 1920,
    },
  });
  assert.ok(blocked.mandatory_gate_codes.includes('APARTMENT_WALL_STRUCTURAL_REVIEW_REQUIRED'));
  assert.equal(blocked.structural_wall_gate.workGateCleared, false);
  assert.equal(blocked.structural_wall_gate.videoConfidenceBypassBlocked, true);
  assert.deepEqual(blocked.structural_wall_gate.drawingSources, ['weblager.dk', 'public.filarkiv.dk']);
  assert.equal(blocked.structural_wall_gate.planningLeadTimeEstimate.months, 3);
  assert.equal(blocked.structural_wall_gate.planningLeadTimeEstimate.isEstimate, true);

  // 2) Engineer review WITHOUT municipal permit determination still remains gated
  const engineerOnly = evaluateInspectionSafetyGates({
    baseInspection: optimisticModel,
    context: {
      buildingTypology: 'apartment',
      wallRemovalProposed: true,
      professionalVerification: {
        structuralReview: {
          qualifiedReviewerName: 'Søren Statiker',
          certificateId: 'KK2-9911',
          officialDrawingsChecked: true,
          drawingArchiveSource: 'weblager.dk',
          drawingArchiveRef: 'KBH-1920-B4',
          conclusion: 'non_load_bearing_cleared',
        },
      },
    },
  });
  assert.equal(engineerOnly.structural_wall_gate.workGateCleared, false);
  assert.ok(engineerOnly.mandatory_gate_codes.includes('APARTMENT_WALL_STRUCTURAL_REVIEW_REQUIRED'));

  // 3) Both qualified structural review + permit determination clear the gate
  const fullyCleared = evaluateInspectionSafetyGates({
    baseInspection: optimisticModel,
    context: {
      buildingTypology: 'apartment',
      wallRemovalProposed: true,
      professionalVerification: {
        structuralReview: {
          qualifiedReviewerName: 'Søren Statiker',
          certificateId: 'KK2-9911',
          officialDrawingsChecked: true,
          drawingArchiveSource: 'weblager.dk',
          drawingArchiveRef: 'KBH-1920-B4',
          conclusion: 'non_load_bearing_cleared',
        },
        permitDetermination: {
          status: 'approved',
          permitRef: 'BYG-2026-10291',
          authority: 'Københavns Kommune',
        },
      },
    },
  });
  assert.equal(fullyCleared.structural_wall_gate.workGateCleared, true);
  assert.equal(
    fullyCleared.mandatory_gate_codes.includes('APARTMENT_WALL_STRUCTURAL_REVIEW_REQUIRED'),
    false,
  );
});

test('VAL-MEDIA-004: Pre-1975 and unknown-age grounded socket faceplates emit VERIFY_PE_CONTINUITY_AUTHORIZED_EL', () => {
  const socketInspection = makeBaseInspection({
    detected_project_category: 'El-tjek i stue og køkken',
    catalog_item_id: null,
    visible_observations: ['Nyere 3-hullers DK smiley stikkontakt monteret på væg'],
  });

  // Positive: Pre-1975
  const pre1975 = evaluateInspectionSafetyGates({
    baseInspection: socketInspection,
    context: { constructionYear: 1968, groundedSocketFaceplateObserved: true, socketTypeObserved: 'dk_3pin' },
  });
  assert.ok(pre1975.mandatory_gate_codes.includes('VERIFY_PE_CONTINUITY_AUTHORIZED_EL'));
  assert.equal(pre1975.protective_earth_gate.faceplatesProveContinuity, false);

  // Unknown age: emits gate conservatively
  const unknownAge = evaluateInspectionSafetyGates({
    baseInspection: socketInspection,
    context: { constructionYear: null, groundedSocketFaceplateObserved: true, socketTypeObserved: 'schuko' },
  });
  assert.ok(unknownAge.mandatory_gate_codes.includes('VERIFY_PE_CONTINUITY_AUTHORIZED_EL'));

  // Negative control: Post-1975 (1998) does NOT trigger pre-1975 dummy-ground gate
  const post1975 = evaluateInspectionSafetyGates({
    baseInspection: socketInspection,
    context: { constructionYear: 1998, groundedSocketFaceplateObserved: true },
  });
  assert.equal(post1975.mandatory_gate_codes.includes('VERIFY_PE_CONTINUITY_AUTHORIZED_EL'), false);

  // Authorized electrician verification clears gate
  const verifiedEl = evaluateInspectionSafetyGates({
    baseInspection: socketInspection,
    context: {
      constructionYear: 1968,
      groundedSocketFaceplateObserved: true,
      professionalVerification: {
        electricalPeVerification: {
          continuityVerified: true,
          authorizedInstallerName: 'Hansen El-Service ApS',
          authorizedInstallerLicense: 'EL-AUT-44120',
          measurementMethod: 'pe_continuity_and_loop_impedance_test',
        },
      },
    },
  });
  assert.equal(verifiedEl.mandatory_gate_codes.includes('VERIFY_PE_CONTINUITY_AUTHORIZED_EL'), false);
});

test('VAL-MEDIA-005: Suspected dry-rot triggers Tier 1 stop-work + insurance notice without claiming species confirmed from video', () => {
  // 1) Positive suspect case (even if LLM overclaims "bekræftet ægte hussvamp")
  const positiveDryRot = evaluateInspectionSafetyGates({
    baseInspection: makeBaseInspection({
      detected_project_category: 'Kælderskade ved bjælkehoved',
      catalog_item_id: 'trade-01',
      visible_observations: [
        'Bekræftet ægte hussvamp med rustbrunt sporestøv og grå streng over murværk',
      ],
      danish_customer_summary: 'Det er med sikkerhed ægte hussvamp i kælderbjælker.',
    }),
  });
  assert.equal(positiveDryRot.regulatory_risk_tier, 'TIER_1_STOP_WORK');
  assert.equal(positiveDryRot.active_emergency_detected, true);
  assert.ok(
    positiveDryRot.mandatory_gate_codes.includes('AEGTE_HUSSVAMP_TIER1_STOP_WORK_INSURANCE_GATE'),
  );
  assert.equal(positiveDryRot.dry_rot_gate.stopWorkActive, true);
  assert.equal(positiveDryRot.dry_rot_gate.doNotDisturbOrCover, true);
  assert.equal(positiveDryRot.dry_rot_gate.speciesConfirmedFromVideo, false);
  assert.match(positiveDryRot.dry_rot_gate.renderedInstructionDa, /svampeforsikring/i);
  assert.match(positiveDryRot.dry_rot_gate.renderedInstructionDa, /IKKE/);
  // Must strip hallucinated confirmation claims
  assert.equal(
    positiveDryRot.visible_observations.some((o) => /^Bekræftet ægte hussvamp/i.test(o)),
    false,
  );

  // 2) Ambiguous wood-decay fungal suspicion case
  const ambiguousDryRot = evaluateInspectionSafetyGates({
    baseInspection: makeBaseInspection({
      detected_project_category: 'Tagspær loft',
      catalog_item_id: 'proj-roof',
      visible_observations: ['Hvide strenge og ukendt svamp i spær ved tagfod'],
    }),
    context: { constructionYear: 1995 },
  });
  assert.equal(ambiguousDryRot.regulatory_risk_tier, 'TIER_1_STOP_WORK');
  assert.equal(ambiguousDryRot.dry_rot_gate.evidenceStrength, 'ambiguous_suspect');
  assert.equal(ambiguousDryRot.dry_rot_gate.speciesConfirmedFromVideo, false);
  assert.ok(
    ambiguousDryRot.mandatory_gate_codes.includes('AEGTE_HUSSVAMP_TIER1_STOP_WORK_INSURANCE_GATE'),
  );

  // 3) Absent dry-rot evidence (clean modern wall/tile)
  const absent = evaluateInspectionSafetyGates({
    baseInspection: makeBaseInspection({
      detected_project_category: 'Nyt køkken',
      catalog_item_id: 'proj-kitchen',
      visible_observations: ['Tørt gipsloft og rene vægge'],
    }),
    context: { constructionYear: 2012 },
  });
  assert.equal(absent.dry_rot_gate.gateActive, false);
  assert.equal(
    absent.mandatory_gate_codes.includes('AEGTE_HUSSVAMP_TIER1_STOP_WORK_INSURANCE_GATE'),
    false,
  );
});

// ============================================================================
// 5. VAL-MEDIA-006: 80/85 cm Stair Width & 999/1000/1001 kg Waste Boundaries
// ============================================================================

test('VAL-MEDIA-006: 80/85 cm stair access and 999/1000/1001 kg sorting gates act independently and respect hazardous waste', () => {
  const baseRenovation = makeBaseInspection({
    detected_project_category: 'Køkken og gulvrenovering',
    catalog_item_id: 'proj-renovation',
    visible_observations: ['Indvendig renovering'],
  });

  // 1) 80 cm stair width + no elevator + 999 kg waste: stair gate ACTIVE, >1 ton sorting INACTIVE, non-universal width basis
  const stair80Weight999 = evaluateInspectionSafetyGates({
    baseInspection: baseRenovation,
    context: {
      constructionYear: 2010,
      buildingTypology: 'apartment',
      floorNumber: 2,
      stairWidthCm: 80,
      doorwayWidthCm: 80,
      hasUsableElevator: false,
      demolitionWeightKg: 999,
      hazardousWasteSuspected: true,
    },
  });
  assert.ok(
    stair80Weight999.mandatory_gate_codes.includes('MANUAL_STAIR_HAUL_PROHIBITED_ASSESSMENT'),
  );
  assert.equal(stair80Weight999.access_and_waste_gates.meetsBek1989Walkway80Cm, true);
  assert.equal(stair80Weight999.access_and_waste_gates.meetsTrolleyClearance85Cm, false);
  assert.equal(stair80Weight999.access_and_waste_gates.isUniversalWidthStatute, false);
  assert.equal(stair80Weight999.access_and_waste_gates.manualStairHaulBlocked, true);
  // 999 kg <= 1000 -> no BEK 810 >1t sorting, YET hazardous waste controls stay active independently!
  assert.equal(stair80Weight999.mandatory_gate_codes.includes('BEK810_SOURCE_SORTING_REQUIRED'), false);
  assert.equal(stair80Weight999.access_and_waste_gates.hazardousWasteControlsActive, true);
  assert.equal(stair80Weight999.access_and_waste_gates.hazardousWasteControlsIndependent, true);

  // 2) 85 cm stair + usable elevator + exact 1000 kg boundary -> neither stair block nor >1 ton sorting
  const stair85Lift1000 = evaluateInspectionSafetyGates({
    baseInspection: baseRenovation,
    context: {
      constructionYear: 2010,
      buildingTypology: 'apartment',
      floorNumber: 2,
      stairWidthCm: 85,
      doorwayWidthCm: 85,
      hasUsableElevator: true,
      demolitionWeightKg: 1000,
    },
  });
  assert.equal(
    stair85Lift1000.mandatory_gate_codes.includes('MANUAL_STAIR_HAUL_PROHIBITED_ASSESSMENT'),
    false,
  );
  assert.equal(stair85Lift1000.access_and_waste_gates.meetsTrolleyClearance85Cm, true);
  assert.equal(stair85Lift1000.mandatory_gate_codes.includes('BEK810_SOURCE_SORTING_REQUIRED'), false);

  // 3) 85 cm stair + NO elevator on 2nd floor -> manual stair carry STILL prohibited (BFA 2026) until workaround accepted
  const stair85NoLift = evaluateInspectionSafetyGates({
    baseInspection: baseRenovation,
    context: {
      constructionYear: 2010,
      buildingTypology: 'apartment',
      floorNumber: 2,
      stairWidthCm: 85,
      doorwayWidthCm: 85,
      hasUsableElevator: false,
      demolitionWeightKg: 1000,
    },
  });
  assert.ok(
    stair85NoLift.mandatory_gate_codes.includes('MANUAL_STAIR_HAUL_PROHIBITED_ASSESSMENT'),
  );
  assert.equal(stair85NoLift.access_and_waste_gates.manualStairHaulBlocked, true);

  // Accepting qualified exterior hoist workaround unblocks manualStairHaulBlocked
  const stairWorkaroundAccepted = evaluateInspectionSafetyGates({
    baseInspection: baseRenovation,
    context: {
      constructionYear: 2010,
      buildingTypology: 'apartment',
      floorNumber: 2,
      stairWidthCm: 85,
      doorwayWidthCm: 85,
      hasUsableElevator: false,
      demolitionWeightKg: 1001,
      manualHandlingWorkaroundAccepted: {
        accepted: true,
        method: 'exterior_material_hoist',
        approvedBy: 'Arbejdsmiljøkoordinator #AMK-44',
      },
    },
  });
  assert.equal(stairWorkaroundAccepted.access_and_waste_gates.manualStairHaulBlocked, false);
  // 1001 kg triggers >1 ton source sorting independently!
  assert.ok(
    stairWorkaroundAccepted.mandatory_gate_codes.includes('BEK810_SOURCE_SORTING_REQUIRED'),
  );
  assert.equal(stairWorkaroundAccepted.access_and_waste_gates.sourceSortingRequired, true);
  assert.equal(stairWorkaroundAccepted.access_and_waste_gates.municipalWasteNoticeLeadWeeks, 2);

  // 4) Ground floor + 1001 kg -> BEK 810 source sorting triggers WITHOUT stair handling block
  const groundFloor1001 = evaluateInspectionSafetyGates({
    baseInspection: baseRenovation,
    context: {
      constructionYear: 2010,
      buildingTypology: 'single_family_house',
      floorNumber: 0,
      stairWidthCm: 90,
      doorwayWidthCm: 90,
      hasUsableElevator: false,
      demolitionWeightKg: 1001,
    },
  });
  assert.equal(
    groundFloor1001.mandatory_gate_codes.includes('MANUAL_STAIR_HAUL_PROHIBITED_ASSESSMENT'),
    false,
  );
  assert.ok(groundFloor1001.mandatory_gate_codes.includes('BEK810_SOURCE_SORTING_REQUIRED'));
});

test('Backwards compatibility: Enriched inspection result still validates cleanly against VideoInspectionResultSchema', () => {
  const enriched = evaluateInspectionSafetyGates({
    baseInspection: makeBaseInspection(),
    context: {
      constructionYear: 1965,
      buildingTypology: 'apartment',
      wallRemovalProposed: true,
      groundedSocketFaceplateObserved: true,
      stairWidthCm: 80,
      hasUsableElevator: false,
      demolitionWeightKg: 1200,
    },
  });

  const parsed = VideoInspectionResultSchema.safeParse(enriched);
  assert.equal(parsed.success, true);
  assert.ok(enriched.occluded_risk_flags.length <= 10);
  assert.ok(enriched.visible_observations.length <= 12);
  assert.ok(enriched.safety_gates.includes('ASBESTOS_SUSPECT_LAB_TEST_MANDATORY'));
  assert.ok(enriched.safety_gates.includes('APARTMENT_WALL_STRUCTURAL_REVIEW_REQUIRED'));
  assert.ok(enriched.safety_gates.includes('VERIFY_PE_CONTINUITY_AUTHORIZED_EL'));
  assert.ok(enriched.safety_gates.includes('MANUAL_STAIR_HAUL_PROHIBITED_ASSESSMENT'));
  assert.ok(enriched.safety_gates.includes('BEK810_SOURCE_SORTING_REQUIRED'));
  assert.equal(enriched.pre_1990_surface_unverified, true);
  assert.equal(enriched.pre_1975_grounded_socket_unverified, true);
  assert.equal(enriched.proposed_wall_removal, true);
  assert.equal(enriched.stair_width_cm, 80);
  assert.equal(enriched.estimated_waste_kg, 1200);
  assert.ok(enriched.recapture_requests.length >= 1);
  assert.ok(enriched.safety_gate_records.length >= 5);
});
