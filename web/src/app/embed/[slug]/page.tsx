import { normalizeLocale } from '@/lib/i18n/locale';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTenantBySlugRecord } from '@/lib/db/trusted-records';
import { verifyCustomerLinkToken } from '@/lib/identity/customer-linking';
import { accentSoft, embedThemeScript, normalizeEmbedAccent, normalizeEmbedTheme } from '@/lib/theme/embed-theme';
import { EmbedChatClient } from './EmbedChatClient';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const tenant = await getTenantBySlugRecord(slug.trim().toLowerCase()).catch(() => null);
  if (!tenant) return { title: 'Assistant unavailable' };
  const da = normalizeLocale(String(tenant.default_language), 'da') === 'da';
  return {
    title: { absolute: `${String(tenant.name)} — ${da ? 'AI-assistent' : 'AI Companion'}` },
    description: da ? 'Skriv til virksomhedens AI-assistent.' : 'Chat with the company’s AI assistant.',
    robots: { index: false, follow: false },
  };
}

export default async function EmbedWidgetPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{
    verify?: string | string[];
    theme?: string | string[];
    accent?: string | string[];
  }>;
}) {
  const [{ slug }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams ?? Promise.resolve<{ verify?: string | string[]; theme?: string | string[]; accent?: string | string[] }>({}),
  ]);
  const cleanSlug = slug.trim().toLowerCase();
  const tenant = await getTenantBySlugRecord(cleanSlug).catch(() => null);
  if (!tenant) notFound();

  const tenantId = String(tenant.id);
  const tenantName = String(tenant.name ?? 'Virksomheden');
  const isDanish = normalizeLocale(String(tenant.default_language), 'da') === 'da';

  const rawVerifyParam = Array.isArray(resolvedSearchParams?.verify)
    ? resolvedSearchParams.verify[0]
    : resolvedSearchParams?.verify;
  const rawVerify = typeof rawVerifyParam === 'string' ? rawVerifyParam.trim() : '';
  const verifiedPayload = rawVerify ? verifyCustomerLinkToken(rawVerify, tenantId) : null;

  // The launcher forwards its theme and accent so the iframe feels like the same
  // product. Both are optional and validated; junk falls back to the portal look.
  const embedTheme = normalizeEmbedTheme(resolvedSearchParams?.theme);
  const embedAccent = normalizeEmbedAccent(resolvedSearchParams?.accent);
  const themeScript = embedThemeScript(embedTheme, embedAccent);
  // Scope the same values to the embed surface as well: the shared ThemeProvider
  // re-applies the visitor's saved preference after hydration, and the local
  // class + custom properties keep the launcher's choice authoritative here.
  const surfaceStyle = {
    ...(embedTheme ? { colorScheme: embedTheme } : {}),
    ...(embedAccent
      ? { '--accent-primary': embedAccent, '--accent-soft': accentSoft(embedAccent, embedTheme) }
      : {}),
  } as React.CSSProperties;

  return (
    <main
      className={`h-dvh w-full overflow-hidden bg-[var(--bg)] text-[var(--text)]${embedTheme ? ` theme-${embedTheme}` : ''}`}
      style={surfaceStyle}
    >
      {themeScript ? <script dangerouslySetInnerHTML={{ __html: themeScript }} /> : null}
      <EmbedChatClient
        slug={cleanSlug}
        tenantName={tenantName}
        isDanish={isDanish}
        initialVerifyToken={verifiedPayload ? rawVerify : null}
        verifiedLinkInvalid={Boolean(rawVerify && !verifiedPayload)}
      />
    </main>
  );
}
