'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Reveals a server-rendered section when its `id` is the URL fragment.
 *
 * CSS `:target` alone is unreliable after hydration: the hash may already be
 * set before React takes over, and clicking an anchor whose hash is already
 * set fires no `hashchange`. Tracking the fragment explicitly covers both.
 */
export function HashReveal({ id, className, children }: {
  id: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sync = () => {
      const el = ref.current;
      if (!el) return;
      const open = window.location.hash === `#${id}`;
      const wasHidden = el.hidden;
      el.hidden = !open;
      if (open && wasHidden) el.scrollIntoView({ block: 'start' });
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, [id]);

  return (
    <div id={id} ref={ref} hidden className={className}>
      {children}
    </div>
  );
}
