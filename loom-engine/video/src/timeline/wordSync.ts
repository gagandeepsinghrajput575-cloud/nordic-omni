import timelineData from '../../public/timeline_words.json';

export interface WordToken {
  word: string;
  startSec: number;
  endSec: number;
}

export interface TimelineSegment {
  start: number;
  end: number;
  text: string;
}

export interface WordCueSpec {
  id: string;
  triggerSec: number;
  endSec: number;
  label: string;
  sublabel?: string;
}

const WORDS: WordToken[] = Array.isArray((timelineData as { words?: WordToken[] }).words)
  ? ((timelineData as { words: WordToken[] }).words)
  : [];

/**
 * Find the exact timestamp (in seconds) of a spoken word or short phrase
 * from timeline_words.json, with a deterministic pre-roll anticipation offset.
 */
export function findSpokenWordSec(
  tokenMatch: string,
  minSec: number,
  maxSec: number,
  fallbackSec: number,
  preRollSec = 0.18,
): number {
  const needle = tokenMatch.toLowerCase().trim();
  const hit = WORDS.find((w) => {
    const clean = w.word.toLowerCase().replace(/[.,!?;:'"()-]/g, '').trim();
    return w.startSec >= minSec && w.startSec <= maxSec && (clean === needle || clean.includes(needle));
  });
  if (!hit) return fallbackSec;
  return Math.max(0, Number((hit.startSec - preRollSec).toFixed(2)));
}

/**
 * Compute word-synced micro-cues measured directly from Scalix_Elite_Master_Edited.mp4.
 */
export function buildMasterWordCues(): Record<string, number> {
  return {
    googleHook: findSpokenWordSec('google', 4, 10, 6.3),
    proofPhotos: findSpokenWordSec('photos', 14, 19, 16.28),
    proofReviews: findSpokenWordSec('reviews', 15, 20, 17.24),
    proofResponsive: findSpokenWordSec('responsive', 16, 22, 18.5),
    noSeoFluff: findSpokenWordSec('seo', 22, 29, 24.94),
    evening1915: findSpokenWordSec('715', 38, 44, 39.68),
    morning1100: findSpokenWordSec('11', 49, 55, 51.56),
    ai247: findSpokenWordSec('24/7', 70, 76, 72.84),
    aiWebsite: findSpokenWordSec('website', 75, 81, 77.98),
    aiInterruption: findSpokenWordSec('interruption', 77, 84, 79.3),
    aiBudget: findSpokenWordSec('budget', 85, 92, 88.62),
    van40Min: findSpokenWordSec('40', 92, 97, 94.04),
    wrongBudget: findSpokenWordSec('budget', 96, 102, 98.44),
    recordings: findSpokenWordSec('recordings', 113, 120, 116.2),
    switchOff: findSpokenWordSec('switch', 119, 125, 121.98),
    stillRunning: findSpokenWordSec('running', 125, 130, 126.78),
    siteAt4: findSpokenWordSec('4', 130, 135, 132.62),
    kitchenAt8: findSpokenWordSec('8', 133, 139, 135.46),
    notesInput: findSpokenWordSec('notes', 146, 152, 149.48),
    photoInput: findSpokenWordSec('photo', 148, 154, 150.62),
    danishVat: findSpokenWordSec('vat', 152, 158, 155.18),
    ownerApproval: findSpokenWordSec('approval', 157, 162, 159.24),
    gbpPhotos: findSpokenWordSec('photos', 173, 178, 175.02),
    oneTapReview: findSpokenWordSec('wraps', 177, 183, 179.7),
    keepSimple: findSpokenWordSec('simple', 194, 200, 196.18),
    tryBelow: findSpokenWordSec('below', 219, 225, 221.7),
    fromWebsite: findSpokenWordSec('website', 223, 229, 225.72),
    fiveToTenMin: findSpokenWordSec('five', 226, 232, 227.76),
    tapMic: findSpokenWordSec('mic', 232, 238, 234.5),
    testCall: findSpokenWordSec('test', 251, 257, 253.08),
    wontDo: findSpokenWordSec('won', 268, 274, 269.9),
    teamHand: findSpokenWordSec('hand', 277, 283, 279.26),
  };
}
