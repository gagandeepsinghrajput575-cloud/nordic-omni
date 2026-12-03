import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTenantBySlugRecord } from '@/lib/db/trusted-records';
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
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const cleanSlug = slug.trim().toLowerCase();
  const tenant = await getTenantBySlugRecord(cleanSlug).catch(() => null);
  if (!tenant) notFound();

  const tenantName = String(tenant.name ?? 'Virksomheden');
  const isDanish = !String(tenant.default_language ?? 'da').toLowerCase().startsWith('en');

  return (
    <main className="h-dvh w-full overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      <EmbedChatClient
        slug={cleanSlug}
        tenantName={tenantName}
        isDanish={isDanish}
      />
    </main>
  );
}
