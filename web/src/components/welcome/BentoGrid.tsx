'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { SPRING_SOFT, riseIn } from '@/lib/motion/springs';
import { BentoCard } from './BentoCard';

/**
 * The bento product ecosystem.
 *
 * Four cards, each with a small illustrated well built from monochrome
 * geometry — no screenshots, no external images, and no colour. Every fill and
 * stroke resolves from a theme token, so the whole section survives the
 * achromatic scan in `design-system.test.ts` and both themes.
 *
 * Note on the reference: the supplied screenshot (`02_bento_grid_products.png`)
 * shows the Piece 1 canvas, a "Trusted by" logo wall and a cookie banner — it
 * contains no bento grid. This layout follows the written brief instead, which
 * is the authoritative description of the four cards.
 */

const STAGGER_STEP = 0.06;

export interface BentoGridProps {
  className?: string;
}

export function BentoGrid({ className }: BentoGridProps) {
  const reduceMotion = useReducedMotion();

  return (
    <section
      className={['bento-section', 'welcome-wrap', className ?? ''].filter(Boolean).join(' ')}
      aria-labelledby="bento-heading"
    >
      <motion.div
        className="bento-head"
        variants={riseIn(reduceMotion)}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, margin: '0px 0px -12% 0px' }}
      >
        <div>
          <p className="bento-eyebrow">Platformen</p>
          <h2 className="bento-title" id="bento-heading">
            Fire systemer, én reception
          </h2>
        </div>
        <p className="bento-sub">
          Hvert modul kører selvstændigt og deler samme kundebillede, så intet lead
          falder mellem to systemer.
        </p>
      </motion.div>

      <div className="bento-grid">
        <BentoCard
          index={0}
          span="wide"
          title="Autonom AI-reception"
          blurb="Tager telefonen døgnet rundt, forstår dansk og engelsk og sender ønsker om besøg videre til dig."
          glyph={<PhoneGlyph />}
          meta={<span>Live samtale · under 300 ms svartid</span>}
        >
          <ReceptionWell />
        </BentoCard>

        <BentoCard
          index={1}
          span="wide"
          title="Vidensbase"
          blurb="Læser dit website og dine dokumenter ind, så receptionisten svarer ud fra dine egne fakta."
          glyph={<BookGlyph />}
          meta={<span>Website · PDF · noter · opdateres fra dit materiale</span>}
        >
          <KnowledgeWell />
        </BentoCard>

        <BentoCard
          index={2}
          span="narrow"
          title="Kalender & booking"
          blurb="Finder ledige tider og sender besøgsønsker ind i kalenderen, klar til din bekræftelse."
          glyph={<CalendarGlyph />}
          meta={<span>Ingen dobbeltbooking · du bekræfter</span>}
        >
          <BookingWell />
        </BentoCard>

        <BentoCard
          index={3}
          span="narrow"
          title="Universal inbound webhook"
          blurb="Ét endepunkt til telefoni og CRM. Signeret, idempotent og med replay-vindue."
          glyph={<WebhookGlyph />}
          meta={<span>HMAC-SHA256 · 5 min replay-vindue</span>}
        >
          <PipelineWell />
        </BentoCard>
      </div>
    </section>
  );
}

// -----------------------------------------------------------------------------
// Wells
// -----------------------------------------------------------------------------

/**
 * A CSS-driven waveform.
 *
 * The bars pulse from a single keyframe on a per-bar delay, so there is no RAF
 * loop and no state. `animation-play-state` is paused outright under reduced
 * motion (see CSS), leaving a static silhouette of the same shape.
 */
function ReceptionWell() {
  const bars = 44;
  return (
    <>
      <div className="bento-wave" data-live="true" aria-hidden="true">
        {Array.from({ length: bars }, (_, index) => {
          const envelope = 0.34 + 0.66 * Math.sin(Math.PI * (index / (bars - 1)));
          const shape = 0.2 + 0.8 * Math.abs(Math.sin(index * 1.7 + 0.6));
          const height = Math.round(Math.min(100, Math.max(8, envelope * shape * 100)));
          return (
            <span
              key={index}
              className="bento-wave__bar"
              style={{
                ['--h' as string]: `${height}%`,
                ['--d' as string]: `${(index % 9) * 90}ms`,
              }}
            />
          );
        })}
      </div>
    </>
  );
}

function KnowledgeWell() {
  return (
    <div className="bento-chips">
      <span className="bento-chip">Website</span>
      <span className="bento-chip">PDF</span>
      <span className="bento-chip">Noter</span>
      <span className="bento-chip" data-tone="armed">Svar fra dine kilder</span>
    </div>
  );
}

function BookingWell() {
  const steps = [
    { label: 'Forespørgsel', value: 'samtale' },
    { label: 'Ledig tid', value: 'kalender' },
    { label: 'Bekræftelse', value: 'fra dig' },
  ];
  return (
    <div className="bento-pipe">
      {steps.map((step, index) => (
        <div
          className="bento-pipe__step"
          key={step.label}
          data-stage={index === steps.length - 1 ? 'final' : undefined}
        >
          <span className="bento-pipe__label">{step.label}</span>
          <span className="bento-pipe__value">{step.value}</span>
        </div>
      ))}
    </div>
  );
}

function PipelineWell() {
  const steps = [
    { label: 'Ind', value: 'opkald' },
    { label: 'Verify', value: 'HMAC' },
    { label: 'CRM', value: 'lead' },
  ];
  return (
    <div className="bento-pipe">
      {steps.map((step, index) => (
        <div
          className="bento-pipe__step"
          key={step.label}
          data-stage={index === steps.length - 1 ? 'final' : undefined}
        >
          <span className="bento-pipe__label">{step.label}</span>
          <span className="bento-pipe__value">{step.value}</span>
        </div>
      ))}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Glyphs — 14px, currentColor, monochrome by inheritance
// -----------------------------------------------------------------------------

const glyphProps = {
  width: 14,
  height: 14,
  viewBox: '0 0 14 14',
  fill: 'none',
  'aria-hidden': true,
  focusable: 'false',
} as const;

function PhoneGlyph() {
  return (
    <svg {...glyphProps}>
      <path
        d="M3.1 1.8h2l1 2.4-1.3.9a7 7 0 0 0 3.1 3.1l.9-1.3 2.4 1v2a1.3 1.3 0 0 1-1.4 1.3A10.4 10.4 0 0 1 1.8 3.2a1.3 1.3 0 0 1 1.3-1.4Z"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BookGlyph() {
  return (
    <svg {...glyphProps}>
      <path
        d="M2.4 2.4h4.2c.8 0 1.4.6 1.4 1.4v8.2c0-.9-.6-1.5-1.4-1.5H2.4V2.4Z"
        stroke="currentColor"
        strokeWidth="1.05"
        strokeLinejoin="round"
      />
      <path
        d="M11.6 2.4H7.4c-.8 0-1.4.6-1.4 1.4v8.2c0-.9.6-1.5 1.4-1.5h4.2V2.4Z"
        stroke="currentColor"
        strokeWidth="1.05"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CalendarGlyph() {
  return (
    <svg {...glyphProps}>
      <rect x="1.8" y="3" width="10.4" height="9.2" rx="1.4" stroke="currentColor" strokeWidth="1.05" />
      <path d="M1.8 6h10.4M4.6 1.6v2.8M9.4 1.6v2.8" stroke="currentColor" strokeWidth="1.05" strokeLinecap="round" />
    </svg>
  );
}

function WebhookGlyph() {
  return (
    <svg {...glyphProps}>
      <path d="M2 7h3.2M8.8 7H12" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
      <circle cx="7" cy="7" r="2.2" stroke="currentColor" strokeWidth="1.1" />
      <circle cx="1.6" cy="7" r="0.9" fill="currentColor" />
      <circle cx="12.4" cy="7" r="0.9" fill="currentColor" />
    </svg>
  );
}
