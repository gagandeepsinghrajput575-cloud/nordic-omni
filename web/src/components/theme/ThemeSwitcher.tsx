'use client';

import { useCallback } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Moon, Sun } from 'lucide-react';
import { useLocale } from '@/lib/i18n/LocaleContext';
import { useTheme, type PaletteMode } from '@/lib/theme/ThemeContext';
import { SPRING, springFor } from '@/lib/motion/springs';

const PALETTE_OPTIONS: ReadonlyArray<{ id: PaletteMode; label: string; swatchVar: string }> = [
  { id: 'brass', label: 'Nordic Craft & Brass', swatchVar: 'var(--swatch-brass)' },
  { id: 'cobalt', label: 'Cobalt Precision', swatchVar: 'var(--swatch-cobalt)' },
  { id: 'emerald', label: 'Forest Emerald', swatchVar: 'var(--swatch-emerald)' },
  { id: 'volt', label: 'Acid Volt / Obsidian', swatchVar: 'var(--swatch-volt)' },
  { id: 'vermilion', label: 'Signal Vermilion / Carbon', swatchVar: 'var(--swatch-vermilion)' },
  { id: 'mono', label: 'Monochrome Studio', swatchVar: 'var(--swatch-mono)' },
];

export function ThemeSwitcher({
  className = '',
  showPalettes = true,
  layout = 'inline',
}: {
  className?: string;
  showPalettes?: boolean;
  layout?: 'inline' | 'sidebar';
}) {
  const { locale } = useLocale();
  const { theme, cycleTheme, palette, setPalette } = useTheme();
  const reduceMotion = useReducedMotion();
  const isDark = theme === 'dark';
  const label = locale === 'da' ? (isDark ? 'Skift til lyst tema' : 'Skift til mørkt tema') : isDark ? 'Switch to light mode' : 'Switch to dark mode';

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        cycleTheme();
      }
    },
    [cycleTheme],
  );

  if (layout === 'sidebar') {
    const activePaletteLabel =
      PALETTE_OPTIONS.find((opt) => opt.id === palette)?.label ?? 'Monochrome Studio';

    return (
      <div className={`flex w-full flex-col gap-2 ${className}`}>
        {showPalettes ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-[var(--muted)]">
              <span>{locale === 'da' ? 'Udseende' : 'Appearance'}</span>
              <span className="truncate text-[var(--text-secondary)]">{activePaletteLabel.split(' ')[0]}</span>
            </div>
            <div
              role="group"
              aria-label={locale === 'da' ? 'Farvepalet' : 'Color palette'}
              className="grid grid-cols-6 gap-1 rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-1"
            >
              {PALETTE_OPTIONS.map((opt) => {
                const active = palette === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPalette(opt.id)}
                    aria-pressed={active}
                    aria-label={`${locale === 'da' ? 'Farvepalet' : 'Palette'}: ${opt.label}`}
                    title={opt.label}
                    className={`flex min-h-[34px] max-sm:min-h-11 w-full items-center justify-center rounded-lg border transition-colors ${
                      active
                        ? 'border-[var(--border-control)] bg-[var(--panel)]'
                        : 'border-transparent hover:bg-[var(--panel)]'
                    }`}
                  >
                    <span
                      aria-hidden
                      className="h-3.5 w-3.5 rounded-full"
                      style={{
                        background: opt.swatchVar,
                        boxShadow: active ? '0 0 0 2px var(--bg), 0 0 0 3.5px var(--text)' : 'none',
                      }}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <button
          type="button"
          onClick={cycleTheme}
          onKeyDown={onKeyDown}
          aria-pressed={isDark}
          aria-label={label}
          title={label}
          className="flex min-h-[40px] max-sm:min-h-11 w-full items-center justify-between rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] px-3 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--border-control)]"
        >
          <span className="inline-flex items-center gap-2">
            <motion.span
              aria-hidden
              className="inline-flex text-[var(--text-secondary)]"
              animate={reduceMotion ? undefined : { rotate: isDark ? 0 : 180 }}
              transition={springFor(reduceMotion, SPRING)}
            >
              {isDark ? <Moon size={14} strokeWidth={1.7} /> : <Sun size={14} strokeWidth={1.7} />}
            </motion.span>
            <span>{isDark ? 'Obsidian' : 'Studio'}</span>
          </span>
          <span className="text-[11px] text-[var(--muted)]">{locale === 'da' ? (isDark ? 'Mørk' : 'Lys') : isDark ? 'Dark' : 'Light'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className={className} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      {showPalettes ? (
        <div
          role="group"
          aria-label={locale === 'da' ? 'Farvepalet' : 'Color palette'}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            minHeight: 30,
            padding: '3px 7px',
            border: '1px solid var(--line)',
            borderRadius: 999,
            background: 'var(--surface-raised)',
          }}
        >
          {PALETTE_OPTIONS.map((opt) => {
            const active = palette === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPalette(opt.id)}
                aria-pressed={active}
                aria-label={`${locale === 'da' ? 'Farvepalet' : 'Palette'}: ${opt.label}`}
                title={opt.label}
                style={{
                  display: 'grid',
                  placeItems: 'center',
                  width: 20,
                  height: 20,
                  padding: 0,
                  borderRadius: 999,
                  border: active ? '1.5px solid var(--text)' : '1px solid transparent',
                  background: 'transparent',
                  cursor: 'pointer',
                }}
              >
                <span
                  aria-hidden
                  style={{
                    width: 11,
                    height: 11,
                    borderRadius: 999,
                    background: opt.swatchVar,
                    boxShadow: active ? '0 0 0 1px var(--bg)' : 'none',
                  }}
                />
              </button>
            );
          })}
        </div>
      ) : null}

      <button
        type="button"
        onClick={cycleTheme}
        onKeyDown={onKeyDown}
        aria-pressed={isDark}
        aria-label={label}
        title={label}
        style={{
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 7,
          minHeight: 30,
          padding: '3px 11px 3px 9px',
          border: '1px solid var(--line)',
          borderRadius: 999,
          background: 'var(--surface-raised)',
          color: 'var(--text)',
          fontSize: 11,
          fontWeight: 550,
          letterSpacing: '0.02em',
          whiteSpace: 'nowrap',
          cursor: 'pointer',
          overflow: 'hidden',
        }}
      >
        <motion.span
          aria-hidden
          layoutId="theme-pill"
          transition={springFor(reduceMotion, SPRING)}
          style={{
            position: 'absolute',
            inset: 2,
            borderRadius: 999,
            background: 'var(--bg-raised)',
            border: '1px solid var(--line)',
          }}
        />
        <motion.span
          aria-hidden
          style={{ position: 'relative', display: 'inline-flex' }}
          animate={reduceMotion ? undefined : { rotate: isDark ? 0 : 180 }}
          transition={springFor(reduceMotion, SPRING)}
        >
          {isDark ? <Moon size={12} strokeWidth={1.9} /> : <Sun size={12} strokeWidth={1.9} />}
        </motion.span>
        <span style={{ position: 'relative' }}>{isDark ? 'Obsidian' : 'Studio'}</span>
      </button>
    </div>
  );
}
