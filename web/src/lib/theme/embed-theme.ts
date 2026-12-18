/**
 * Embed-widget theming: the launcher passes its resolved theme and accent into
 * the iframe URL, and this module sanitises them before anything reaches the
 * document. Values come from a third-party page, so every input is treated as
 * untrusted: only a known theme word or a plain hex colour survives.
 */

export type EmbedTheme = 'light' | 'dark';

const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

function firstString(value: unknown): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === 'string' ? raw.trim() : null;
}

export function normalizeEmbedTheme(value: unknown): EmbedTheme | null {
  const clean = firstString(value)?.toLowerCase();
  return clean === 'light' || clean === 'dark' ? clean : null;
}

/** Returns a lowercase six-digit `#rrggbb`, or null for junk. */
export function normalizeEmbedAccent(value: unknown): string | null {
  const clean = firstString(value);
  if (!clean || !HEX_COLOR.test(clean)) return null;
  const hex = clean.slice(1);
  const full = hex.length === 3
    ? hex.split('').map((char) => char + char).join('')
    : hex;
  return `#${full.toLowerCase()}`;
}

/** The portal's soft accent tint, matched to the surface it sits on. */
export function accentSoft(accent: string, theme: EmbedTheme | null): string {
  const hex = accent.slice(1);
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  const alpha = theme === 'light' ? 0.08 : 0.12;
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

/**
 * Pre-paint script for the embed document. Returns null when neither value is
 * usable, so a plain `/embed/<slug>` keeps its existing behaviour. Interpolated
 * values are already constrained to `light`/`dark` or `#rrggbb`.
 */
export function embedThemeScript(theme: EmbedTheme | null, accent: string | null): string | null {
  if (!theme && !accent) return null;
  const parts = ['(function(){try{var r=document.documentElement;'];
  if (theme) {
    parts.push(`r.classList.remove('light','dark');r.classList.add('${theme}');r.dataset.theme='${theme}';r.style.colorScheme='${theme}';`);
  }
  if (accent) {
    parts.push(`r.style.setProperty('--accent-primary','${accent}');r.style.setProperty('--accent-soft','${accentSoft(accent, theme)}');`);
  }
  parts.push('}catch(e){}})();');
  return parts.join('');
}
