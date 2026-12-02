import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { apiRequireTenant } from '@/lib/auth/guard';
import { jsonError } from '@/lib/api-utils';
import { withUser } from '@/lib/db/client';
import { appendChatMessage, getChatState } from '@/lib/db/client-chat';
import { getContactTenantIdRecord, recordPortalCopilotReply } from '@/lib/db/trusted-records';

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

/**
 * POST /api/portal/chat/upload
 *
 * Strictly tenant-scoped (apiRequireTenant + withUser RLS) multi-file onboarding upload
 * inside the contractor's Portal Chat. Supports CSV price lists, PDFs, images, and short videos.
 * Every upload is saved into the shared agency_client_messages thread so the Agency Owner
 * sees it live in /agency/clients/[id].
 */
export async function POST(request: Request): Promise<Response> {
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
          'PDF gemt, men ser ud til at være scannet/billedbaseret — markeret til hurtig manuel gennemgang hos agenturet.';
        knowledgeContent = `Uploadet scannet PDF (afventer agentur-gennemgang): ${safeName}${note ? ` — Note: ${note}` : ''}`;
      }
    } else if (kind === 'image') {
      needsAgencyReview = true;
      const kb = Math.max(1, Math.round(buffer.length / 1024));
      summaryDa = `Billede gemt (${kb} KB) og delt direkte med agenturet til opsætning/reference.`;
      knowledgeContent = `Uploadet referencebillede: ${safeName} (${kb} KB)${note ? ` — Note: ${note}` : ''}`;
    } else {
      const mb = (buffer.length / (1024 * 1024)).toFixed(1);
      if (buffer.length > INLINE_VIDEO_AI_LIMIT_BYTES) {
        needsAgencyReview = true;
        summaryDa = `Video gemt (${mb} MB). Overstiger 20 MB grænsen for direkte AI-analyse og er derfor sendt direkte til agenturet til gennemgang.`;
      } else {
        needsAgencyReview = true;
        summaryDa = `Video gemt (${mb} MB) og klar til gennemgang i agenturets oversigt.`;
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
    attachments,
  });

  const state = await getChatState(session.userId, tenantId);
  const anyReviewNeeded = summaries.some((s) => s.needsAgencyReview);

  let aiReply = null;
  if (state.aiEnabled) {
    const bulletLines = summaries.map((s) => `• ${s.name}: ${s.summaryDa}`).join('\n');
    const reviewFooter = anyReviewNeeded
      ? '\n\nFiler markeret til gennemgang er allerede synlige for dit agentur i tråden, så de kan tjekke dem med det samme.'
      : '\n\nAlt er gemt i din vidensbase og synligt for dit agentur. Skriv "Onboarding status" når du vil se din samlede tjekliste.';

    aiReply = await recordPortalCopilotReply(
      clientMessage.id,
      session.userId,
      `Tak! Jeg har modtaget og gemt dine filer:\n${bulletLines}${reviewFooter}`,
      attachments,
      {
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
