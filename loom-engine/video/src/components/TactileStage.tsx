import React from 'react';
import {
  AbsoluteFill,
  Img,
  OffthreadVideo,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { evolvePath } from '@remotion/paths';
import { posterizeFrame } from '../camera/useNullCamera';

export type SpeakerMode = 'HIDDEN_STORY' | 'LOOM_BUBBLE_MACRO_UI';

/**
 * SVG Filter definitions for:
 * 1. Iman Gadzhi's signature subtle hand-drawn "Turbulent Displace" wobble (10 fps boil)
 * 2. Directional velocity-driven motion blur for whip-pan & punch-zoom match cuts
 */
export const ImanFilterDefs: React.FC<{ blurX: number; blurY: number }> = ({ blurX, blurY }) => {
  const frame = useCurrentFrame();
  const boilSeed = Math.floor(frame / 3) + 1;

  return (
    <svg width={0} height={0} style={{ position: 'absolute', pointerEvents: 'none' }}>
      <defs>
        <filter id="iman-wobble" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.018"
            numOctaves={2}
            seed={boilSeed}
            result="noise"
          />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale={1.8} />
        </filter>
        <filter id="iman-motion-blur" x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation={`${blurX.toFixed(1)} ${blurY.toFixed(1)}`} />
        </filter>
      </defs>
    </svg>
  );
};

/**
 * 12 fps stepped 35mm film grain + architectural vignette overlay.
 */
export const FilmGrainAndVignette: React.FC = () => {
  const frame = useCurrentFrame();
  const stepped = posterizeFrame(frame, 2);
  const shiftX = ((stepped * 37) % 120) - 60;
  const shiftY = ((stepped * 53) % 120) - 60;

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      {/* Soft radial vignette */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'radial-gradient(ellipse at 50% 48%, rgba(0,0,0,0) 56%, rgba(5,7,10,0.68) 100%)',
        }}
      />
      {/* Subtle 15 fps stepped tactile grain */}
      <svg
        width={1920}
        height={1080}
        style={{
          position: 'absolute',
          inset: 0,
          opacity: 0.055,
          mixBlendMode: 'overlay',
          transform: `translate(${shiftX}px, ${shiftY}px) scale(1.12)`,
        }}
      >
        <filter id="grain-tex">
          <feTurbulence type="fractalNoise" baseFrequency="0.82" numOctaves={2} seed={stepped % 17} />
        </filter>
        <rect width={1920} height={1080} filter="url(#grain-tex)" />
      </svg>
    </AbsoluteFill>
  );
};

/**
 * Iman Gadzhi Dual-Font Kinetic Headline (Inter Bold + Georgia Italic Accent + Trim-Path Underline).
 * Words stagger up smoothly with optional 10 fps subtle wobble on the emphasis word.
 */
export const ImanKineticHeadline: React.FC<{
  eyebrow?: string;
  line1: string;
  emphasis: string;
  accent?: string;
  align?: 'left' | 'center';
  enterFrame?: number;
  fontSize?: number;
}> = ({
  eyebrow,
  line1,
  emphasis,
  accent = '#D4A853',
  align = 'left',
  enterFrame = 0,
  fontSize = 68,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const local = Math.max(0, frame - enterFrame);
  const words = line1.split(' ');

  const underlineProgress = interpolate(local, [12, 34], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const underlinePath = 'M 4 14 Q 180 2, 396 12';
  const evolved = evolvePath(underlineProgress, underlinePath);

  const emphasisProg = spring({
    frame: Math.max(0, local - words.length * 3),
    fps,
    config: { mass: 0.9, damping: 20, stiffness: 210 },
  });

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: align === 'center' ? 'center' : 'flex-start',
        textAlign: align,
        gap: 12,
      }}
    >
      {eyebrow ? (
        <div
          style={{
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: 18,
            fontWeight: 700,
            letterSpacing: '0.24em',
            textTransform: 'uppercase',
            color: accent,
            opacity: interpolate(local, [0, 10], [0, 0.95], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            }),
          }}
        >
          {eyebrow}
        </div>
      ) : null}

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: align === 'center' ? 'center' : 'flex-start',
          columnGap: 16,
          rowGap: 6,
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize,
          fontWeight: 700,
          lineHeight: 1.08,
          letterSpacing: '-0.025em',
          color: '#F4F6FA',
        }}
      >
        {words.map((word, idx) => {
          const wProg = spring({
            frame: Math.max(0, local - idx * 3),
            fps,
            config: { mass: 0.85, damping: 22, stiffness: 230 },
          });
          return (
            <span
              key={`${word}-${idx}`}
              style={{
                display: 'inline-block',
                opacity: wProg,
                transform: `translateY(${(1 - wProg) * 28}px)`,
                textShadow: '0 8px 32px rgba(0,0,0,0.65)',
              }}
            >
              {word}
            </span>
          );
        })}
      </div>

      <div
        style={{
          position: 'relative',
          display: 'inline-block',
          opacity: emphasisProg,
          transform: `translateY(${(1 - emphasisProg) * 24}px)`,
        }}
      >
        <span
          style={{
            fontFamily: 'Georgia, "Playfair Display", serif',
            fontStyle: 'italic',
            fontSize: fontSize + 6,
            fontWeight: 500,
            color: accent,
            filter: 'url(#iman-wobble)',
            textShadow: `0 0 36px ${accent}44`,
          }}
        >
          {emphasis}
        </span>
        <svg
          width={400}
          height={20}
          viewBox="0 0 400 20"
          style={{ display: 'block', marginTop: 2, overflow: 'visible' }}
        >
          <path
            d={underlinePath}
            fill="none"
            stroke={accent}
            strokeWidth={3.5}
            strokeLinecap="round"
            strokeDasharray={evolved.strokeDasharray}
            strokeDashoffset={evolved.strokeDashoffset}
            style={{ filter: `drop-shadow(0 0 8px ${accent}99)` }}
          />
        </svg>
      </div>
    </div>
  );
};

/**
 * Iman Gadzhi Frosted-Glass Card that expands smoothly from a thin vertical/horizontal beam (scaleX 0.04 -> 1).
 */
export const FrostedGlassPanel: React.FC<{
  width: number;
  height?: number;
  accent?: string;
  enterFrame?: number;
  children: React.ReactNode;
}> = ({ width, height, accent = '#D4A853', enterFrame = 0, children }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const local = Math.max(0, frame - enterFrame);
  const expand = spring({
    frame: local,
    fps,
    config: { mass: 0.9, damping: 20, stiffness: 190 },
  });

  return (
    <div
      style={{
        width,
        height,
        borderRadius: 24,
        background: 'linear-gradient(145deg, rgba(22,26,34,0.86) 0%, rgba(12,15,21,0.92) 100%)',
        border: `1.5px solid ${accent}66`,
        boxShadow: `0 28px 70px rgba(0,0,0,0.65), inset 0 1px 0 rgba(255,255,255,0.12)`,
        backdropFilter: 'blur(18px)',
        transform: `scaleX(${0.04 + expand * 0.96}) translateY(${(1 - expand) * 18}px)`,
        opacity: interpolate(local, [0, 6], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        }),
        overflow: 'hidden',
      }}
    >
      {children}
    </div>
  );
};

/**
 * Full-Bleed 2x Macro UI Walkthrough Stage (fills 86-90% of 1920x1080!).
 * Tilts the real Nordic-Omni screenshot in 3D perspective and smoothly glides + punch-zooms
 * directly into the exact readable UI feature while a synthetic cursor clicks + highlights it.
 */
export const MacroUIWalkthrough: React.FC<{
  screenshotRel: string;
  badgeTitle: string;
  calloutText: string;
  accent?: string;
  /** Target zoom focal point (0..1 normalized in screenshot) */
  focusX: number;
  focusY: number;
  /** Peak zoom multiplier (e.g. 1.55 = super readable macro closeup!) */
  zoomScale?: number;
  tiltY?: number;
  durationFrames: number;
}> = ({
  screenshotRel,
  badgeTitle,
  calloutText,
  accent = '#D4A853',
  focusX,
  focusY,
  zoomScale = 1.55,
  tiltY = -6,
  durationFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Stage enters cleanly, holds 22 frames wide so user sees whole app, then macro-zooms smoothly onto target
  const zoomStart = 22;
  const zoomProg = spring({
    frame: Math.max(0, frame - zoomStart),
    fps,
    config: { mass: 1.3, damping: 26, stiffness: 110 },
  });

  const currentScale = 1.0 + (zoomScale - 1.0) * zoomProg;
  // Translate so (focusX, focusY) glides toward screen center as we zoom in
  const panX = (0.5 - focusX) * 1660 * zoomProg * 0.72;
  const panY = (0.5 - focusY) * 940 * zoomProg * 0.72;
  const rotY = tiltY * (1 - zoomProg * 0.55) + Math.sin(frame / fps * 0.7) * 0.8;
  const rotX = 3.5 * (1 - zoomProg * 0.5);

  // Synthetic cursor glides to focus point and clicks at zoomStart + 28
  const clickFrame = zoomStart + 28;
  const cursorGlide = spring({
    frame: Math.max(0, frame - (zoomStart + 6)),
    fps,
    config: { mass: 0.7, damping: 22, stiffness: 200 },
  });
  const curX = interpolate(cursorGlide, [0, 1], [1380, focusX * 1660]);
  const curY = interpolate(cursorGlide, [0, 1], [780, focusY * 940]);
  const clickPulse = interpolate(frame, [clickFrame, clickFrame + 18], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Floating callout pill fades in right after zoom settles
  const pillProg = spring({
    frame: Math.max(0, frame - (zoomStart + 18)),
    fps,
    config: { mass: 0.8, damping: 20, stiffness: 220 },
  });

  const highlightRing = evolvePath(
    interpolate(frame, [clickFrame - 4, clickFrame + 16], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    }),
    'M 8 8 H 272 V 88 H 8 Z',
  );

  // Subtle breathing float
  const floatY = Math.sin((frame / fps) * 1.1) * 4;

  return (
    <AbsoluteFill
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        perspective: 1600,
      }}
    >
      {/* Top minimal architectural context bar */}
      <div
        style={{
          position: 'absolute',
          top: 28,
          left: 56,
          right: 56,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          zIndex: 20,
        }}
      >
        <div
          style={{
            padding: '10px 20px',
            borderRadius: 999,
            backgroundColor: 'rgba(13,16,23,0.88)',
            border: `1px solid ${accent}66`,
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: 18,
            fontWeight: 700,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: accent,
          }}
        >
          {badgeTitle}
        </div>
        <div
          style={{
            padding: '10px 22px',
            borderRadius: 999,
            backgroundColor: 'rgba(13,16,23,0.88)',
            border: '1px solid rgba(255,255,255,0.14)',
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: 20,
            fontWeight: 600,
            color: '#F4F6FA',
            opacity: pillProg,
            transform: `translateY(${(1 - pillProg) * 12}px)`,
          }}
        >
          {calloutText}
        </div>
      </div>

      {/* 88%-frame 3D tilted macro UI viewport */}
      <div
        style={{
          width: 1660,
          height: 940,
          marginTop: 34,
          borderRadius: 24,
          overflow: 'hidden',
          border: `2px solid ${accent}55`,
          boxShadow: `0 40px 100px rgba(0,0,0,0.82), 0 0 60px ${accent}18`,
          backgroundColor: '#0D1016',
          transform: `translateY(${floatY}px) rotateY(${rotY.toFixed(2)}deg) rotateX(${rotX.toFixed(2)}deg)`,
          transformStyle: 'preserve-3d',
          position: 'relative',
        }}
      >
        <div
          style={{
            width: 1660,
            height: 940,
            position: 'relative',
            transform: `translate3d(${panX.toFixed(1)}px, ${panY.toFixed(1)}px, 0) scale(${currentScale.toFixed(4)})`,
            transformOrigin: 'center center',
          }}
        >
          <Img
            src={staticFile(screenshotRel)}
            style={{
              width: 1660,
              height: 940,
              objectFit: 'cover',
              objectPosition: 'top center',
            }}
          />

          {/* Glowing animated highlight box around focal target */}
          <svg
            width={280}
            height={96}
            viewBox="0 0 280 96"
            style={{
              position: 'absolute',
              left: focusX * 1660 - 140,
              top: focusY * 940 - 48,
              overflow: 'visible',
              pointerEvents: 'none',
            }}
          >
            <path
              d="M 8 8 H 272 V 88 H 8 Z"
              fill={`${accent}14`}
              stroke={accent}
              strokeWidth={3}
              strokeDasharray={highlightRing.strokeDasharray}
              strokeDashoffset={highlightRing.strokeDashoffset}
              style={{ filter: `drop-shadow(0 0 12px ${accent})` }}
            />
          </svg>

          {/* Synthetic vector cursor + tactile click ripple */}
          {frame >= zoomStart + 4 && frame < durationFrames - 6 ? (
            <div
              style={{
                position: 'absolute',
                left: curX,
                top: curY,
                pointerEvents: 'none',
              }}
            >
              {clickPulse > 0 && clickPulse < 1 ? (
                <div
                  style={{
                    position: 'absolute',
                    left: -26,
                    top: -26,
                    width: 52,
                    height: 52,
                    borderRadius: 999,
                    border: `2.5px solid ${accent}`,
                    transform: `scale(${0.4 + clickPulse * 1.4})`,
                    opacity: 1 - clickPulse,
                  }}
                />
              ) : null}
              <svg width={32} height={32} viewBox="0 0 32 32" style={{ filter: 'drop-shadow(0 4px 8px rgba(0,0,0,0.7))' }}>
                <path
                  d="M4 3 L4 26 L10.5 20.5 L15 29 L18.5 27.2 L14 18.8 L22.5 18.8 Z"
                  fill="#FFFFFF"
                  stroke="#0B0D12"
                  strokeWidth={2}
                />
              </svg>
            </div>
          ) : null}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * STRICT SPEAKER LAYER:
 * - HIDDEN_STORY: 100% hidden (1px offscreen mount so audio stays frame-locked and continuous)
 * - LOOM_BUBBLE_MACRO_UI: Locked 224x224 rounded Loom bubble in bottom-left with warm brass ring.
 * NEVER renders full-screen talking head.
 */
export const StrictLoomBubbleLayer: React.FC<{
  src: string;
  mode: SpeakerMode;
  accent?: string;
}> = ({ src, mode, accent = '#D4A853' }) => {
  const isVisible = mode === 'LOOM_BUBBLE_MACRO_UI';

  return (
    <div
      style={
        isVisible
          ? {
              position: 'absolute',
              left: 34,
              bottom: 34,
              width: 224,
              height: 224,
              borderRadius: 999,
              overflow: 'hidden',
              border: `3.5px solid ${accent}`,
              boxShadow: '0 22px 54px rgba(0,0,0,0.78), 0 0 28px rgba(212,168,83,0.22)',
              zIndex: 50,
            }
          : {
              position: 'absolute',
              left: -20,
              top: -20,
              width: 2,
              height: 2,
              opacity: 0,
              pointerEvents: 'none',
            }
      }
    >
      <OffthreadVideo
        src={src}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
        }}
      />
    </div>
  );
};
