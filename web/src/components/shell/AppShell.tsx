'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Menu, X, LayoutDashboard, Users, Settings, Building2, MessagesSquare, Phone, BookOpen, Webhook, ChevronRight, Bot, type LucideIcon } from 'lucide-react';
import { cn } from '@/components/ui/core';
import { BrandLockup, BrandMark } from '@/components/ui/BrandMark';
import { ThemeSwitcher } from '@/components/theme/ThemeSwitcher';
import { LocaleSwitcher } from '@/components/i18n/LocaleSwitcher';
import { useLocale } from '@/lib/i18n/LocaleContext';
import { buttonClass } from '@/components/ui/form';
import { useFocusTrap } from '@/components/ui/overlay';
import { SPRING, pageIn, pageRest } from '@/lib/motion/springs';
import { LogoutButton } from './LogoutButton';

const ICONS = { dashboard: LayoutDashboard, users: Users, settings: Settings, building: Building2, phone: Phone, knowledge: BookOpen, webhook: Webhook, messages: MessagesSquare, bot: Bot } satisfies Record<string, LucideIcon>;
export type IconKey = keyof typeof ICONS;
export interface NavItem { href: string; label: string; icon: IconKey; exact?: boolean }

/** The spring the nav tile travels on: the shared vocabulary, not a local copy. */
const NAV_SPRING = SPRING;

function clientInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'CO';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function AppShell({ nav, brandEyebrow, brandName, brandHref, footer, toolbar, accountEmail, whiteLabel = false, preview = false, activeHref, banner, children }: {
  nav: NavItem[]; brandEyebrow: string; brandName: string; brandHref: string;
  footer?: ReactNode; toolbar?: ReactNode; accountEmail?: string; whiteLabel?: boolean; preview?: boolean; activeHref?: string; banner?: ReactNode; children: ReactNode;
}) {
  const pathname = usePathname();
  const reduceMotion = useReducedMotion();
  const { dict } = useLocale();
  const [open, setOpen] = useState(false);
  const drawerRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useFocusTrap(drawerRef, open, close);

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const changed = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener('change', changed);
    return () => desktop.removeEventListener('change', changed);
  }, []);

  const isActive = (item: NavItem) => activeHref ? item.href === activeHref : item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
  const current = [...nav].reverse().find(isActive);
  const isAgencyShell = brandHref === '/agency';

  const navigation = (scope: string) => (
    <nav aria-label={`${brandEyebrow} navigation`} className="flex flex-col gap-1 px-3">
      {nav.map((item) => {
        const active = isActive(item);
        const Icon = ICONS[item.icon];
        return (
          <Link key={item.href} href={item.href} onClick={close} aria-current={active ? 'page' : undefined} className="el-nav-link">
            {/* One shared tile glides between rows instead of a per-row slab. */}
            {active ? (
              <motion.span
                layoutId={`nav-tile-${scope}`}
                className="el-nav-tile"
                transition={reduceMotion ? { duration: 0 } : NAV_SPRING}
                aria-hidden
              />
            ) : null}
            <Icon size={16} strokeWidth={1.5} className="relative z-10 shrink-0" aria-hidden />
            <span className="relative z-10 truncate">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );

  const initials = clientInitials(brandName);
  const sidebarContent = (scope: string) => (
    <>
      {whiteLabel ? (
        <Link href={brandHref} onClick={close} className="flex h-16 items-center gap-3 px-4" aria-label={`${brandName} home`}>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] text-[12px] font-medium text-[var(--text)]" aria-hidden>
            {initials}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-medium text-[var(--text)]" title={brandName}>{brandName}</span>
            <span className="block truncate text-[12px] text-[var(--muted)]">{brandEyebrow}</span>
          </span>
        </Link>
      ) : (
        <>
          <Link href={brandHref} onClick={close} className="flex h-16 items-center px-4" aria-label="Nordic Omni home">
            <BrandLockup eyebrow={dict.shell.brandTagline} />
          </Link>
          <div className="mx-3 mb-6 rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] px-3 py-2">
            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-[var(--muted)]"><BrandMark size={12} />{brandEyebrow}</div>
            <p className="truncate text-[13px] font-medium text-[var(--text)]" title={brandName}>{brandName}</p>
          </div>
        </>
      )}
      <p className="mb-2 px-4 text-[12px] font-medium text-[var(--muted)]">{isAgencyShell ? dict.shell.management : dict.shell.workspace}</p>
      <div className="min-h-0 flex-1 overflow-y-auto pb-6">{navigation(scope)}</div>
      <div className="border-t border-[var(--line)] px-4 py-4">
        {scope === 'mobile' ? <div className="mb-3"><ThemeSwitcher /></div> : null}
        {footer ? <div className="mb-4">{footer}</div> : null}
        {accountEmail ? <p className="mb-2 truncate text-[11px] text-[var(--muted)]" title={accountEmail}>{accountEmail}</p> : null}
        {!preview ? <LogoutButton /> : null}
      </div>
    </>
  );

  return (
    <div className="el-canvas app-shell-el min-h-dvh">
      <a href="#main-content" className="skip-link">{dict.shell.skipToContent}</a>
      <div className="flex min-h-dvh">
        <aside className="el-sidebar sticky top-0 hidden h-dvh w-[var(--sidebar-width)] shrink-0 lg:flex lg:flex-col">
          {sidebarContent('desktop')}
        </aside>
        <div className="min-w-0 flex-1">
          {banner ?? null}
          <header className="el-header sticky top-0 z-30 flex items-center justify-between gap-2 px-3 py-2.5 lg:hidden">
            <Link href={brandHref} aria-label={`${brandName} overview`} className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
              {whiteLabel ? (
                <>
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] text-[11px] font-bold text-[var(--accent-primary)]" aria-hidden>{initials}</span>
                  <span className="truncate text-[13px] font-semibold text-[var(--el-ink)]">{brandName}</span>
                </>
              ) : (
                <BrandLockup eyebrow={brandEyebrow} name={brandName} compact />
              )}
            </Link>
            <div className="flex shrink-0 items-center gap-1.5">
              <LocaleSwitcher />
              <button ref={menuRef} type="button" onClick={() => setOpen(true)} aria-label={dict.shell.openNav} aria-expanded={open} className={buttonClass('secondary', 'sm', 'icon-button shrink-0')}><Menu size={18} /></button>
            </div>
          </header>

          {/* Quiet flat architectural top bar. */}
          <div className={preview ? "sticky top-[52px] z-20 lg:top-0" : "sticky top-0 z-20 hidden lg:block"}>
            <div className="el-header flex h-14 min-w-0 items-center justify-between gap-4 overflow-hidden border-b border-[var(--line)] px-6">
              <div className={preview ? "hidden min-w-0 items-center gap-2 text-[12px] lg:flex" : "flex min-w-0 items-center gap-2 text-[12px]"}>
                <span className="truncate text-[var(--muted)]">{brandName}</span>
                <ChevronRight size={14} strokeWidth={1.5} className="shrink-0 text-[var(--muted)]" aria-hidden />
                <span className="shrink-0 font-medium text-[var(--text)]">{current?.label ?? brandEyebrow}</span>
              </div>
              <div className="flex min-w-0 shrink items-center gap-2 overflow-x-auto">{toolbar}<div className={preview ? "hidden items-center gap-2 lg:flex" : "flex items-center gap-2"}><LocaleSwitcher /><ThemeSwitcher /></div></div>
            </div>
          </div>

          {/*
            Route transition: the stage springs up 8px into place on every
            navigation. Keyed on the pathname so it replays, and collapsed to
            opacity-only under reduced motion so nothing travels.
          */}
          <div className="mx-auto flex max-w-[1440px] flex-col xl:flex-row-reverse">
            <div id="portal-guide-dock" className="min-w-0 px-4 pt-4 empty:hidden sm:px-6 xl:w-[310px] xl:shrink-0 xl:pl-0 xl:pr-6 xl:pt-7" />
            <motion.main
              key={pathname}
              id="main-content"
              tabIndex={-1}
              initial={pageIn(reduceMotion)}
              animate={pageRest(reduceMotion)}
              className="mx-auto min-w-0 flex-1 w-full max-w-[1440px] px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-7"
            >
              {children}
            </motion.main>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {open ? (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.button type="button" tabIndex={-1} aria-label={dict.shell.closeNav} className="absolute inset-0 bg-[var(--overlay)]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduceMotion ? 0 : 0.18 }} onClick={close} />
            <motion.aside ref={drawerRef} role="dialog" aria-modal="true" aria-label="Workspace navigation" tabIndex={-1} className="el-sidebar absolute inset-y-0 left-0 flex w-[min(320px,88vw)] flex-col shadow-2xl" initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }} transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 34 }}>
              <button type="button" onClick={close} aria-label={dict.shell.closeNav} className={cn(buttonClass('ghost', 'sm', 'icon-button'), 'absolute right-3 top-5')}><X size={18} /></button>
              {sidebarContent('mobile')}
            </motion.aside>
          </div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
