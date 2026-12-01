import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { apiRequireAgency } from '@/lib/auth/guard';
import { jsonError, readJson } from '@/lib/api-utils';
import { runAgencyCommand } from '@/lib/agency/command-engine';

export const dynamic = 'force-dynamic';

const AgencyCommandSchema = z.object({
  command: z.string().trim().min(1, 'Enter a command').max(600, 'Command is too long'),
  confirmed: z.boolean().optional().default(false),
});

/**
 * POST /api/agency/command
 *
 * Strictly agency-staff endpoint backed by Postgres RLS (`withUser`).
 * Enables zero-click client provisioning, reception mode switching, feature flags,
 * knowledge/broadcast updates, live cross-tenant KPIs, and instant demo links.
 */
export async function POST(request: Request): Promise<Response> {
  const session = await apiRequireAgency();
  if (!session) {
    return jsonError('Forbidden: agency operator privileges required', 403);
  }

  const body = await readJson(request);
  const parsed = AgencyCommandSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Invalid command payload', 422);
  }

  try {
    const result = await runAgencyCommand(
      session.userId,
      parsed.data.command,
      parsed.data.confirmed,
    );
    if (result.ok && result.action.startsWith('tenant.')) {
      revalidatePath('/agency');
      revalidatePath('/agency/clients');
    }
    return Response.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Command execution failed';
    return jsonError(message, 500);
  }
}
