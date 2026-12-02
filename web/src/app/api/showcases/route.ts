import { NextResponse } from 'next/server';
import { readJson, readString } from '@/lib/api-utils';

export const dynamic = 'force-dynamic';

/** Lightweight showcase telemetry endpoint so view/conversation beacons never 404. */
export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request).catch(() => ({}));
  const action = readString(body, 'action', 'view');
  const slug = readString(body, 'slug', '');
  return NextResponse.json({ ok: true, action, slug });
}
