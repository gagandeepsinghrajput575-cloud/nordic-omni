'use client';

import { Fragment, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { SPRING_SNAP, SPRING_SOFT, springFor, staggerFor } from '@/lib/motion/springs';

/**
 * Shared glassmorphic surface styles with `color-mix` translucency,
 * 20px backdrop blur, and a crisp 1px specular top/inner edge highlight.
 * Preserves WCAG AA+ text contrast across both Obsidian dark and Paper-White light themes.
 */
export const GLASS_SURFACE_STYLE: CSSProperties = {
  backgroundColor: 'color-mix(in srgb, var(--panel) 82%, transparent)',
  backdropFilter: 'blur(20px) saturate(140%)',
  WebkitBackdropFilter: 'blur(20px) saturate(140%)',
  boxShadow:
    'inset 0 1px 0 0 rgba(255, 255, 255, 0.18), 0 20px 50px -12px rgba(0, 0, 0, 0.32)',
};

export const GLASS_CARD_STYLE: CSSProperties = {
  backgroundColor: 'color-mix(in srgb, var(--panel) 74%, transparent)',
  backdropFilter: 'blur(16px) saturate(135%)',
  WebkitBackdropFilter: 'blur(16px) saturate(135%)',
  boxShadow:
    'inset 0 1px 0 0 rgba(255, 255, 255, 0.16), 0 10px 28px -8px rgba(0, 0, 0, 0.22)',
};

export const GLASS_SUBTLE_STYLE: CSSProperties = {
  backgroundColor: 'color-mix(in srgb, var(--surface-raised) 76%, transparent)',
  backdropFilter: 'blur(12px) saturate(125%)',
  WebkitBackdropFilter: 'blur(12px) saturate(125%)',
  boxShadow: 'inset 0 1px 0 0 rgba(255, 255, 255, 0.12)',
};

interface TextSegment {
  text: string;
  highlighted: boolean;
}

/** Parses `**phrase**` markers into plain and emphasized segments. */
function parseEmphasisSegments(input: string): TextSegment[] {
  const parts = input.split(/(\*\*[^*]+\*\*)/g);
  return parts
    .filter((part) => part.length > 0)
    .map((part) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return { text: part.slice(2, -2), highlighted: true };
      }
      return { text: part, highlighted: false };
    });
}

/**
 * Interactive optical magnifying text:
 * Hovering over any word smoothly scales it up (`1.12x`) with `SPRING_SNAP`
 * and zero layout shift (`inline-block`), while emphasizing `**key phrases**`.
 * Falls back to static rendering under `prefers-reduced-motion`.
 */
export function MagnifyingText({
  text,
  className = '',
  magnifyScale = 1.12,
  disableMagnify = false,
  highlightClassName = 'font-semibold text-[var(--text)] bg-[var(--accent-soft)] px-1.5 py-0.5 rounded-md border border-[var(--accent-line)]',
}: {
  text: string;
  className?: string;
  magnifyScale?: number;
  disableMagnify?: boolean;
  highlightClassName?: string;
}) {
  const reduceMotion = Boolean(useReducedMotion());
  const segments = parseEmphasisSegments(text);

  if (reduceMotion || disableMagnify) {
    return (
      <span className={className}>
        {segments.map((seg, idx) =>
          seg.highlighted ? (
            <span key={idx} className={highlightClassName}>
              {seg.text}
            </span>
          ) : (
            <Fragment key={idx}>{seg.text}</Fragment>
          ),
        )}
      </span>
    );
  }

  return (
    <span className={className}>
      {segments.map((seg, sIdx) => {
        const tokens = seg.text.split(/(\s+)/);
        if (seg.highlighted) {
          return (
            <motion.span
              key={`seg-${sIdx}`}
              whileHover={{ scale: Math.min(1.08, magnifyScale), y: -1 }}
              transition={SPRING_SNAP}
              className={`inline-block origin-center cursor-default align-baseline transition-colors ${highlightClassName}`}
            >
              {seg.text}
            </motion.span>
          );
        }

        return (
          <Fragment key={`seg-${sIdx}`}>
            {tokens.map((token, tIdx) => {
              if (/^\s+$/.test(token)) {
                return <Fragment key={`ws-${sIdx}-${tIdx}`}>{token}</Fragment>;
              }
              return (
                <motion.span
                  key={`w-${sIdx}-${tIdx}`}
                  whileHover={{
                    scale: magnifyScale,
                    y: -1.5,
                    color: 'var(--text)',
                  }}
                  transition={SPRING_SNAP}
                  className="inline-block origin-bottom cursor-default will-change-transform"
                >
                  {token}
                </motion.span>
              );
            })}
          </Fragment>
        );
      })}
    </span>
  );
}

/**
 * Staggered word-by-word kinetic headline with blur-to-crisp entrance
 * and interactive hover magnification on every word.
 */
export function KineticHeadline({
  text,
  className = '',
  as = 'h2',
  magnifyScale = 1.1,
  disableMagnify = false,
}: {
  text: string;
  className?: string;
  as?: 'h2' | 'h3' | 'h4';
  magnifyScale?: number;
  disableMagnify?: boolean;
}) {
  const reduceMotion = Boolean(useReducedMotion());
  const segments = parseEmphasisSegments(text);
  const MotionHeading = motion[as];

  if (reduceMotion) {
    return (
      <MotionHeading className={className}>
        {segments.map((seg, idx) =>
          seg.highlighted ? (
            <span key={idx} className="text-[var(--accent-primary)]">
              {seg.text}
            </span>
          ) : (
            <Fragment key={idx}>{seg.text}</Fragment>
          ),
        )}
      </MotionHeading>
    );
  }

  let wordOrder = 0;

  return (
    <MotionHeading
      className={className}
      initial="hidden"
      animate="show"
      variants={{
        hidden: {},
        show: { transition: staggerFor(false, 0.04, 0.02) },
      }}
    >
      {segments.map((seg, sIdx) => {
        const tokens = seg.text.split(/(\s+)/);
        return (
          <Fragment key={`kseg-${sIdx}`}>
            {tokens.map((token, tIdx) => {
              if (/^\s+$/.test(token)) {
                return <Fragment key={`kws-${sIdx}-${tIdx}`}>{token}</Fragment>;
              }
              const currentOrder = wordOrder++;
              return (
                <motion.span
                  key={`kw-${sIdx}-${tIdx}-${currentOrder}`}
                  variants={{
                    hidden: { opacity: 0, y: 10, filter: 'blur(6px)' },
                    show: {
                      opacity: 1,
                      y: 0,
                      filter: 'blur(0px)',
                      transition: springFor(false, SPRING_SOFT),
                    },
                  }}
                  whileHover={
                    disableMagnify
                      ? undefined
                      : {
                          scale: magnifyScale,
                          y: -2,
                        }
                  }
                  transition={SPRING_SNAP}
                  className={`inline-block origin-bottom cursor-default will-change-transform ${
                    seg.highlighted ? 'text-[var(--accent-primary)]' : ''
                  }`}
                >
                  {token}
                </motion.span>
              );
            })}
          </Fragment>
        );
      })}
    </MotionHeading>
  );
}

/**
 * Pointer-tracking optical lens sheen wrapper for interactive cards & beats.
 * Renders a subtle glassmorphic radial lens under the cursor on mouse hover.
 */
export function OpticalLensCard({
  children,
  className = '',
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  const reduceMotion = Boolean(useReducedMotion());
  const ref = useRef<HTMLDivElement>(null);
  const [lens, setLens] = useState<{ x: number; y: number; active: boolean }>({
    x: 50,
    y: 50,
    active: false,
  });

  return (
    <div
      ref={ref}
      className={`relative overflow-hidden ${className}`}
      style={style}
      onPointerMove={(e) => {
        if (reduceMotion || e.pointerType !== 'mouse' || !ref.current) return;
        const rect = ref.current.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * 100;
        const y = ((e.clientY - rect.top) / rect.height) * 100;
        setLens({ x, y, active: true });
      }}
      onPointerLeave={() => {
        if (lens.active) setLens((prev) => ({ ...prev, active: false }));
      }}
    >
      {!reduceMotion ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 transition-opacity duration-200"
          style={{
            opacity: lens.active ? 1 : 0,
            background: `radial-gradient(140px circle at ${lens.x}% ${lens.y}%, color-mix(in srgb, var(--accent-primary) 13%, rgba(255, 255, 255, 0.14)), transparent 72%)`,
          }}
        />
      ) : null}
      <div className="relative z-10">{children}</div>
    </div>
  );
}
