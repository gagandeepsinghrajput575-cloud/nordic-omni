import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { AudioLines, MessagesSquare, ShieldCheck } from 'lucide-react';
import { getSession } from '@/lib/auth/session';
import { getTenantBySlugRecord } from '@/lib/db/trusted-records';
import { LoginForm } from '@/app/login/LoginForm';
import { ThemeSwitcher } from '@/components/theme/ThemeSwitcher';
import { LocaleSwitcher } from '@/components/i18n/LocaleSwitcher';
import { getServerLocale } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const tenant = await getTenantBySlugRecord(slug);
  const name = tenant ? String(tenant.name ?? slug) : 'Sign in';
  return {
    title: `${name} · Sign in`,
    manifest: `/c/${encodeURIComponent(slug)}/manifest.webmanifest`,
  };
}

function companyInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'CO';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export default async function ClientBrandedLoginPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const tenant = await getTenantBySlugRecord(slug);
  if (!tenant) notFound();

  const tenantId = String(tenant.id);
  const tenantName = String(tenant.name ?? slug);
  const tenantDefaultLocale = String(tenant.default_language ?? 'da-DK') === 'da-DK' ? 'da' : 'en';

  const session = await getSession();
  const isDemoWorkspace = String(tenant.workspace_type ?? '') === 'demo';
  if (session) {
    if (!session.isAgency && session.tenantIds.includes(tenantId)) {
      redirect('/portal');
    }
    if (session.isAgency) {
      // Demo workspaces open in the same read-only portal as the prospect demo
      // link, so no agency preview banner appears. Real clients keep preview.
      redirect(
        isDemoWorkspace
          ? `/api/demo/${encodeURIComponent(slug)}?next=/portal`
          : `/api/agency/preview-portal?tenantId=${tenantId}`,
      );
    }
  } else if (isDemoWorkspace) {
    redirect(`/api/demo/${encodeURIComponent(slug)}?next=/portal`);
  }

  const locale = await getServerLocale(tenantDefaultLocale);
  const isDanish = locale === 'da';
  const initials = companyInitials(tenantName);

  const highlights = isDanish
    ? [
        {
          icon: AudioLines,
          title: 'Din egen AI-receptionist',
          body: 'Svarer kunder på telefon og chat ud fra dine åbningstider og priser.',
        },
        {
          icon: MessagesSquare,
          title: 'Alle kundehenvendelser samlet',
          body: 'Følg nye leads, opkaldsoptagelser og tilbud direkte på din telefon eller computer.',
        },
        {
          icon: ShieldCheck,
          title: 'Fuld kontrol i din virksomhed',
          body: 'Opdatér priser, tider og upload prisark når som helst — live med det samme.',
        },
      ]
    : [
        {
          icon: AudioLines,
          title: 'Your dedicated AI receptionist',
          body: 'Answers calls and chats using your opening hours and pricing.',
        },
        {
          icon: MessagesSquare,
          title: 'Every customer inquiry in one place',
          body: 'Track leads, call recordings, and quotes from phone or desktop.',
        },
        {
          icon: ShieldCheck,
          title: 'Full control for your business',
          body: 'Update prices, hours, and upload price sheets anytime — synced live.',
        },
      ];

  return (
    <main className="auth-layout">
      <section className="auth-story" aria-label={tenantName}>
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] text-[13px] font-bold tracking-tight text-[var(--accent-primary)]">
            {initials}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[14px] font-semibold tracking-[-0.02em] text-[var(--text)]">
              {tenantName}
            </p>
            <p className="truncate text-[11px] text-[var(--text-muted)]">
              {isDanish ? 'Virksomhedsapp' : 'Business App'}
            </p>
          </div>
        </div>

        <div className="max-w-[470px] py-12">
          <p className="mb-4 inline-flex items-center rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 py-1 text-[11px] font-medium tracking-[0.02em] text-[var(--accent-primary)]">
            {isDanish ? 'Privat virksomhedsportal' : 'Private business portal'}
          </p>
          <h2 className="text-[clamp(30px,3.2vw,44px)] font-semibold leading-[1.08] tracking-[-0.045em]">
            {tenantName}
          </h2>
          <p className="mt-4 max-w-[390px] text-[15px] leading-7 text-[var(--text-secondary)]">
            {isDanish
              ? 'Log ind i dit eget arbejdsrum for at se nye henvendelser, opkald, beskeder og priser.'
              : 'Sign in to your private workspace to manage customer leads, calls, messages, and pricing.'}
          </p>
          <ul className="mt-10 space-y-5">
            {highlights.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex items-start gap-3.5">
                <Icon size={18} strokeWidth={1.6} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden />
                <div>
                  <p className="text-[13px] font-medium">{title}</p>
                  <p className="mt-1 text-[12px] text-[var(--text-muted)]">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-[12px] text-[var(--text-muted)]">
          {tenantName} · {isDanish ? 'Sikker adgang' : 'Secure workspace'}
        </p>
      </section>

      <section className="auth-form-side" aria-label={isDanish ? 'Log ind' : 'Sign in'}>
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 lg:hidden">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] text-[12px] font-bold text-[var(--accent-primary)]">
              {initials}
            </span>
            <span className="truncate text-[13px] font-semibold">{tenantName}</span>
          </div>
          <span className="hidden text-[12px] text-[var(--text-muted)] lg:inline">
            {isDanish ? 'Kun for medarbejdere i ' : 'Private sign-in for '}
            {tenantName}
          </span>
          <div className="flex items-center gap-2">
            <LocaleSwitcher />
            <ThemeSwitcher />
          </div>
        </div>

        <div className="auth-form-wrap">
          <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.045em]">
            {isDanish ? `Log ind hos ${tenantName}` : `Sign in to ${tenantName}`}
          </h1>
          <p className="mb-8 mt-2 text-[14px] leading-6 text-[var(--text-muted)]">
            {isDanish
              ? 'Brug din e-mail og adgangskode for at åbne din virksomheds app.'
              : 'Use your email and password to open your company app.'}
          </p>
          <LoginForm redirectTo="/portal" tenantSlug={slug} />
        </div>

        <p className="text-center text-[11px] text-[var(--text-muted)]">
          {tenantName} · {isDanish ? 'Krypteret forbindelse' : 'Encrypted workspace'}
        </p>
      </section>
    </main>
  );
}
