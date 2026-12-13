import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTenantBySlugRecord } from '@/lib/db/trusted-records';
import { verifyCustomerLinkToken } from '@/lib/identity/customer-linking';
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
  return {
    title: `${String(tenant.name)} — AI Companion`,
    robots: { index: false, follow: false },
  };
}

export default async function EmbedWidgetPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ verify?: string | string[] }>;
}) {
  const [{ slug }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams ?? Promise.resolve<{ verify?: string | string[] }>({}),
  ]);
  const cleanSlug = slug.trim().toLowerCase();
  const tenant = await getTenantBySlugRecord(cleanSlug).catch(() => null);
  if (!tenant) notFound();

  const tenantId = String(tenant.id);
  const tenantName = String(tenant.name ?? 'Virksomheden');
  const isDanish = !String(tenant.default_language ?? 'da').toLowerCase().startsWith('en');

  const rawVerifyParam = Array.isArray(resolvedSearchParams?.verify)
    ? resolvedSearchParams.verify[0]
    : resolvedSearchParams?.verify;
  const rawVerify = typeof rawVerifyParam === 'string' ? rawVerifyParam.trim() : '';
  const verifiedPayload = rawVerify ? verifyCustomerLinkToken(rawVerify, tenantId) : null;

  return (
    <main className="h-dvh w-full overflow-hidden bg-[var(--bg)] text-[var(--text)]">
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
