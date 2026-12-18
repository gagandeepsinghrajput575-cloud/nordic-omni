'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { GLOSSARY, type GlossaryKey } from '@/lib/i18n/glossary';

const PANEL_CLASS =
  'block rounded-[var(--r-md)] border border-[var(--line)] bg-[var(--panel)] p-3 text-[12px] font-normal leading-5 text-[var(--text)] shadow-[0_18px_40px_rgba(0,0,0,0.32)]';

export function Term({
  k,
  children,
  className,
}: {
  k: GlossaryKey;
  children?: ReactNode;
  className?: string;
}) {
  const entry = GLOSSARY[k];
  const panelId = useId();
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const details = detailsRef.current;
    if (!details) return;
    const sync = () => setOpen(details.open);
    details.addEventListener('toggle', sync);
    sync();
    return () => details.removeEventListener('toggle', sync);
  }, []);

  useEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const place = () => {
      const anchor = summaryRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const margin = 8;
      const width = Math.min(280, window.innerWidth - margin * 2);
      const left = Math.min(Math.max(margin, rect.left), window.innerWidth - width - margin);
      const spaceBelow = window.innerHeight - rect.bottom - margin * 2;
      const spaceAbove = rect.top - margin * 2;
      const placeBelow = spaceBelow >= 160 || spaceBelow >= spaceAbove;
      const height = Math.max(120, Math.min(320, placeBelow ? spaceBelow : spaceAbove));
      const top = placeBelow ? rect.bottom + margin : Math.max(margin, rect.top - margin - height);
      const maxHeight = Math.max(
        120,
        Math.min(320, placeBelow ? window.innerHeight - top - margin : rect.top - margin - top),
      );
      setPosition({ top, left, width, maxHeight });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  const panel = (
    <span
      id={panelId}
      role="note"
      style={
        position
          ? {
              position: 'fixed',
              top: position.top,
              left: position.left,
              width: position.width,
              maxHeight: position.maxHeight,
              overflowY: 'auto',
            }
          : undefined
      }
      className={position ? `${PANEL_CLASS} fixed z-[100]` : `${PANEL_CLASS} absolute left-0 top-full z-50 mt-2 w-[280px] max-w-[280px]`}
    >
      <span lang="da" className="block">
        {entry.da}
      </span>
      <span lang="en" className="mt-1.5 block text-[var(--text-secondary)]">
        {entry.en}
      </span>
    </span>
  );

  return (
    <span className={`inline-flex items-center gap-1.5 align-baseline ${className ?? ''}`.trim()}>
      <span>{children ?? entry.term}</span>
      <details ref={detailsRef} className="relative inline-flex shrink-0 items-center">
        <summary
          ref={summaryRef}
          aria-details={panelId}
          aria-label={`Forklaring: ${entry.term}`}
          className="relative inline-flex h-5 w-5 list-none items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface-raised)] text-[11px] font-semibold leading-none text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] after:absolute after:left-1/2 after:top-1/2 after:h-11 after:w-11 after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] [&::-webkit-details-marker]:hidden"
        >
          ?
        </summary>
        {mounted && open && position ? createPortal(panel, document.body) : panel}
      </details>
    </span>
  );
}
