import { NextRequest } from 'next/server';
import { getTenantBySlugRecord } from '@/lib/db/trusted-records';

export const dynamic = 'force-dynamic';

/**
 * GET /c/[slug]/manifest.webmanifest
 *
 * Serves a dynamic, per-client Web App Manifest so each contractor can install
 * their own company-named, full-screen standalone app on iPhone & Android from
 * a single multi-tenant Next.js deployment.
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const { slug } = await context.params;
  const tenant = await getTenantBySlugRecord(slug);

  const name = tenant ? String(tenant.name ?? slug) : 'Business App';
  const shortName = name.length > 14 ? name.slice(0, 14).trim() : name;
  const iconUrl = `/api/pwa/icon?name=${encodeURIComponent(name)}`;

  const manifest = {
    name,
    short_name: shortName,
    description: `${name} — AI Receptionist & Customer Operations`,
    start_url: `/c/${encodeURIComponent(slug)}`,
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#09090b',
    theme_color: '#09090b',
    icons: [
      {
        src: iconUrl,
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any maskable',
      },
    ],
  };

  return new Response(JSON.stringify(manifest, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
