'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';

export type ThemeMode = 'light' | 'dark';
export type PaletteMode = 'brass' | 'cobalt' | 'emerald' | 'volt' | 'vermilion' | 'mono';

const STORAGE_KEY = 'nordic-omni-theme';
const PALETTE_STORAGE_KEY = 'nordic-omni-palette';
const PALETTES: readonly PaletteMode[] = ['brass', 'cobalt', 'emerald', 'volt', 'vermilion', 'mono'];

interface ThemeContextType {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  cycleTheme: () => void;
  palette: PaletteMode;
  setPalette: (palette: PaletteMode) => void;
  cyclePalette: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

/** The fallback when the visitor has expressed no preference at all. */
export const DEFAULT_THEME: ThemeMode = 'light';
export const DEFAULT_PALETTE: PaletteMode = 'brass';

function isPaletteMode(value: string | null): value is PaletteMode {
  return (
    value === 'brass' ||
    value === 'cobalt' ||
    value === 'emerald' ||
    value === 'volt' ||
    value === 'vermilion' ||
    value === 'mono'
  );
}

/**
 * Resolve the theme in the same order the pre-paint script uses, so hydration
 * never disagrees with what the browser already painted:
 *   saved preference -> OS preference -> DEFAULT_THEME.
 */
function readTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* Storage can be unavailable in private or embedded browsing. */ }
  try {
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch { /* matchMedia is not guaranteed in every embedded webview. */ }
  return DEFAULT_THEME;
}

function readPalette(): PaletteMode {
  try {
    const saved = localStorage.getItem(PALETTE_STORAGE_KEY);
    if (isPaletteMode(saved)) return saved;
  } catch { /* Storage can be unavailable in private or embedded browsing. */ }
  return DEFAULT_PALETTE;
}

function applyTheme(theme: ThemeMode, palette: PaletteMode) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.palette = palette;
  root.style.colorScheme = theme;
  root.classList.remove('light', 'dark', 'theme-nordic-noir', 'theme-industrial-volt', 'theme-surgical-daylight');
  root.classList.add(theme);
  document.body.classList.remove('theme-nordic-noir', 'theme-industrial-volt', 'theme-surgical-daylight');
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<ThemeMode>(DEFAULT_THEME);
  const [palette, setPalette] = useState<PaletteMode>(DEFAULT_PALETTE);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setTheme(readTheme());
    setPalette(readPalette());
    setReady(true);
    const sync = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        if (event.newValue === 'light' || event.newValue === 'dark') setTheme(event.newValue);
      } else if (event.key === PALETTE_STORAGE_KEY) {
        if (isPaletteMode(event.newValue)) setPalette(event.newValue);
      }
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  useEffect(() => {
    if (!ready) return;
    applyTheme(theme, palette);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
      localStorage.setItem(PALETTE_STORAGE_KEY, palette);
    } catch { /* In-memory preference still works. */ }
  }, [theme, palette, ready]);

  const cycleTheme = useCallback(
    () => setTheme((current) => (current === 'light' ? 'dark' : 'light')),
    [],
  );

  const cyclePalette = useCallback(
    () =>
      setPalette((current) => {
        const idx = PALETTES.indexOf(current);
        return PALETTES[(idx + 1) % PALETTES.length];
      }),
    [],
  );

  return (
    <ThemeContext.Provider value={{ theme, setTheme, cycleTheme, palette, setPalette, cyclePalette }}>
      <MotionConfig reducedMotion="user" transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}>
        {children}
      </MotionConfig>
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used within a ThemeProvider');
  return context;
}
