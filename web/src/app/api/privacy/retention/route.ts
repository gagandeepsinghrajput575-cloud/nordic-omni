import { timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiSession } from '@/lib/auth/guard';
import { jsonError, readJson } from '@/lib/api-utils';
import {
  listExpiredUnheldCallRecordingsRecord,
  listExpiredUnheldMediaFilesRecord,
  runPrivacyRetentionPurgeRecord,
} from '@/lib/db/trusted-records';
import { purgeExpiredMessageContent } from './messages-purge';

export const dynamic = 'force-dynamic';

function resolveRecordingsRoot(): string {
  const configured = process.env.RECORDINGS_DIR?.trim();
  return path.resolve(configured || path.join(os.homedir(), 'nordic-omni-recordings'));
}

function resolveMediaRoot(): string {
  return path.resolve(process.cwd(), 'data', 'media');
}

function isInsideRoot(targetPath: string, rootDir: string): boolean {
  const resolved = path.resolve(targetPath);
  const rel = path.relative(rootDir, resolved);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function verifyCronBearer(authHeader: string, cronSecret: string | undefined): boolean {
  if (!cronSecret || !authHeader.startsWith('Bearer ')) return false;
  const provided = authHeader.slice(7).trim();
  if (!provided) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(cronSecret, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

const RetentionBodySchema = z
  .object({
    asOfIso: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export async function POST(request: Request): Promise<Response> {
  const authHeader = request.headers.get('Authorization') || '';
  const isCronAuthorized = verifyCronBearer(authHeader, process.env.CRON_SECRET?.trim());

  if (!isCronAuthorized) {
    const session = await apiSession().catch(() => null);
    if (!session) {
      return jsonError('Unauthorized: valid agency session or CRON_SECRET required', 401);
    }
    if (!session.isAgency) {
      return jsonError('Forbidden: agency administrator access required', 403);
    }
  }

  const rawBody = await readJson(request);
  const parsed = RetentionBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Invalid retention payload', 400);
  }

  const asOfIso = parsed.data.asOfIso;

  try {
    const [expiredFiles, expiredRecordings] = await Promise.all([
      listExpiredUnheldMediaFilesRecord(asOfIso),
      listExpiredUnheldCallRecordingsRecord(asOfIso),
    ]);

    let filesUnlinked = 0;
    let recordingsUnlinked = 0;
    const failedMediaIds: string[] = [];
    const failedCallIds: string[] = [];
    const fileErrors: Array<{ id: string; error: string }> = [];

    const mediaRoot = resolveMediaRoot();
    for (const item of expiredFiles) {
      if (!item.file_path || item.file_path === '[PURGED]') continue;
      if (!isInsideRoot(item.file_path, mediaRoot)) {
        failedMediaIds.push(item.id);
        fileErrors.push({ id: item.id, error: 'media_path_outside_root' });
        continue;
      }
      try {
        await fs.unlink(item.file_path);
        filesUnlinked += 1;
      } catch (err: unknown) {
        const code = (err as { code?: string } | null)?.code;
        if (code !== 'ENOENT') {
          failedMediaIds.push(item.id);
          fileErrors.push({
            id: item.id,
            error: err instanceof Error ? err.message : 'unlink_failed',
          });
        }
      }
    }

    const recordingsRoot = resolveRecordingsRoot();
    for (const rec of expiredRecordings) {
      if (!rec.recording_path) continue;
      if (!isInsideRoot(rec.recording_path, recordingsRoot)) {
        failedCallIds.push(rec.id);
        fileErrors.push({ id: rec.id, error: 'recording_path_outside_root' });
        continue;
      }
      try {
        await fs.unlink(rec.recording_path);
        recordingsUnlinked += 1;
      } catch (err: unknown) {
        const code = (err as { code?: string } | null)?.code;
        if (code !== 'ENOENT') {
          failedCallIds.push(rec.id);
          fileErrors.push({
            id: rec.id,
            error: err instanceof Error ? err.message : 'unlink_failed',
          });
        }
      }
    }

    const purge = await runPrivacyRetentionPurgeRecord(asOfIso, failedMediaIds, failedCallIds);

    // The SQL purge anonymizes call_logs only; verbatim conversation text lives
    // in `messages` and must be redacted in the same pass.
    let messagesRedacted = 0;
    let messagesError: string | null = null;
    try {
      messagesRedacted = await purgeExpiredMessageContent(asOfIso);
    } catch (error: unknown) {
      messagesError = error instanceof Error ? error.message : 'message_redaction_failed';
    }

    return NextResponse.json({
      ok: true,
      ...purge,
      files_unlinked: filesUnlinked,
      recordings_unlinked: recordingsUnlinked,
      messages_redacted: messagesRedacted,
      ...(messagesError ? { messages_error: messagesError } : {}),
      file_errors: fileErrors,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Privacy retention purge failed';
    return jsonError(message, 500);
  }
}
