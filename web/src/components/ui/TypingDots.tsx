'use client';

import { motion, useReducedMotion } from 'framer-motion';

/**
 * Classic ChatGPT-style triple-dot thinking indicator with reduced-motion fallback.
 */
export function TypingDots({ label }: { label?: string }) {
  const reduceMotion = Boolean(useReducedMotion());

  return (
    <span className="inline-flex items-center gap-1.5" role="status" aria-label={label ?? 'Thinking'}>
      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-2.5 py-1.5" aria-hidden>
        {[0, 1, 2].map((index) => (
          <motion.span
            key={index}
            className="h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)]"
            animate={
              reduceMotion
                ? undefined
                : { y: [0, -3, 0], opacity: [0.35, 1, 0.35] }
            }
            transition={{
              duration: 0.9,
              repeat: Infinity,
              delay: index * 0.16,
              ease: 'easeInOut',
            }}
          />
        ))}
      </span>
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  );
}
