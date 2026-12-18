import { useSyncExternalStore } from 'react';

export const PHONE_LAYOUT_QUERY = '(width < 40rem)';

type MediaQuery = {
  matches: boolean;
  media?: string;
  addEventListener?: (type: 'change', listener: () => void) => void;
  removeEventListener?: (type: 'change', listener: () => void) => void;
  addListener?: (listener: () => void) => void;
  removeListener?: (listener: () => void) => void;
};

// One MediaQueryList per window keeps add/remove on the same object and avoids
// creating a new listener target on every snapshot read.
let cached: { owner: object; media: MediaQuery } | null = null;

function phoneMedia(): MediaQuery | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  if (!cached || cached.owner !== window) {
    try {
      cached = { owner: window, media: window.matchMedia(PHONE_LAYOUT_QUERY) as MediaQuery };
    } catch {
      return null;
    }
  }
  return cached.media;
}

export function subscribePhoneLayout(onChange: () => void) {
  const media = phoneMedia();
  if (!media) return () => {};
  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }
  // iOS Safari before 14 only exposes the deprecated listener API.
  if (typeof media.addListener === 'function') {
    media.addListener(onChange);
    return () => media.removeListener?.(onChange);
  }
  return () => {};
}

export function phoneLayoutSnapshot() {
  return phoneMedia()?.matches ?? false;
}

export function serverPhoneLayoutSnapshot() {
  return false;
}

export function usePhoneLayout() {
  return useSyncExternalStore(subscribePhoneLayout, phoneLayoutSnapshot, serverPhoneLayoutSnapshot);
}
