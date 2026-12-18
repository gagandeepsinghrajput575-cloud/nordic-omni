export type EditorialThemeName = 'dark_architectural' | 'warm_scandinavian';

export interface ThemePalette {
  name: EditorialThemeName;
  canvasBg: string;
  canvasSurface: string;
  cardBg: string;
  cardBorder: string;
  gridStroke: string;
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  defaultAccent: string;
  dangerMuted: string;
  successMuted: string;
  pipRing: string;
}

/**
 * 60 / 30 / 10 Color Discipline (Iman Gadzhi Documentary × Danish Craftsmanship)
 * - 60% matte charcoal (#111318) with subtle architectural blueprint grid
 * - 30% clean slate/paper cards with 1px hairlines
 * - 10% single accent (warm brass default or prospect scraped accent)
 * Zero neon glows, zero pure #000000, zero cyan-purple gradients.
 */
export const THEMES: Record<EditorialThemeName, ThemePalette> = {
  dark_architectural: {
    name: 'dark_architectural',
    canvasBg: '#111318',
    canvasSurface: '#171A21',
    cardBg: '#1C2029',
    cardBorder: 'rgba(245, 243, 238, 0.14)',
    gridStroke: 'rgba(245, 243, 238, 0.055)',
    inkPrimary: '#F5F3EE',
    inkSecondary: '#C8C5BD',
    inkMuted: '#8E8B82',
    defaultAccent: '#D4A853',
    dangerMuted: '#D96B52',
    successMuted: '#5FA87C',
    pipRing: 'rgba(245, 243, 238, 0.22)',
  },
  warm_scandinavian: {
    name: 'warm_scandinavian',
    canvasBg: '#F8F7F4',
    canvasSurface: '#EFECE6',
    cardBg: '#FFFFFF',
    cardBorder: 'rgba(24, 27, 34, 0.14)',
    gridStroke: 'rgba(24, 27, 34, 0.06)',
    inkPrimary: '#161920',
    inkSecondary: '#3E434E',
    inkMuted: '#6B707B',
    defaultAccent: '#B57B2B',
    dangerMuted: '#C44D34',
    successMuted: '#2F7D57',
    pipRing: 'rgba(22, 25, 32, 0.18)',
  },
};

/**
 * Analytically calibrated springs (critically damped for editorial authority,
 * zero cartoonish bounce).
 */
export const SPRINGS = {
  editorialClean: { mass: 1.0, damping: 28, stiffness: 200 },
  crispCard: { mass: 1.0, damping: 24, stiffness: 220 },
  cameraGlide: { mass: 1.2, damping: 28, stiffness: 140 },
  snappyClick: { mass: 0.6, damping: 22, stiffness: 320 },
} as const;

export const VIDEO_FPS = 30;
export const VIDEO_WIDTH = 1920;
export const VIDEO_HEIGHT = 1080;

export function resolveAccent(theme: ThemePalette, prospectAccent?: string | null): string {
  if (!prospectAccent || !/^#[0-9A-Fa-f]{6}$/.test(prospectAccent)) {
    return theme.defaultAccent;
  }
  return prospectAccent.toUpperCase();
}
