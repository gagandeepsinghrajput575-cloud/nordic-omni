'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Menu,
  X,
  LayoutDashboard,
  Users,
  Settings,
  Building2,
  MessagesSquare,
  Phone,
  BookOpen,
  Webhook,
  ChevronRight,
  Bot,
  PanelLeftClose,
  PanelLeftOpen,
  FileText,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/components/ui/core';
import { BrandLockup, BrandMark } from '@/components/ui/BrandMark';
import { ThemeSwitcher } from '@/components/theme/ThemeSwitcher';
import { LocaleSwitcher } from '@/components/i18n/LocaleSwitcher';
import { useLocale } from '@/lib/i18n/LocaleContext';
import { clearTranslationCache } from '@/lib/i18n/translation-cache';
import { buttonClass } from '@/components/ui/form';
import { useFocusTrap } from '@/components/ui/overlay';
import { SPRING, pageRest } from '@/lib/motion/springs';
import { LogoutButton } from './LogoutButton';

const ICONS = {
  dashboard: LayoutDashboard,
  users: Users,
  settings: Settings,
  building: Building2,
  phone: Phone,
  knowledge: BookOpen,
  webhook: Webhook,
  messages: MessagesSquare,
  bot: Bot,
  quotes: FileText,
} satisfies Record<string, LucideIcon>;
export type IconKey = keyof typeof ICONS;
export interface NavItem {
  href: string;
  label: string;
  icon: IconKey;
  exact?: boolean;
}

const NAV_SPRING = SPRING;
const SIDEBAR_STORAGE_KEY = 'nordic_sidebar_collapsed';

function clientInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'CO';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function AppShell({
  nav,
  brandEyebrow,
  brandName,
  brandHref,
  footer,
  toolbar,
  accountEmail,
  whiteLabel = false,
  preview = false,
  canSignOut = true,
  showThemeControls = true,
  activeHref,
  banner,
  phoneTabs,
  children,
}: {
  nav: NavItem[];
  brandEyebrow: string;
  brandName: string;
  brandHref: string;
  footer?: ReactNode;
  toolbar?: ReactNode;
  accountEmail?: string;
  whiteLabel?: boolean;
  preview?: boolean;
  canSignOut?: boolean;
  showThemeControls?: boolean;
  activeHref?: string;
  banner?: ReactNode;
  phoneTabs?: NavItem[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const reduceMotion = useReducedMotion();
  const { dict, locale } = useLocale();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const drawerRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const workspaceScopeRef = useRef<string>(`${brandHref}|${brandName}|${accountEmail ?? ''}`);
  // Release the drawer (and its scroll lock) when the guide or AI dock takes over the screen.
  useEffect(() => {
    const onGuide = () => setOpen(false);
    window.addEventListener('nordic:open-portal-guide', onGuide);
    return () => window.removeEventListener('nordic:open-portal-guide', onGuide);
  }, []);

  const close = useCallback(() => setOpen(false), []);
  useFocusTrap(drawerRef, open, close);

  // useFocusTrap owns overflow. Only pin the body for iOS here so cleanup
  // cannot restore the trap’s hidden value after the drawer closes.
  useEffect(() => {
    if (!open) return;
    const { position, top, width } = document.body.style;
    const scrollY = window.scrollY;
    document.body.style.position = 'fixed';
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = '100%';
    return () => {
      document.body.style.position = position;
      document.body.style.top = top;
      document.body.style.width = width;
      window.scrollTo(0, scrollY);
    };
  }, [open]);

  // Purge volatile translated lead text when switching workspace or signed-in account.
  useEffect(() => {
    const nextScope = `${brandHref}|${brandName}|${accountEmail ?? ''}`;
    if (workspaceScopeRef.current !== nextScope) {
      workspaceScopeRef.current = nextScope;
      clearTranslationCache();
    }
  }, [brandHref, brandName, accountEmail]);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1') {
        setCollapsed(true);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage access errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const changed = () => {
      if (desktop.matches) setOpen(false);
    };
    desktop.addEventListener('change', changed);
    return () => desktop.removeEventListener('change', changed);
  }, []);

  // Keep prospect demos on the calm neutral ramp only when theme controls are explicitly disabled.
  useEffect(() => {
    if (!preview || showThemeControls) return;
    const root = document.documentElement;
    const previousPalette = root.getAttribute('data-palette');
    if (previousPalette) root.removeAttribute('data-palette');
    return () => {
      if (previousPalette) root.setAttribute('data-palette', previousPalette);
    };
  }, [preview, showThemeControls]);

  const isActive = (item: NavItem) =>
    activeHref
      ? item.href === activeHref
      : item.exact
        ? pathname === item.href
        : pathname === item.href || pathname.startsWith(`${item.href}/`);
  const current = [...nav].reverse().find(isActive);
  const isAgencyShell = brandHref === '/agency';

  const matchesPhoneTab = (item: NavItem) => {
    const [path, query] = item.href.split('?');
    const onPath = item.exact ? pathname === path : pathname === path || pathname.startsWith(`${path}/`);
    if (!onPath) return false;
    if (!query) return true;
    const wanted = new URLSearchParams(query);
    for (const [key, value] of wanted) {
      if (searchParams.get(key) !== value) return false;
    }
    return true;
  };
  // A tab with a query filter is more specific, so it wins over the bare path.
  const activePhoneTab = phoneTabs
    ? [...phoneTabs]
        .sort((a, b) => (b.href.split('?')[1]?.length ?? 0) - (a.href.split('?')[1]?.length ?? 0))
        .find(matchesPhoneTab)
    : undefined;
  const showPhoneTabs = Boolean(phoneTabs?.length);
  const moreActive = showPhoneTabs && !activePhoneTab;

  const navigation = (scope: string) => (
    <nav aria-label={`${brandEyebrow} navigation`} className="flex flex-col gap-1 px-3">
      {nav.map((item) => {
        const active = isActive(item);
        const Icon = ICONS[item.icon];
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={close}
            aria-current={active ? 'page' : undefined}
            className="el-nav-link"
          >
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
  const sidebarContent = (scope: 'desktop' | 'mobile') => (
    <>
      {whiteLabel ? (
        <div className="flex h-16 items-center justify-between gap-2 px-3">
          <Link
            href={brandHref}
            onClick={close}
            className="flex min-w-0 flex-1 items-center gap-3 px-1"
            aria-label={`${brandName} ${locale === 'da' ? 'startside' : 'home'}`}
          >
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] text-[12px] font-medium text-[var(--text)]"
              aria-hidden
            >
              {initials}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[14px] font-medium text-[var(--text)]" title={brandName}>
                {brandName}
              </span>
              <span className="block truncate text-[12px] text-[var(--muted)]">{brandEyebrow}</span>
            </span>
          </Link>
          {scope === 'desktop' ? (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={locale === 'da' ? 'Skjul sidepanel' : 'Hide sidebar'}
              title={locale === 'da' ? 'Skjul sidepanel' : 'Hide sidebar'}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text)]"
            >
              <PanelLeftClose size={16} strokeWidth={1.5} aria-hidden />
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="flex h-16 items-center justify-between gap-2 px-3">
            <Link href={brandHref} onClick={close} className="flex min-w-0 flex-1 items-center px-1" aria-label={locale === 'da' ? 'Nordic Omni startside' : 'Nordic Omni home'}>
              <BrandLockup eyebrow={dict.shell.brandTagline} />
            </Link>
            {scope === 'desktop' ? (
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-label={locale === 'da' ? 'Skjul sidepanel' : 'Hide sidebar'}
                title={locale === 'da' ? 'Skjul sidepanel' : 'Hide sidebar'}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text)]"
              >
                <PanelLeftClose size={16} strokeWidth={1.5} aria-hidden />
              </button>
            ) : null}
          </div>
          <div className="mx-3 mb-6 rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] px-3 py-2">
            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-[var(--muted)]">
              <BrandMark size={12} />
              {brandEyebrow}
            </div>
            <p className="truncate text-[13px] font-medium text-[var(--text)]" title={brandName}>
              {brandName}
            </p>
          </div>
        </>
      )}
      <p className="mb-2 px-4 text-[12px] font-medium text-[var(--muted)]">
        {isAgencyShell ? dict.shell.management : dict.shell.workspace}
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
        {navigation(scope)}
        {scope === 'mobile' && toolbar ? (
          <div className="mobile-toolbar mt-4 border-t border-[var(--line)] px-4 pt-4">{toolbar}</div>
        ) : null}
      </div>
      <div className="border-t border-[var(--line)] px-4 py-4">
        {showThemeControls ? (
          <div className="mb-3">
            <ThemeSwitcher layout="sidebar" />
          </div>
        ) : null}
        {footer ? <div className="mb-4">{footer}</div> : null}
        {accountEmail ? (
          <p className="mb-2 truncate text-[11px] text-[var(--muted)]" title={accountEmail}>
            {accountEmail}
          </p>
        ) : null}
        {!preview && canSignOut !== false ? <LogoutButton /> : null}
      </div>
    </>
  );

  return (
    <div className="el-canvas app-shell-el min-h-dvh">
      <a href="#main-content" className="skip-link">
        {dict.shell.skipToContent}
      </a>
      <div className="flex min-h-dvh">
        <aside
          aria-hidden={collapsed} inert={collapsed}
          className={cn(
            'el-sidebar sticky top-0 hidden h-dvh shrink-0 overflow-hidden lg:flex lg:flex-col',
            reduceMotion ? '' : 'transition-[width,opacity] duration-200 ease-out',
            collapsed ? 'pointer-events-none w-0 border-r-0 opacity-0' : 'w-[var(--sidebar-width)] opacity-100',
          )}
        >
          <div className="flex h-full w-[var(--sidebar-width)] flex-col">{sidebarContent('desktop')}</div>
        </aside>
        <div className="min-w-0 flex-1" inert={open}>
          {banner ?? null}

          {/* Single compact mobile header (no stacked double sticky bar on 375px). */}
          <header className="el-header sticky top-0 z-30 flex min-h-14 items-center justify-between gap-2 px-3 py-2 lg:hidden">
            <Link
              href={brandHref}
              aria-label={`${brandName} ${locale === 'da' ? 'overblik' : 'overview'}`}
              className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden"
            >
              {whiteLabel ? (
                <>
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] text-[11px] font-medium text-[var(--text)]"
                    aria-hidden
                  >
                    {initials}
                  </span>
                  <span className="truncate text-[13px] font-medium text-[var(--text)]">{brandName}</span>
                </>
              ) : (
                <BrandLockup eyebrow={brandEyebrow} name={brandName} compact />
              )}
            </Link>
            <div className="flex shrink-0 items-center gap-1.5">
              <LocaleSwitcher />
              <button
                ref={menuRef}
                type="button"
                onClick={() => setOpen(true)}
                aria-label={dict.shell.openNav}
                aria-expanded={open}
                className={`${buttonClass('secondary', 'sm', 'icon-button shrink-0')} !min-h-[44px] !min-w-[44px]`}
              >
                <Menu size={18} strokeWidth={1.5} />
              </button>
            </div>
          </header>

          {/* Quiet flat desktop top bar. */}
          <div className="sticky top-0 z-20 hidden lg:block">
            <div className="el-header flex h-14 min-w-0 items-center justify-between gap-4 overflow-hidden border-b border-[var(--line)] px-6">
              <div className="flex min-w-0 items-center gap-2 text-[12px]">
                {collapsed ? (
                  <button
                    type="button"
                    onClick={toggleCollapsed}
                    aria-label={locale === 'da' ? 'Vis sidepanel' : 'Show sidebar'}
                    title={locale === 'da' ? 'Vis sidepanel' : 'Show sidebar'}
                    className="mr-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--panel)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-control)] hover:text-[var(--text)]"
                  >
                    <PanelLeftOpen size={16} strokeWidth={1.5} aria-hidden />
                  </button>
                ) : null}
                <span className="truncate text-[var(--muted)]">{brandName}</span>
                <ChevronRight size={14} strokeWidth={1.5} className="shrink-0 text-[var(--muted)]" aria-hidden />
                <span className="shrink-0 font-medium text-[var(--text)]">{current?.label ?? brandEyebrow}</span>
              </div>
              <div className="flex min-w-0 shrink items-center gap-2">
                {toolbar}
                <LocaleSwitcher />
              </div>
            </div>
          </div>

          <div className="mx-auto flex max-w-[1440px] flex-col xl:flex-row-reverse">
            <div
              id="portal-guide-dock"
              className="min-w-0 px-4 pt-4 empty:hidden sm:px-6 xl:w-[310px] xl:shrink-0 xl:pl-0 xl:pr-6 xl:pt-7"
            />
            <motion.main
              key={pathname}
              id="main-content"
              tabIndex={-1}
              initial={false}
              animate={pageRest(reduceMotion)}
              className={cn(
                'mx-auto min-w-0 w-full max-w-[1440px] flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8',
                showPhoneTabs && 'pb-24 lg:pb-0',
              )}
            >
              {children}
            </motion.main>
          </div>
        </div>
      </div>

      {showPhoneTabs ? (
        <nav
          aria-label={locale === 'da' ? 'Hurtig navigation' : 'Quick navigation'}
          inert={open}
          className="phone-tabbar fixed inset-x-0 bottom-0 z-40 border-t border-[var(--line)] bg-[var(--panel)] pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          <div
            className="grid"
            style={{ gridTemplateColumns: `repeat(${(phoneTabs?.length ?? 0) + 1}, minmax(0, 1fr))` }}
          >
            {(phoneTabs ?? []).map((item) => {
              const active = activePhoneTab?.href === item.href;
              const Icon = ICONS[item.icon];
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className="relative flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-[10.5px] font-medium"
                >
                  {active ? (
                    <motion.span
                      layoutId="phone-tab-indicator"
                      className="absolute inset-x-4 top-0 h-[2px] rounded-full bg-[var(--accent-primary)]"
                      transition={reduceMotion ? { duration: 0 } : NAV_SPRING}
                      aria-hidden
                    />
                  ) : null}
                  <Icon
                    size={20}
                    strokeWidth={active ? 1.9 : 1.5}
                    className={active ? 'text-[var(--accent-primary)]' : 'text-[var(--muted)]'}
                    aria-hidden
                  />
                  <span className={active ? 'text-[var(--text)]' : 'text-[var(--muted)]'}>{item.label}</span>
                </Link>
              );
            })}
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={open}
              className="relative flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-[10.5px] font-medium"
            >
              {moreActive ? (
                <motion.span
                  layoutId="phone-tab-indicator"
                  className="absolute inset-x-4 top-0 h-[2px] rounded-full bg-[var(--accent-primary)]"
                  transition={reduceMotion ? { duration: 0 } : NAV_SPRING}
                  aria-hidden
                />
              ) : null}
              <Menu
                size={20}
                strokeWidth={moreActive ? 1.9 : 1.5}
                className={moreActive ? 'text-[var(--accent-primary)]' : 'text-[var(--muted)]'}
                aria-hidden
              />
              <span className={moreActive ? 'text-[var(--text)]' : 'text-[var(--muted)]'}>
                {locale === 'da' ? 'Mere' : 'More'}
              </span>
            </button>
          </div>
        </nav>
      ) : null}

      <AnimatePresence>
        {open ? (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.button
              type="button"
              tabIndex={-1}
              aria-label={dict.shell.closeNav}
              className="absolute inset-0 bg-[var(--overlay)]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.18 }}
              onClick={close}
            />
            <motion.aside
              ref={drawerRef}
              role="dialog"
              aria-modal="true"
              aria-label={locale === 'da' ? 'Navigation i arbejdsområdet' : 'Workspace navigation'}
              tabIndex={-1}
              className="el-sidebar absolute inset-y-0 left-0 flex w-[min(320px,88vw)] flex-col"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 34 }}
            >
              <button
                type="button"
                onClick={close}
                aria-label={dict.shell.closeNav}
                className={cn(buttonClass('ghost', 'sm', 'icon-button'), 'absolute right-3 top-4 !min-h-[44px] !min-w-[44px]')}
              >
                <X size={18} strokeWidth={1.5} />
              </button>
              {sidebarContent('mobile')}
            </motion.aside>
          </div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
