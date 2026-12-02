import { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

function initialsFrom(raw: string): string {
  const words = raw.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'CO';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function escapeXml(str: string): string {
  return str.replace(/[<>&'"]/g, (ch) => {
    switch (ch) {
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '&':
        return '&amp;';
      case "'":
        return '&apos;';
      default:
        return '&quot;';
    }
  });
}

/**
 * GET /api/pwa/icon?name=Jensen+VVS
 *
 * Returns a crisp, white-labeled SVG Home Screen icon with the contractor's
 * company initials for per-client PWA installation on iOS and Android.
 */
export async function GET(req: NextRequest): Promise<Response> {
  const url = new URL(req.url);
  const name = url.searchParams.get('name') ?? 'Business';
  const initials = escapeXml(initialsFrom(name));

  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">',
    '  <rect width="512" height="512" rx="112" fill="#09090b"/>',
    '  <rect x="24" y="24" width="464" height="464" rx="92" fill="none" stroke="#e4e4e7" stroke-opacity="0.35" stroke-width="8"/>',
    `  <text x="256" y="294" text-anchor="middle" font-family="system-ui, -apple-system, BlinkMacSystemFont, sans-serif" font-size="188" font-weight="700" letter-spacing="-4" fill="#f8fafc">${initials}</text>`,
    '</svg>',
  ].join('\n');

  return new Response(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    },
  });
}
