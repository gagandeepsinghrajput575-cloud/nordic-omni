import { NextResponse } from 'next/server';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { verifyMediaUploadToken } from '@/lib/media/tokens';
import {
  getContactMediaFileRecord,
  getContactTenantIdRecord,
  getTenantPricingCatalogRecord,
  recordContactMediaFile,
} from '@/lib/db/trusted-records';
import {
  runAndPersistCustomerMediaInspection,
  type InspectionContextInput,
} from '@/lib/ai/video-inspector';
import { EuPrivacyPreprocessingError } from '@/lib/media/privacy-scrub';
import { EuZdrRoutingError } from '@/lib/ai/inference';
import { validateMediaMagicBytes } from '@/lib/media/magic-bytes';
import { jsonError } from '@/lib/api-utils';
import { getSession } from '@/lib/auth/session';
import { canUseCustomerLink } from '@/lib/auth/customer-links';
import { FixedWindowRateLimiter } from '@/lib/livekit/policy';

export const dynamic = 'force-dynamic';

const MAX_IMAGE_SIZE = 10 * 1024 * 1024; // 10 MB
const MAX_VIDEO_SIZE = 50 * 1024 * 1024; // 50 MB
// Multipart framing + the inspection-context fields fit comfortably in 1 MB.
const MAX_REQUEST_OVERHEAD = 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_VIDEO_SIZE + MAX_REQUEST_OVERHEAD;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Per-process abuse guards. The IP limiter runs before the body is read, the
// token limiter after the signature is verified (a token is a capability, so it
// is the meaningful unit for replay volume).
const ipLimiter = new FixedWindowRateLimiter(30, 60_000);
const tokenLimiter = new FixedWindowRateLimiter(20, 60_000);

function clientIp(request: Request): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    '127.0.0.1'
  );
}

/**
 * Read a multipart body while enforcing a hard byte ceiling.
 *
 * `request.formData()` buffers everything first, so a caller could stream
 * gigabytes before the token or the file size was ever checked. This reads the
 * stream in chunks and aborts as soon as the cap is crossed; a declared
 * Content-Length over the cap is rejected without touching the body at all.
 */
async function readBoundedFormData(
  request: Request,
  maxBytes: number,
): Promise<FormData | 'too_large' | null> {
  const declared = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > maxBytes) return 'too_large';
  if (!request.body) return null;

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return 'too_large';
      }
      chunks.push(value);
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock?.();
  }

  const headers = new Headers(request.headers);
  headers.delete('content-length');
  const buffered = new Request(request.url, {
    method: 'POST',
    headers,
    body: Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))),
  });
  return buffered.formData().catch(() => null);
}

const CustomerUploadContextSchema = z
  .object({
    constructionYear: z.number().int().min(1600).max(2100).nullable().optional(),
    buildingTypology: z
      .enum(['apartment', 'single_family_house', 'villa', 'townhouse', 'holiday_home', 'unknown'])
      .optional(),
    isMultiStoryApartment: z.boolean().optional(),
    wallRemovalProposed: z.boolean().optional(),
    proposedScopeCategories: z.array(z.string().max(40)).max(12).optional(),
    wetroomAreaM2: z.number().positive().max(200).nullable().optional(),
    wetroomWidthM: z.number().positive().max(50).nullable().optional(),
    groundedSocketFaceplateObserved: z.boolean().optional(),
    socketTypeObserved: z.enum(['dk_3pin', 'schuko', 'dk_2pin_ungrounded', 'unknown']).optional(),
    stairWidthCm: z.number().positive().max(500).nullable().optional(),
    doorwayWidthCm: z.number().positive().max(500).nullable().optional(),
    floorNumber: z.number().int().min(-3).max(50).nullable().optional(),
    hasUsableElevator: z.boolean().nullable().optional(),
    demolitionWeightKg: z.number().nonnegative().max(1_000_000).nullable().optional(),
    hazardousWasteSuspected: z.boolean().optional(),
    pre1978ThermoPanesPresent: z.boolean().optional(),
    inspectionPass: z.union([z.literal(1), z.literal(2)]).optional(),
    inspectionSessionId: z.string().uuid().optional(),
    parentMediaId: z.string().uuid().nullable().optional(),
  })
  .strict();

function parseOptionalNumber(val: FormDataEntryValue | null): number | undefined {
  if (typeof val !== 'string' || !val.trim()) return undefined;
  const num = Number(val.trim());
  return Number.isFinite(num) ? num : undefined;
}

function parseOptionalBoolean(val: FormDataEntryValue | null): boolean | undefined {
  if (typeof val !== 'string') return undefined;
  const lower = val.trim().toLowerCase();
  if (lower === 'true' || lower === '1') return true;
  if (lower === 'false' || lower === '0') return false;
  return undefined;
}

function extractInspectionContextFromForm(formData: FormData): InspectionContextInput | undefined {
  const rawJson = formData.get('inspectionContext');
  let rawObject: Record<string, unknown> = {};

  if (typeof rawJson === 'string' && rawJson.trim()) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        rawObject = parsed as Record<string, unknown>;
      }
    } catch {
      return undefined;
    }
  }

  const parentMediaIdField = formData.get('parentMediaId');
  const sessionIdField = formData.get('inspectionSessionId');
  const passField = parseOptionalNumber(formData.get('inspectionPass'));

  const mergedCandidate: Record<string, unknown> = {
    ...rawObject,
    ...(parseOptionalNumber(formData.get('constructionYear')) !== undefined
      ? { constructionYear: parseOptionalNumber(formData.get('constructionYear')) }
      : {}),
    ...(typeof formData.get('buildingTypology') === 'string' &&
    String(formData.get('buildingTypology')).trim()
      ? { buildingTypology: String(formData.get('buildingTypology')).trim() }
      : {}),
    ...(parseOptionalBoolean(formData.get('wallRemovalProposed')) !== undefined
      ? { wallRemovalProposed: parseOptionalBoolean(formData.get('wallRemovalProposed')) }
      : {}),
    ...(parseOptionalNumber(formData.get('stairWidthCm')) !== undefined
      ? { stairWidthCm: parseOptionalNumber(formData.get('stairWidthCm')) }
      : {}),
    ...(parseOptionalNumber(formData.get('doorwayWidthCm')) !== undefined
      ? { doorwayWidthCm: parseOptionalNumber(formData.get('doorwayWidthCm')) }
      : {}),
    ...(parseOptionalNumber(formData.get('floorNumber')) !== undefined
      ? { floorNumber: parseOptionalNumber(formData.get('floorNumber')) }
      : {}),
    ...(parseOptionalBoolean(formData.get('hasUsableElevator')) !== undefined
      ? { hasUsableElevator: parseOptionalBoolean(formData.get('hasUsableElevator')) }
      : {}),
    ...(parseOptionalNumber(formData.get('demolitionWeightKg')) !== undefined
      ? { demolitionWeightKg: parseOptionalNumber(formData.get('demolitionWeightKg')) }
      : {}),
    ...(parseOptionalBoolean(formData.get('groundedSocketFaceplateObserved')) !== undefined
      ? {
          groundedSocketFaceplateObserved: parseOptionalBoolean(
            formData.get('groundedSocketFaceplateObserved'),
          ),
        }
      : {}),
    ...(passField === 1 || passField === 2 ? { inspectionPass: passField } : {}),
    ...(typeof sessionIdField === 'string' && UUID_RE.test(sessionIdField.trim())
      ? { inspectionSessionId: sessionIdField.trim() }
      : {}),
    ...(typeof parentMediaIdField === 'string' && UUID_RE.test(parentMediaIdField.trim())
      ? { parentMediaId: parentMediaIdField.trim() }
      : {}),
  };

  if (Object.keys(mergedCandidate).length === 0) return undefined;
  const validated = CustomerUploadContextSchema.safeParse(mergedCandidate);
  return validated.success ? validated.data : undefined;
}

export async function POST(request: Request): Promise<Response> {
  const ip = clientIp(request);
  if (!ipLimiter.allow(ip)) {
    return jsonError('Too many upload requests. Try again shortly.', 429);
  }

  // Cheapest rejection first: a declared oversized body never gets buffered.
  const declaredLength = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BYTES) {
    return jsonError('Upload exceeds the 50MB limit', 413);
  }

  const url = new URL(request.url);
  const authHeader = request.headers.get('Authorization') || '';
  const tokenFromHeader = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const tokenFromQuery = url.searchParams.get('token') || '';
  const requestToken = tokenFromHeader || tokenFromQuery;

  // A token supplied in the header/query is verified before any body is read.
  if (requestToken && !verifyMediaUploadToken(requestToken)) {
    return jsonError('Invalid or expired upload token', 403);
  }

  const parsedBody = await readBoundedFormData(request, MAX_REQUEST_BYTES);
  if (parsedBody === 'too_large') {
    return jsonError('Upload exceeds the 50MB limit', 413);
  }
  const formData = parsedBody;
  const tokenFromForm = (formData?.get('token') as string) || '';

  const token = requestToken || tokenFromForm;
  if (!token) {
    return jsonError('Missing signed upload token', 401);
  }

  const payload = verifyMediaUploadToken(token);
  if (!payload) {
    return jsonError('Invalid or expired upload token', 403);
  }

  const { tenantId, contactId } = payload;
  if (!UUID_RE.test(tenantId) || !UUID_RE.test(contactId)) {
    return jsonError('Invalid token tenant or contact scope', 403);
  }

  // Key on the token's scope rather than the raw token, so the secret is never
  // retained in the limiter map.
  if (!tokenLimiter.allow(`media-upload:${tenantId}:${contactId}`)) {
    return jsonError('Too many uploads for this link. Try again shortly.', 429);
  }

  const session = await getSession().catch(() => null);
  if (!canUseCustomerLink(session, tenantId)) return jsonError('Forbidden', 403);

  if (!formData) {
    return jsonError('Form data required', 400);
  }

  // Reject any form-supplied tenant/contact override attempt
  const claimedTenant = formData.get('tenantId');
  const claimedContact = formData.get('contactId');
  if (
    (typeof claimedTenant === 'string' && claimedTenant && claimedTenant !== tenantId) ||
    (typeof claimedContact === 'string' && claimedContact && claimedContact !== contactId)
  ) {
    return jsonError('Forbidden: cross-tenant or cross-contact upload rejected', 403);
  }

  // Verify the contact genuinely belongs to the token's tenant in PostgreSQL
  const contactTenantId = await getContactTenantIdRecord(contactId).catch(() => null);
  if (!contactTenantId || contactTenantId !== tenantId) {
    return jsonError('Forbidden: contact does not belong to this workspace', 403);
  }

  const context = extractInspectionContextFromForm(formData);

  // If Pass 2 recapture specifies a parentMediaId, verify same-tenant & same-contact lineage BEFORE storing
  if (context?.parentMediaId) {
    const parentMedia = (await getContactMediaFileRecord(context.parentMediaId).catch(
      () => null,
    )) as { id: string; tenant_id: string; contact_id: string } | null;
    if (
      !parentMedia ||
      parentMedia.tenant_id !== tenantId ||
      parentMedia.contact_id !== contactId
    ) {
      return jsonError(
        'Forbidden: recapture parentMediaId does not belong to this tenant and contact',
        403,
      );
    }
  }

  const file = formData.get('file');
  if (!file || !(file instanceof Blob)) {
    return jsonError('No file provided in form field "file"', 400);
  }

  if (file.size > MAX_VIDEO_SIZE) {
    return jsonError('File size exceeds the 50MB limit', 413);
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const validation = validateMediaMagicBytes(buffer);
  if (!validation.valid) {
    return jsonError(
      'Invalid file format. Only verified JPEG, PNG, WebP, HEIC images or MP4, MOV, WebM videos are allowed.',
      415,
    );
  }

  if (validation.mediaKind === 'image' && buffer.length > MAX_IMAGE_SIZE) {
    return jsonError('Image size exceeds the 10MB limit', 413);
  }

  const fileId = randomUUID();
  const sanitizedOriginalName = (
    file.name || (validation.mediaKind === 'video' ? 'video' : 'photo')
  )
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .slice(0, 80);
  const fileName = `${fileId}.${validation.ext}`;

  // Store in tenant-isolated directory: data/media/[tenantId]/[contactId]/
  const uploadDir = path.join(process.cwd(), 'data', 'media', tenantId, contactId);
  const resolvedBase = path.resolve(process.cwd(), 'data', 'media');
  const filePath = path.join(uploadDir, fileName);
  if (!path.resolve(filePath).startsWith(resolvedBase + path.sep)) {
    return jsonError('Forbidden: invalid storage path', 403);
  }

  await fs.mkdir(uploadDir, { recursive: true });
  await fs.writeFile(filePath, buffer, { flag: 'wx' });

  const caption = formData.get('description');
  const size = z.enum(['small', 'medium', 'large']).safeParse(formData.get('projectSize'));
  const finish = z.enum(['standard', 'mid', 'premium']).safeParse(formData.get('finish'));
  const description = [
    typeof caption === 'string' && caption.trim() ? caption.trim().slice(0, 1800) : sanitizedOriginalName,
    size.success ? `Project size: ${size.data}` : '',
    finish.success ? `Finish: ${finish.data}` : '',
  ].filter(Boolean).join('\n');

  const record = await recordContactMediaFile({
    fileId,
    tenantId,
    contactId,
    filePath,
    fileName: sanitizedOriginalName,
    mimeType: validation.mime,
    fileSizeBytes: buffer.length,
    description,
    mediaKind: validation.mediaKind,
  }).catch(async (error: unknown) => {
    await fs.unlink(filePath).catch(() => undefined);
    throw error;
  });

  // Trigger fail-closed EU-scrubbed multimodal inspection when EU+ZDR route is configured
  const catalogRaw = await getTenantPricingCatalogRecord(tenantId).catch(() => null);
  const availableCatalogIds = Array.isArray(catalogRaw)
    ? catalogRaw.map((entry: { id?: unknown }) => String(entry?.id || '')).filter(Boolean)
    : [];

  const inspectionResult = await runAndPersistCustomerMediaInspection({
    mediaId: record.id,
    tenantId,
    contactId,
    filePath,
    mediaKind: validation.mediaKind,
    mimeType: validation.mime,
    description,
    availableCatalogIds,
    context,
  }).catch((err: unknown) => {
    const isPrivacyBlocked =
      err instanceof EuPrivacyPreprocessingError || err instanceof EuZdrRoutingError;
    return {
      analyzed: false,
      ...(isPrivacyBlocked ? { privacyBlocked: true } : {}),
      reason: err instanceof Error ? err.message : 'Inspection skipped',
    };
  });

  return NextResponse.json(
    {
      ok: true,
      media: {
        id: record.id,
        tenantId: record.tenant_id,
        contactId: record.contact_id,
        fileName: record.file_name,
        mimeType: record.mime_type,
        mediaKind: validation.mediaKind,
        sizeBytes: Number(record.file_size_bytes),
        description: record.description,
        createdAt: record.created_at,
        url: `/api/media/file/${record.id}`,
      },
      inspection: inspectionResult,
    },
    { status: 201 },
  );
}
