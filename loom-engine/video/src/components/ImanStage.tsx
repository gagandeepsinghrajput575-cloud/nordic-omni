import React from 'react';
import {
  AbsoluteFill,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { evolvePath } from '@remotion/paths';
import { SPRINGS, ThemePalette } from '../theme';
import { WordTimestampSchema } from '../types';
import type { z } from 'zod';

type WordTimestamp = z.infer<typeof WordTimestampSchema>;

/**
 * Architectural Blueprint Grid + Subtle Radial Vignette (60% Matte Canvas)
 */
export const ArchitecturalBackdrop: React.FC<{
  theme: ThemePalette;
  cameraX?: number;
  cameraY?: number;
}> = ({ theme, cameraX = 0, cameraY = 0 }) => {
  return (
    <AbsoluteFill
      style={{
        backgroundColor: theme.canvasBg,
        overflow: 'hidden',
      }}
    >
      <svg
        width="100%"
        height="100%"
        style={{
          position: 'absolute',
          inset: 0,
          transform: `translate3d(${cameraX * 0.25}px, ${cameraY * 0.25}px, 0)`,
        }}
      >
        <defs>
          <pattern
            id="arch-grid"
            width="64"
            height="64"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 64 0 L 0 0 0 64"
              fill="none"
              stroke={theme.gridStroke}
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#arch-grid)" />
      </svg>
      <AbsoluteFill
        style={{
          background:
            theme.name === 'dark_architectural'
              ? 'radial-gradient(ellipse at 50% 45%, rgba(255,255,255,0.025) 0%, rgba(17,19,24,0.72) 85%)'
              : 'radial-gradient(ellipse at 50% 45%, rgba(255,255,255,0) 0%, rgba(22,25,32,0.06) 90%)',
          pointerEvents: 'none',
        }}
      />
    </AbsoluteFill>
  );
};

/**
 * 2.5D Perspective Editorial Card with subtle light sweep & idle breathing.
 */
export const EditorialCard: React.FC<{
  theme: ThemePalette;
  accent: string;
  enterFrame: number;
  width: number;
  height?: number;
  tiltY?: number;
  tiltX?: number;
  children: React.ReactNode;
}> = ({
  theme,
  accent,
  enterFrame,
  width,
  height,
  tiltY = -4,
  tiltX = 2,
  children,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const progress = spring({
    frame: Math.max(0, frame - enterFrame),
    fps,
    config: SPRINGS.crispCard,
  });

  const translateY = interpolate(progress, [0, 1], [38, 0]);
  const opacity = interpolate(progress, [0, 0.4, 1], [0, 0.9, 1]);
  const idleY = Math.sin((frame / fps) * Math.PI * 0.55) * 3;
  const sweepX = interpolate((frame - enterFrame) % 180, [0, 90, 180], [-120, 140, 140]);

  return (
    <div
      style={{
        width,
        height,
        position: 'relative',
        borderRadius: 18,
        backgroundColor: theme.cardBg,
        border: `1px solid ${theme.cardBorder}`,
        boxShadow: '0 28px 64px rgba(0, 0, 0, 0.45)',
        overflow: 'hidden',
        opacity,
        transform: `perspective(1400px) rotateY(${tiltY}deg) rotateX(${tiltX}deg) translate3d(0, ${translateY + idleY}px, 0)`,
      }}
    >
      {/* Subtle 1px top accent hairline */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 2,
          backgroundColor: accent,
          opacity: 0.85,
        }}
      />
      {/* Restrained Iman-style light sweep */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'linear-gradient(110deg, transparent 35%, rgba(255,255,255,0.04) 50%, transparent 65%)',
          transform: `translateX(${sweepX}%)`,
          pointerEvents: 'none',
        }}
      />
      {children}
    </div>
  );
};

/**
 * Editorial Masked Headline — crisp upward slide with serif emphasis support.
 */
export const EditorialHeadline: React.FC<{
  theme: ThemePalette;
  accent: string;
  eyebrow?: string;
  line1: string;
  emphasis?: string;
  enterFrame: number;
  fontSize?: number;
}> = ({ theme, accent, eyebrow, line1, emphasis, enterFrame, fontSize = 62 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const p = spring({
    frame: Math.max(0, frame - enterFrame),
    fps,
    config: SPRINGS.editorialClean,
  });

  const y = interpolate(p, [0, 1], [32, 0]);
  const opacity = interpolate(p, [0, 0.45, 1], [0, 1, 1]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, opacity, transform: `translateY(${y}px)` }}>
      {eyebrow ? (
        <div
          style={{
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: 20,
            fontWeight: 600,
            color: accent,
            letterSpacing: '0.04em',
          }}
        >
          {eyebrow}
        </div>
      ) : null}
      <div
        style={{
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize,
          fontWeight: 600,
          lineHeight: 1.12,
          color: theme.inkPrimary,
          letterSpacing: '-0.025em',
        }}
      >
        {line1}{' '}
        {emphasis ? (
          <span
            style={{
              fontFamily: 'Georgia, "Times New Roman", serif',
              fontStyle: 'italic',
              fontWeight: 400,
              color: accent,
            }}
          >
            {emphasis}
          </span>
        ) : null}
      </div>
    </div>
  );
};

/**
 * Animated SVG Callout Circle / Path using @remotion/paths evolvePath().
 * Zero CSS keyframes — 100% frame-deterministic.
 */
export const AnimatedCalloutCircle: React.FC<{
  x: number;
  y: number;
  width: number;
  height: number;
  stroke: string;
  enterFrame: number;
  durationFrames?: number;
}> = ({ x, y, width, height, stroke, enterFrame, durationFrames = 22 }) => {
  const frame = useCurrentFrame();
  const progress = interpolate(frame, [enterFrame, enterFrame + durationFrames], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const rx = Math.max(12, width / 2);
  const ry = Math.max(10, height / 2);
  const cx = x + rx;
  const cy = y + ry;
  const d = `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy}`;
  const evolved = evolvePath(progress, d);

  return (
    <svg
      width="100%"
      height="100%"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'visible' }}
    >
      <path
        d={d}
        fill="none"
        stroke={stroke}
        strokeWidth={3.5}
        strokeLinecap="round"
        strokeDasharray={evolved.strokeDasharray}
        strokeDashoffset={evolved.strokeDashoffset}
      />
    </svg>
  );
};

/**
 * Safe Real Asset Frame — always mounts via <Img> (never CSS background-image).
 */
export const SafeAssetImage: React.FC<{
  srcRel: string | null | undefined;
  fallbackLabel: string;
  theme: ThemePalette;
  style?: React.CSSProperties;
}> = ({ srcRel, fallbackLabel, theme, style }) => {
  if (!srcRel) {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: theme.canvasSurface,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: theme.inkMuted,
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: 22,
          padding: 24,
          textAlign: 'center',
          ...style,
        }}
      >
        {fallbackLabel}
      </div>
    );
  }
  return (
    <Img
      src={staticFile(srcRel)}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        display: 'block',
        ...style,
      }}
    />
  );
};

/**
 * Optional Toggleable Subtitles Overlay (default OFF; driven by Whisper word timestamps).
 */
export const SubtitleOverlay: React.FC<{
  words: WordTimestamp[];
  enabled: boolean;
  theme: ThemePalette;
}> = ({ words, enabled, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (!enabled || words.length === 0) return null;

  const nowSec = frame / fps;
  const activeIdx = words.findIndex((w) => nowSec >= w.startSec && nowSec <= w.endSec + 0.15);
  if (activeIdx < 0) return null;

  const windowStart = Math.max(0, activeIdx - 3);
  const windowEnd = Math.min(words.length, activeIdx + 5);
  const slice = words.slice(windowStart, windowEnd);

  return (
    <div
      style={{
        position: 'absolute',
        bottom: 44,
        left: '50%',
        transform: 'translateX(-50%)',
        maxWidth: 1180,
        padding: '14px 28px',
        borderRadius: 12,
        backgroundColor: 'rgba(17, 19, 24, 0.86)',
        border: `1px solid ${theme.cardBorder}`,
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 30,
        fontWeight: 500,
        color: '#F5F3EE',
        textAlign: 'center',
        lineHeight: 1.35,
      }}
    >
      {slice.map((w, i) => {
        const isCurrent = windowStart + i === activeIdx;
        return (
          <span
            key={`${w.startSec}-${i}`}
            style={{
              color: isCurrent ? theme.defaultAccent : '#F5F3EE',
              marginRight: 8,
            }}
          >
            {w.word}
          </span>
        );
      })}
    </div>
  );
};
