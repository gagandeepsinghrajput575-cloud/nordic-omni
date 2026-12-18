import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** @type {import('next').NextConfig} */
const projectRoot = path.dirname(fileURLToPath(import.meta.url));

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(), microphone=(self)' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
];
const frameDeny = [{ key: 'X-Frame-Options', value: 'DENY' }];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  outputFileTracingRoot: projectRoot,
  outputFileTracingIncludes: {
    '/api/showcases/owner-assistant': ['./src/lib/showcase/owner-assistant-playbook.md', './src/lib/showcase/kb/scalix-sales-kb.md'],
    '/api/portal/chat': ['./src/lib/showcase/kb/scalix-sales-kb.md'],
  },
  allowedDevOrigins: ['*.e2b.app'],
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Already-pasted widget snippets carry a version query, but keep the
      // bare URL revalidating so an old snippet picks up a new widget quickly.
      { source: '/widget.js', headers: [{ key: 'Cache-Control', value: 'public, max-age=300, must-revalidate' }] },
      // The public call widget must be embeddable on client websites; the
      // authenticated consoles and sign-in stay clickjacking-protected.
      ...(process.env.NODE_ENV === 'production' ? [
        { source: '/agency/:path*', headers: frameDeny },
        { source: '/portal/:path*', headers: frameDeny },
        { source: '/login', headers: frameDeny },
        { source: '/no-access', headers: frameDeny },
      ] : []),
    ];
  },
};

export default function config(phase) {
  return {
    ...nextConfig,
    devIndicators: false,
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
  };
}
