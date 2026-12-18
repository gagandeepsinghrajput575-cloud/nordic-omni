import { cookies, headers } from 'next/headers';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getTenantFacts } from '@/lib/db/queries';
import { LOCALE_COOKIE, normalizeLocale, type AppLocale } from './locale';

/**
 * Resolves the locale (and tenant name) for portal page metadata so route
 * titles follow the tenant's language instead of always being English.
 */
export async function getPortalMetadataContext(): Promise<{
  locale: AppLocale;
  tenantName: string | null;
}> {
  try {
    const session = await requireUser();
    const { tenantId } = await resolvePortalTenant(session);
    const tenant = await getTenantFacts(session.userId, tenantId);
    const locale = await getServerLocale(tenant?.default_language === 'da-DK' ? 'da' : 'en');
    return { locale, tenantName: tenant?.name ?? null };
  } catch {
    return { locale: await getServerLocale(), tenantName: null };
  }
}

export async function getServerLocale(fallback: AppLocale = 'en'): Promise<AppLocale> {
  if (process.env.FORCE_TEST_LOCALE === 'en') return 'en';
  if (process.env.FORCE_TEST_LOCALE === 'da') return 'da';
  try {
    const jar = await cookies();
    const showcase = (await headers()).get('x-omni-public-page')?.match(/^showcase\/([a-z0-9_-]+)$/i);
    const raw = jar.get(showcase ? LOCALE_COOKIE + '_showcase_' + showcase[1].toLowerCase() : LOCALE_COOKIE)?.value;
    return normalizeLocale(raw, fallback);
  } catch {
    return fallback;
  }
}
