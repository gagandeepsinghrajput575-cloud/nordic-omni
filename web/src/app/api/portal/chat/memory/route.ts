import { z } from 'zod';
import { apiRequireTenant } from '@/lib/auth/guard';
import { jsonError, readJson } from '@/lib/api-utils';
import { getContactTenantIdRecord } from '@/lib/db/trusted-records';
import { getServerLocale } from '@/lib/i18n/server';
import { extractAndSaveThreadMemory, listOwnerMemory } from '@/lib/copilot/memory';

export const dynamic = 'force-dynamic';

const SaveMemorySchema = z.object({
  tenantId: z.string().uuid(),
  threadId: z.string().trim().min(1).max(64).optional().nullable(),
  contactId: z.string().uuid().optional().nullable(),
});

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const requested = url.searchParams.get('tenantId') ?? '';
  const session = await apiRequireTenant(requested);
  if (!session) return jsonError('Adgang nægtet', 403);

  const tenantId = requested || session.tenantIds[0];
  if (!tenantId) return jsonError('Ingen arbejdsrum i sessionen', 403);

  const items = await listOwnerMemory(session.userId, tenantId, 30).catch(() => []);
  return Response.json({ memories: items }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request);
  const requested = typeof body.tenantId === 'string' ? body.tenantId : '';
  const session = await apiRequireTenant(requested);
  if (!session) return jsonError('Adgang nægtet', 403);

  const parsed = SaveMemorySchema.safeParse(body);
  if (!parsed.success) return jsonError('Ugyldig forespørgsel', 400);

  const tenantId = parsed.data.tenantId;
  const contactId = parsed.data.contactId ?? null;
  if (contactId && (await getContactTenantIdRecord(contactId)) !== tenantId) {
    return jsonError('Kontakt ikke fundet', 404);
  }

  const threadId =
    parsed.data.threadId === 'legacy' ||
    (parsed.data.threadId && z.string().uuid().safeParse(parsed.data.threadId).success)
      ? parsed.data.threadId
      : null;

  const danish = (await getServerLocale('da')) === 'da';
  const savedCount = await extractAndSaveThreadMemory(session.userId, tenantId, {
    threadId,
    contactId,
    danish,
  }).catch(() => 0);

  return Response.json({ ok: true, savedCount });
}
