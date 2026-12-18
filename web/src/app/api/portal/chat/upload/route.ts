import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { apiRequireTenant } from '@/lib/auth/guard';
import { jsonError } from '@/lib/api-utils';
import { EuZdrRoutingError } from '@/lib/ai/inference';
import {
  analyzeCustomerMediaBufferWithKimi,
  hasMultimodalProviderConfigured,
} from '@/lib/ai/video-inspector';
import { EuPrivacyPreprocessingError } from '@/lib/media/privacy-scrub';
import type { VideoInspectionResult } from '@/contracts/unit-economics';
import { withUser } from '@/lib/db/client';
import { appendChatMessage, getChatState } from '@/lib/db/client-chat';
import {
  getContactTenantIdRecord,
  getTenantPricingCatalogRecord,
  recordPortalCopilotReply,
} from '@/lib/db/trusted-records';

export const dynamic = 'force-dynamic';

const MAX_DOC_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB for CSV, PDF, images
const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB max video storage
const INLINE_VIDEO_AI_LIMIT_BYTES = 20 * 1024 * 1024; // 20 MB inline AI frame extraction limit
const MAX_FILES_PER_REQUEST = 5;

type UploadKind = 'csv' | 'pdf' | 'image' | 'video';

interface IngestedFileSummary {
  id: string;
  name: string;
  kind: UploadKind;
  mimeType: string;
  sizeBytes: number;
  summaryDa: string;
  needsAgencyReview: boolean;
  analysisUnavailable: boolean;
  knowledgeItemId: string | null;
}

function sanitizeFileName(raw: string): string {
  const base = path.basename(raw || 'upload').replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 120) || 'upload.bin';
}

function detectMagicKind(buffer: Buffer, fileName: string, mimeType: string): UploadKind | null {
  const lowerName = fileName.toLowerCase();
  const lowerMime = (mimeType || '').toLowerCase();

  // PDF: %PDF-
  if (
    buffer.length >= 5 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return 'pdf';
  }

  // PNG: 89 50 4E 47
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image';
  }

  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image';
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image';
  }

  // WebM / Matroska: 1A 45 DF A3
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return 'video';
  }

  // ISO BMFF (ftyp at offset 4): distinguish HEIC/HEIF image vs MP4/MOV video
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii').toLowerCase();
    if (['heic', 'heix', 'hevc', 'mif1', 'msf1'].includes(brand) || lowerName.endsWith('.heic')) {
      return 'image';
    }
    return 'video';
  }

  // CSV: plain UTF-8 text without null bytes
  if (
    (lowerName.endsWith('.csv') || lowerMime.includes('csv') || lowerMime === 'text/plain') &&
    !buffer.subarray(0, Math.min(buffer.length, 4096)).includes(0)
  ) {
    return 'csv';
  }

  return null;
}

function parseCsvPreview(rawText: string): {
  headers: string[];
  rowCount: number;
  previewLines: string[];
} {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { headers: [], rowCount: 0, previewLines: [] };
  }

  const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const splitRow = (line: string): string[] =>
    line
      .split(delimiter)
      .map((cell) => cell.trim().replace(/^"|"$/g, ''))
      .filter((cell) => cell.length > 0);

  const headers = splitRow(lines[0]).slice(0, 12);
  const dataLines = lines.slice(1);
  const previewLines = dataLines.slice(0, 20).map((l) => splitRow(l).slice(0, 8).join(' | '));
  return {
    headers,
    rowCount: dataLines.length,
    previewLines,
  };
}

function extractReadablePdfText(buffer: Buffer): string {
  // Lightweight, dependency-free extraction of literal PDF text runs for digital PDFs.
  // Scanned/image-only PDFs naturally yield < 80 readable chars and are flagged for Agency review.
  const latin = buffer.toString('latin1');
  const matches = latin.match(/\(([^()\\]{4,180})\)/g) ?? [];
  const cleaned = matches
    .map((m) => m.slice(1, -1).replace(/[^\x20-\x7EÆØÅæøå\s]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((chunk) => /[a-zA-ZÆØÅæøå]{3,}/.test(chunk));

  const deduped = Array.from(new Set(cleaned));
  return deduped.join(' ').slice(0, 4000);
}

const SCOPE_UNIT_LABELS_DA: Record<VideoInspectionResult['scope_unit'], string> = {
  m2: 'm²',
  lm: 'løbende meter',
  hour: 'timer',
  fixed: 'fast opgave',
  callout: 'udkald',
};

export interface PortalImageAnalysisOutcome {
  analyzed: boolean;
  summaryDa: string;
  knowledgeContent: string;
  needsAgencyReview: boolean;
  inspection: VideoInspectionResult | null;
  model: string | null;
}

function portalImageFallbackOutcome(fileName: string, reason: string): PortalImageAnalysisOutcome {
  return {
    analyzed: false,
    // Never claim the image was read. It is stored unanalysed for the owner.
    summaryDa: `Jeg kunne ikke læse billedet endnu (${reason}). Det er gemt til ejerens gennemgang, og jeg har ikke gættet på indholdet.`,
    knowledgeContent: [
      `Uploadet billede: ${fileName}`,
      `Billedanalyse ikke gennemført: ${reason}.`,
      'Billedet er gemt uden analyse. Intet indhold er gættet eller opfundet.',
    ].join('\n'),
    needsAgencyReview: true,
    inspection: null,
    model: null,
  };
}

function formatPortalImageInspectionSummary(input: {
  fileName: string;
  inspection: VideoInspectionResult;
  model: string;
}): PortalImageAnalysisOutcome {
  const { inspection, model, fileName } = input;

  const seen: string[] = [];
  const notRead: string[] = [];

  if (inspection.estimated_scope_value != null) {
    seen.push(
      `synligt omfang ca. ${inspection.estimated_scope_value} ${SCOPE_UNIT_LABELS_DA[inspection.scope_unit]}`,
    );
  } else {
    notRead.push('omfanget kunne ikke måles sikkert');
  }

  if (inspection.catalog_item_id) {
    seen.push(`matcher katalogposten ${inspection.catalog_item_id}`);
  } else {
    notRead.push('ingen sikker katalog-/prispost');
  }

  if (inspection.visible_observations.length > 0) {
    seen.push(`det kan jeg se: ${inspection.visible_observations.join(', ')}`);
  }

  for (const flag of inspection.occluded_risk_flags) {
    notRead.push(`mulig skjult risiko "${flag}" kræver fysisk undersøgelse`);
  }
  for (const request of inspection.recapture_requests) {
    notRead.push(`mangler billede af: ${typeof request === 'string' ? request : request.prompt_da}`);
  }
  if (inspection.confidence < 0.6) {
    notRead.push(`vurderingen er usikker (${Math.round(inspection.confidence * 100)} % sikkerhed)`);
  }
  if (inspection.needs_clarification && inspection.gentle_followup_da) {
    notRead.push(inspection.gentle_followup_da);
  }
  if (inspection.active_emergency_detected && inspection.emergency_reason) {
    notRead.push(`akut forhold: ${inspection.emergency_reason}`);
  }

  const summaryDa = [
    `Jeg har læst billedet (${model}): ${inspection.danish_customer_summary}`,
    seen.length > 0 ? `Det kan jeg se: ${seen.join('; ')}.` : '',
    notRead.length > 0 ? `Det kunne jeg ikke læse sikkert: ${notRead.join('; ')}.` : '',
    'Priser, der står på et billede, er ikke en bekræftet pris – en endelig pris kræver ejerens gennemgang.',
  ]
    .filter(Boolean)
    .join('\n');

  const structured = {
    detected_project_category: inspection.detected_project_category,
    catalog_item_id: inspection.catalog_item_id,
    estimated_scope_value: inspection.estimated_scope_value,
    scope_unit: inspection.scope_unit,
    complexity_factor: inspection.complexity_factor,
    recommended_contingency_pct: inspection.recommended_contingency_pct,
    visible_observations: inspection.visible_observations,
    occluded_risk_flags: inspection.occluded_risk_flags,
    active_emergency_detected: inspection.active_emergency_detected,
    emergency_reason: inspection.emergency_reason,
    confidence: inspection.confidence,
    discrepancies: inspection.discrepancies,
    needs_clarification: inspection.needs_clarification,
    gentle_followup_da: inspection.gentle_followup_da,
    suspected_hazards: inspection.suspected_hazards,
    recapture_requests: inspection.recapture_requests,
    safety_gates: inspection.safety_gates,
  };

  return {
    analyzed: true,
    summaryDa,
    knowledgeContent: [
      `Uploadet billede: ${fileName}`,
      `Model: ${model}`,
      `Opsummering: ${summaryDa}`,
      `Struktureret inspektion (JSON): ${JSON.stringify(structured)}`,
    ]
      .join('\n')
      .slice(0, 7500),
    needsAgencyReview: true,
    inspection,
    model,
  };
}

/**
 * Reads one uploaded image through the existing EU+ZDR, scrubbed multimodal
 * inspector (no new outbound path). Returns an honest fallback instead of a
 * claim whenever the inspector is unconfigured or fails.
 */
async function analyzePortalChatImage(input: {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  note?: string;
  availableCatalogIds: readonly string[];
  tenantId?: string;
  contactId?: string | null;
  analyzeFn?: typeof analyzeCustomerMediaBufferWithKimi;
  isConfigured?: () => boolean;
}): Promise<PortalImageAnalysisOutcome> {
  const isConfigured = input.isConfigured ?? hasMultimodalProviderConfigured;
  if (!isConfigured()) {
    return portalImageFallbackOutcome(input.fileName, 'EU+ZDR-billedlæsning er ikke opsat lige nu');
  }

  try {
    const analyze = input.analyzeFn ?? analyzeCustomerMediaBufferWithKimi;
    const { inspection, model } = await analyze({
      buffer: input.buffer,
      mediaKind: 'image',
      mimeType: input.mimeType,
      description: [input.note, `Fil: ${input.fileName}`].filter(Boolean).join('\n').slice(0, 1800),
      availableCatalogIds: input.availableCatalogIds,
      tenantId: input.tenantId,
      contactId: input.contactId ?? undefined,
    });
    return formatPortalImageInspectionSummary({ fileName: input.fileName, inspection, model });
  } catch (error) {
    const privacyBlocked =
      error instanceof EuPrivacyPreprocessingError || error instanceof EuZdrRoutingError;
    return portalImageFallbackOutcome(
      input.fileName,
      privacyBlocked
        ? 'billedet kunne ikke sendes sikkert gennem den private analysevej'
        : 'analysen fejlede',
    );
  }
}

/**
 * POST /api/portal/chat/upload
 *
 * Strictly tenant-scoped (apiRequireTenant + withUser RLS) multi-file onboarding upload
 * inside the contractor's Portal Chat. Supports CSV price lists, PDFs, images, and short videos.
 * Every upload is saved into the shared agency_client_messages thread so the Agency Owner
 * sees it live in /agency/clients/[id].
 */
async function handlePortalChatUpload(request: Request): Promise<Response> {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonError('Ugyldig filupload (forventede multipart/form-data)', 400);
  }

  const requestedTenant = String(formData.get('tenantId') ?? '').trim();
  const session = await apiRequireTenant(requestedTenant);
  if (!session) return jsonError('Adgang nægtet', 403);

  const tenantId = requestedTenant || session.tenantIds[0];
  if (!tenantId) return jsonError('Ingen arbejdsrum i sessionen', 403);

  const thread = z.string().uuid().safeParse(formData.get('threadId'));
  const threadMeta: Record<string, string> = thread.success ? { threadId: thread.data } : {};
  const rawContactId = String(formData.get('contactId') ?? '').trim();
  const contactId = rawContactId.length > 0 ? rawContactId : null;
  if (
    contactId &&
    (!z.string().uuid().safeParse(contactId).success ||
      (await getContactTenantIdRecord(contactId)) !== tenantId)
  ) {
    return jsonError('Kontakt ikke fundet', 404);
  }

  const note = String(formData.get('note') ?? '').trim().slice(0, 500);
  const rawEntries = [...formData.getAll('files'), ...formData.getAll('file')].filter(
    (entry): entry is File => typeof entry === 'object' && entry !== null && 'arrayBuffer' in entry,
  );

  if (rawEntries.length === 0) {
    return jsonError('Vælg mindst én fil (CSV, PDF, billede eller video)', 400);
  }
  if (rawEntries.length > MAX_FILES_PER_REQUEST) {
    return jsonError(`Maks ${MAX_FILES_PER_REQUEST} filer pr. upload`, 400);
  }

  const uploadDir = path.join(process.cwd(), 'data', 'portal-uploads', tenantId);
  await fs.mkdir(uploadDir, { recursive: true });

  const summaries: IngestedFileSummary[] = [];

  for (const file of rawEntries) {
    const safeName = sanitizeFileName(file.name);
    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.length === 0) {
      return jsonError(`Filen "${safeName}" er tom`, 422);
    }

    const kind = detectMagicKind(buffer, safeName, file.type);
    if (!kind) {
      return jsonError(
        `Filtypen for "${safeName}" understøttes ikke. Brug CSV, PDF, JPG/PNG/WEBP/HEIC eller MP4/MOV/WEBM.`,
        415,
      );
    }

    const limitBytes = kind === 'video' ? MAX_VIDEO_BYTES : MAX_DOC_IMAGE_BYTES;
    if (buffer.length > limitBytes) {
      const limitMb = Math.round(limitBytes / (1024 * 1024));
      return jsonError(`Filen "${safeName}" er for stor (maks ${limitMb} MB).`, 413);
    }

    const fileId = randomUUID();
    const ext = path.extname(safeName).toLowerCase() || (kind === 'csv' ? '.csv' : kind === 'pdf' ? '.pdf' : '.bin');
    const storedPath = path.join(uploadDir, `${fileId}${ext}`);
    await fs.writeFile(storedPath, buffer);

    let summaryDa = '';
    let needsAgencyReview = false;
    let analysisUnavailable = false;
    let knowledgeContent = '';

    if (kind === 'csv') {
      const text = buffer.toString('utf8');
      const preview = parseCsvPreview(text);
      summaryDa =
        preview.rowCount > 0
          ? `CSV-prisliste indlæst (${preview.rowCount} linjer, kolonner: ${preview.headers.slice(0, 6).join(', ') || 'ukendt'}).`
          : 'CSV-fil gemt, men ingen datalinjer blev fundet — tjek formatet.';
      needsAgencyReview = preview.rowCount === 0;
      knowledgeContent = [
        `Uploadet CSV-fil: ${safeName}`,
        `Kolonner: ${preview.headers.join(', ')}`,
        `Antal rækker: ${preview.rowCount}`,
        preview.previewLines.length > 0 ? `Eksempler:\n${preview.previewLines.join('\n')}` : '',
        note ? `Kundens note: ${note}` : '',
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 7500);
    } else if (kind === 'pdf') {
      const extracted = extractReadablePdfText(buffer);
      if (extracted.length >= 80) {
        summaryDa = `PDF indlæst (${extracted.length} tegn tekst udtrukket til vidensbasen).`;
        knowledgeContent = `Uploadet PDF: ${safeName}\n${note ? `Note: ${note}\n` : ''}${extracted}`.slice(0, 7500);
      } else {
        needsAgencyReview = true;
        summaryDa =
          'PDF gemt, men ser ud til at være scannet/billedbaseret — markeret til hurtig manuel gennemgang hos teamet.';
        knowledgeContent = `Uploadet scannet PDF (afventer manuel gennemgang): ${safeName}${note ? ` — Note: ${note}` : ''}`;
      }
    } else if (kind === 'image') {
      const catalogRaw = await getTenantPricingCatalogRecord(tenantId).catch(() => null);
      const availableCatalogIds = Array.isArray(catalogRaw)
        ? catalogRaw.map((entry: { id?: unknown }) => String(entry?.id || '')).filter(Boolean)
        : [];
      const imageOutcome = await analyzePortalChatImage({
        buffer,
        fileName: safeName,
        mimeType: file.type || 'application/octet-stream',
        note,
        availableCatalogIds,
        tenantId,
        contactId,
      });
      summaryDa = imageOutcome.summaryDa;
      knowledgeContent = [contactId ? `Kontakt: ${contactId}` : '', imageOutcome.knowledgeContent]
        .filter(Boolean)
        .join('\n');
      needsAgencyReview = imageOutcome.needsAgencyReview;
      analysisUnavailable = !imageOutcome.analyzed;
    } else {
      const mb = (buffer.length / (1024 * 1024)).toFixed(1);
      if (buffer.length > INLINE_VIDEO_AI_LIMIT_BYTES) {
        needsAgencyReview = true;
        summaryDa = `Video gemt (${mb} MB). Overstiger 20 MB grænsen for direkte AI-analyse og er derfor markeret til manuel gennemgang.`;
      } else {
        needsAgencyReview = true;
        summaryDa = `Video gemt (${mb} MB) og klar i din oversigt.`;
      }
      knowledgeContent = `Uploadet referencevideo: ${safeName} (${mb} MB)${note ? ` — Note: ${note}` : ''}`;
    }

    const knowledgeRows = await withUser(session.userId, (tx) => tx<Array<{ id: string }>>`
      insert into public.knowledge_items (tenant_id, title, content, category, priority)
      values (
        ${tenantId}::uuid,
        ${`Onboarding-fil: ${safeName}`.slice(0, 140)},
        ${knowledgeContent},
        'onboarding_upload',
        6
      )
      returning id
    `).catch(() => []);

    summaries.push({
      id: fileId,
      name: safeName,
      kind,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: buffer.length,
      summaryDa,
      needsAgencyReview,
      analysisUnavailable,
      knowledgeItemId: knowledgeRows[0]?.id ?? null,
    });
  }

  const attachments = summaries.map((item) => ({
    type: item.kind,
    id: item.id,
    name: item.name,
    description: item.summaryDa,
    mimeType: item.mimeType,
    sizeBytes: item.sizeBytes,
    needsAgencyReview: item.needsAgencyReview,
    url: '/portal/settings',
  }));

  const clientBody = note
    ? `Uploadede ${summaries.length} fil${summaries.length === 1 ? '' : 'er'}: ${summaries.map((s) => s.name).join(', ')}\nNote: ${note}`
    : `Uploadede ${summaries.length} fil${summaries.length === 1 ? '' : 'er'}: ${summaries.map((s) => s.name).join(', ')}`;

  const clientMessage = await appendChatMessage(session.userId, {
    tenantId,
    contactId,
    senderRole: 'client',
    senderRef: session.userId,
    channel: 'web_chat',
    kind: 'message',
    body: clientBody,
    metadata: threadMeta,
    attachments,
  });

  const state = await getChatState(session.userId, tenantId);
  const anyReviewNeeded = summaries.some((s) => s.needsAgencyReview);

  let aiReply = null;
  if (state.aiEnabled) {
    const bulletLines = summaries.map((s) => `• ${s.name}: ${s.summaryDa}`).join('\n');
    const unreadCount = summaries.filter((s) => s.analysisUnavailable).length;
    const reviewFooter =
      unreadCount > 0
        ? '\n\nDet, jeg ikke kunne læse, er gemt til ejerens gennemgang. Jeg opfinder ikke indhold eller priser.'
        : anyReviewNeeded
          ? '\n\nFilerne er gemt i tråden og klar til ejerens gennemgang.'
          : '';

    aiReply = await recordPortalCopilotReply(
      clientMessage.id,
      session.userId,
      `Her er min læsning af det, du uploadede:\n${bulletLines}${reviewFooter}`,
      attachments,
      {
        ...threadMeta,
        intent: 'onboarding_upload',
        needsAgencyInput: anyReviewNeeded,
      },
    );
  }

  return Response.json({
    ok: true,
    message: clientMessage,
    reply: aiReply,
    files: summaries,
    state,
  });
}

export const POST = Object.assign(handlePortalChatUpload, {
  analyzePortalChatImage,
  formatPortalImageInspectionSummary,
});
