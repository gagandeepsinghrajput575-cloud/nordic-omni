'use client';

import { useCallback } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Moon, Sun } from 'lucide-react';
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

/**
 * Tier 2 — a real theme toggle + 4-palette studio switcher.
 */
export function ThemeSwitcher({ className = '', showPalettes = true }: { className?: string; showPalettes?: boolean }) {
  const { theme, cycleTheme, palette, setPalette } = useTheme();
  const reduceMotion = useReducedMotion();
  const isDark = theme === 'dark';
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';

  const onKeyDown = useCallback((event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      cycleTheme();
    }
  }, [cycleTheme]);

  return (
    <div className={className} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      {showPalettes ? (
        <div
          role="group"
          aria-label="Color palette"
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
                aria-label={`Palette: ${opt.label}`}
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
          background: 'var(--accent-soft)',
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
            insetBlock: 3,
            left: isDark ? 'calc(50% - 1px)' : 3,
            right: isDark ? 3 : 'calc(50% + 1px)',
            borderRadius: 999,
            background: isDark ? 'var(--wash-4)' : 'var(--chip-glass)',
            border: '1px solid var(--line)',
            boxShadow: 'var(--hl)',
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
