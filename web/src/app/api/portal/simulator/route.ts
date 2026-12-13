import { z } from 'zod';
import { apiRequireTenant } from '@/lib/auth/guard';
import { jsonError, readJson } from '@/lib/api-utils';
import { getTenantFacts } from '@/lib/db/queries';
import { analyzeSimulation } from '@/lib/portal/simulator';

export const dynamic = 'force-dynamic';

const SimulatorRequestSchema = z.object({
  tenantId: z.string().uuid(),
  messages: z.array(z.string().trim().min(1).max(1000)).min(1).max(12),
  catalogItemId: z.string().trim().max(120).nullable().optional(),
});

/**
 * Read-only owner simulator. It loads the tenant through RLS, runs the pure
 * decision layer, and never writes a contact, estimate, visit or message.
 */
export async function POST(request: Request): Promise<Response> {
  const parsed = SimulatorRequestSchema.safeParse(await readJson(request));
  if (!parsed.success) return jsonError('Invalid simulation request.', 400);

  const session = await apiRequireTenant(parsed.data.tenantId);
  if (!session) return jsonError('Forbidden', 403);

  const tenant = await getTenantFacts(session.userId, parsed.data.tenantId);
  if (!tenant) return jsonError('Workspace not found', 404);

  const analyses = analyzeSimulation(parsed.data.messages, {
    catalog: tenant.pricing_catalog,
    selectedCatalogItemId: parsed.data.catalogItemId ?? null,
    defaultLanguage: String(tenant.default_language ?? 'da').toLowerCase().startsWith('en') ? 'en' : 'da',
  });

  return Response.json({
    ok: true,
    analyses,
    catalog: tenant.pricing_catalog.map((item) => ({ id: item.id, service: item.service })),
  });
}
