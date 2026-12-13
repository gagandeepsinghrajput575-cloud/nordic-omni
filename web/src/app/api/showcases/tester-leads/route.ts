import { getProspectSessionByTokenRecord } from '@/lib/db/trusted-records';
import { listTesterLeads, startTesterLead } from '@/lib/showcase/tester-leads';
import { FixedWindowRateLimiter } from '@/lib/livekit/policy';

const limiter = new FixedWindowRateLimiter(120, 60_000);

async function handle(request: Request, create: boolean) {
  const token = request.headers.get('x-prospect-token')?.trim() ?? '';
  const slug = new URL(request.url).searchParams.get('slug') ?? '';
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const headers = { 'Cache-Control': 'no-store' };
  if (!limiter.allow(ip)) return Response.json({ error: 'Try again shortly.' }, { status: 429, headers });
  if (!token || !slug) return Response.json({ error: 'Missing demo session.' }, { status: 401, headers });
  try {
    const lookup = await getProspectSessionByTokenRecord(token, slug);
    if (lookup.status !== 'ok') return Response.json({ error: 'Demo session unavailable.' }, { status: 404, headers });
    if (create && !await startTesterLead(lookup.session.id)) {
      return Response.json({ error: 'This demo has reached its Tester Lead limit.' }, { status: 409, headers });
    }
    return Response.json({ leads: await listTesterLeads(lookup.session.id) }, { headers });
  } catch {
    return Response.json({ error: 'Tester Leads are unavailable.' }, { status: 503, headers });
  }
}

export const GET = (request: Request) => handle(request, false);
export const POST = (request: Request) => handle(request, true);
