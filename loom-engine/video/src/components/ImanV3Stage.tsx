import React from 'react';
import {
  AbsoluteFill,
  Img,
  OffthreadVideo,
  interpolate,
  random,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { evolvePath } from '@remotion/paths';
import {
  Camera,
  CheckCircle,
  Clock,
  FileText,
  Lightning,
  Microphone,
  PhoneCall,
  ShieldCheck,
  Sparkle,
  Star,
  WarningCircle,
  type Icon,
} from '@phosphor-icons/react';
import { posterizeFrame } from '../camera/useNullCamera';
import { FrostedGlassPanel, ImanKineticHeadline } from './TactileStage';

export type V3SpeakerMode = 'HIDDEN_STORY' | 'A_ROLL_RETURN' | 'LOOM_BUBBLE_MACRO_UI';

export type SquircleIconName =
  | 'camera'
  | 'star'
  | 'bolt'
  | 'phone'
  | 'clock'
  | 'mic'
  | 'note'
  | 'shield'
  | 'check'
  | 'warn'
  | 'sparkle';

const ICON_MAP: Record<SquircleIconName, Icon> = {
  camera: Camera,
  star: Star,
  bolt: Lightning,
  phone: PhoneCall,
  clock: Clock,
  mic: Microphone,
  note: FileText,
  shield: ShieldCheck,
  check: CheckCircle,
  warn: WarningCircle,
  sparkle: Sparkle,
};

/**
 * 60/30/10 Amber/Obsidian background canvas with soft warm corner bloom,
 * subtle 44px architectural dot matrix, and 12fps drifting dust motes.
 */
export const ObsidianAmberCanvas: React.FC<{
  glowX?: string;
  glowY?: string;
  glowColor?: string;
  intensity?: number;
}> = ({ glowX = '22%', glowY = '24%', glowColor = '#D4A853', intensity = 0.22 }) => {
  const frame = useCurrentFrame();
  const stepped = posterizeFrame(frame, 2);

  const motes = React.useMemo(
    () =>
      Array.from({ length: 22 }, (_, i) => ({
        x: random(`mote-x-${i}`) * 1920,
        y: random(`mote-y-${i}`) * 1080,
        r: 1.4 + random(`mote-r-${i}`) * 2.4,
        speedX: (random(`mote-sx-${i}`) - 0.5) * 0.65,
        speedY: -0.25 - random(`mote-sy-${i}`) * 0.55,
        op: 0.14 + random(`mote-op-${i}`) * 0.28,
      })),
    [],
  );

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at ${glowX} ${glowY}, ${glowColor}${Math.round(intensity * 255)
          .toString(16)
          .padStart(2, '0')} 0%, #110E09 42%, #070605 100%)`,
        overflow: 'hidden',
      }}
    >
      {/* Architectural subtle dot grid */}
      <svg width={1920} height={1080} style={{ position: 'absolute', inset: 0, opacity: 0.28 }}>
        <defs>
          <pattern id="v3-dot-grid" width={42} height={42} patternUnits="userSpaceOnUse">
            <circle cx={1.5} cy={1.5} r={1.2} fill="rgba(242,232,223,0.16)" />
          </pattern>
        </defs>
        <rect width={1920} height={1080} fill="url(#v3-dot-grid)" />
      </svg>

      {/* Subtle ambient dust motes (quantized to 15fps for analog texture) */}
      <svg width={1920} height={1080} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
        {motes.map((m, idx) => {
          const cx = ((m.x + stepped * m.speedX) % 1920 + 1920) % 1920;
          const cy = ((m.y + stepped * m.speedY) % 1080 + 1080) % 1080;
          return <circle key={idx} cx={cx} cy={cy} r={m.r} fill="#F2E8DF" opacity={m.op} />;
        })}
      </svg>
    </AbsoluteFill>
  );
};

/**
 * 3D-tilted glowing squircle icon card (87LtRTPkFXs signature visual)
 * with pill caption underneath and optional synthetic cursor click.
 */
export const GlowingSquircleCard: React.FC<{
  icon: SquircleIconName;
  label: string;
  accent?: string;
  enterFrame: number;
  clickFrame?: number;
  size?: number;
  tiltDeg?: number;
}> = ({ icon, label, accent = '#D4A853', enterFrame, clickFrame, size = 132, tiltDeg = -4 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const local = Math.max(0, frame - enterFrame);
  const IconComp = ICON_MAP[icon];

  const pop = spring({
    frame: local,
    fps,
    config: { mass: 0.72, damping: 18, stiffness: 260 },
  });

  const clicked =
    clickFrame !== undefined && frame >= clickFrame
      ? interpolate(frame, [clickFrame, clickFrame + 3, clickFrame + 9], [1, 0.9, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 1;

  const opacity = interpolate(local, [0, 5], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const rippleProgress =
    clickFrame !== undefined && frame >= clickFrame
      ? interpolate(frame, [clickFrame, clickFrame + 16], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 0;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 14,
        opacity,
        transform: `perspective(900px) rotateY(${tiltDeg}deg) translateY(${(1 - pop) * 28}px) scale(${(0.76 + pop * 0.24) * clicked})`,
      }}
    >
      <div
        style={{
          position: 'relative',
          width: size,
          height: size,
          borderRadius: 28,
          background: `linear-gradient(155deg, ${accent}38 0%, rgba(18,15,11,0.92) 85%)`,
          border: `2px solid ${accent}BB`,
          boxShadow: `0 18px 44px rgba(0,0,0,0.65), 0 0 36px ${accent}44, inset 0 1px 0 rgba(255,255,255,0.22)`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <IconComp size={Math.round(size * 0.46)} weight="regular" color="#F7F1E8" />
        {rippleProgress > 0 && rippleProgress < 1 && (
          <div
            style={{
              position: 'absolute',
              inset: -8,
              borderRadius: 34,
              border: `2px solid ${accent}`,
              opacity: 1 - rippleProgress,
              transform: `scale(${1 + rippleProgress * 0.28})`,
            }}
          />
        )}
      </div>
      <div
        style={{
          padding: '8px 18px',
          borderRadius: 999,
          background: 'rgba(15, 13, 10, 0.88)',
          border: '1px solid rgba(242,232,223,0.18)',
          boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: 19,
          fontWeight: 600,
          letterSpacing: '0.01em',
          color: '#F2E8DF',
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </div>
    </div>
  );
};

/**
 * Hand-drawn curved arrow + editorial italic caption (87LtRTPkFXs keyframe reveal).
 */
export const CurvedCalloutArrow: React.FC<{
  enterFrame: number;
  label: string;
  direction?: 'left' | 'right';
  accent?: string;
}> = ({ enterFrame, label, direction = 'left', accent = '#F2E8DF' }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const progress = interpolate(frame, [enterFrame, enterFrame + 18], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const pathD =
    direction === 'left'
      ? 'M 180 110 Q 95 100, 26 24'
      : 'M 20 110 Q 105 100, 174 24';
  const evo = evolvePath(progress, pathD);

  const textProg = spring({
    frame: Math.max(0, frame - (enterFrame + 6)),
    fps,
    config: { mass: 0.8, damping: 22, stiffness: 220 },
  });

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: direction === 'left' ? 'flex-start' : 'flex-end',
        gap: 6,
      }}
    >
      <div
        style={{
          fontFamily: 'Georgia, "Playfair Display", serif',
          fontStyle: 'italic',
          fontSize: 34,
          fontWeight: 500,
          color: accent,
          textShadow: '0 4px 20px rgba(0,0,0,0.85)',
          opacity: textProg,
          transform: `translateY(${(1 - textProg) * 12}px)`,
          filter: `blur(${((1 - textProg) * 6).toFixed(1)}px)`,
        }}
      >
        {label}
      </div>
      <svg width={200} height={124} viewBox="0 0 200 124" style={{ filter: 'url(#iman-wobble)' }}>
        <path
          d={pathD}
          fill="none"
          stroke={accent}
          strokeWidth={2.6}
          strokeLinecap="round"
          strokeDasharray={evo.strokeDasharray}
          strokeDashoffset={evo.strokeDashoffset}
          opacity={0.9}
        />
      </svg>
    </div>
  );
};

/**
 * Illustrated Story Beat Scene:
 * Composites one isolated graphic-novel illustration (60% subject / 40% black negative space)
 * with continuous slow Ken Burns push-in, organic handheld drift, feathered vignette,
 * rack-focus blur when overlay stats arrive, and word-synced Frosted Glass + Squircle overlays.
 */
export const IllustratedStoryScene: React.FC<{
  imageRel: string;
  subjectSide: 'left' | 'right';
  eyebrow: string;
  line1: string;
  emphasis: string;
  accent?: string;
  metricBadge?: { value: string; label: string; triggerLocalFrame?: number };
  squircles?: Array<{ icon: SquircleIconName; label: string; localFrame: number; clickOffset?: number }>;
  comparison?: { leftTop: string; leftSub: string; rightTop: string; rightSub: string; splitFrame: number };
  curvedNote?: { label: string; localFrame: number };
  durationFrames: number;
}> = ({
  imageRel,
  subjectSide,
  eyebrow,
  line1,
  emphasis,
  accent = '#D4A853',
  metricBadge,
  squircles,
  comparison,
  curvedNote,
  durationFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const kbScale = interpolate(frame, [0, Math.max(1, durationFrames - 1)], [1.0, 1.09], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const driftX = Math.sin((frame / fps) * 0.9) * 10;
  const driftY = Math.cos((frame / fps) * 0.65) * 6;

  // Rack focus softly dims/blurs the illustration slightly once key cards arrive
  const triggerF = metricBadge?.triggerLocalFrame ?? (squircles?.[0]?.localFrame ?? 9999);
  const rackProg =
    triggerF < 9000
      ? interpolate(frame, [triggerF, triggerF + 14], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 0;
  const imgBlur = rackProg * 2.2;
  const imgOpacity = interpolate(frame, [0, 8], [0.25, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  }) * (1 - rackProg * 0.16);

  const negIsLeft = subjectSide === 'right';
  const headlineLeft = negIsLeft ? 92 : 980;
  const gradientDir = negIsLeft
    ? 'linear-gradient(90deg, #070605 0%, #070605 34%, rgba(7,6,5,0.45) 60%, rgba(7,6,5,0.12) 100%)'
    : 'linear-gradient(270deg, #070605 0%, #070605 34%, rgba(7,6,5,0.45) 60%, rgba(7,6,5,0.12) 100%)';

  return (
    <AbsoluteFill>
      <ObsidianAmberCanvas
        glowX={subjectSide === 'left' ? '26%' : '74%'}
        glowY="42%"
        glowColor={accent}
        intensity={0.22}
      />

      {/* Graphic-novel illustration layer with 2.5D Ken Burns + subtle rack focus */}
      <AbsoluteFill style={{ overflow: 'hidden' }}>
        <Img
          src={staticFile(imageRel)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            opacity: imgOpacity,
            transform: `translate3d(${driftX.toFixed(1)}px, ${driftY.toFixed(1)}px, 0) scale(${kbScale.toFixed(4)})`,
            filter: imgBlur > 0.1 ? `blur(${imgBlur.toFixed(1)}px)` : undefined,
            mixBlendMode: 'screen',
          }}
        />
      </AbsoluteFill>

      {/* Guaranteed negative-space dark feathering so typography pops with AAA contrast */}
      <AbsoluteFill style={{ background: gradientDir }} />

      {/* Negative-space typography + word-synced HUD stack */}
      <div
        style={{
          position: 'absolute',
          left: headlineLeft,
          top: 150,
          width: 840,
          display: 'flex',
          flexDirection: 'column',
          gap: 34,
          zIndex: 10,
        }}
      >
        <ImanKineticHeadline
          eyebrow={eyebrow}
          line1={line1}
          emphasis={emphasis}
          accent={accent}
          enterFrame={4}
          fontSize={62}
        />

        {metricBadge && (
          <div
            style={{
              opacity: interpolate(
                frame,
                [metricBadge.triggerLocalFrame ?? 18, (metricBadge.triggerLocalFrame ?? 18) + 8],
                [0, 1],
                { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
              ),
            }}
          >
            <FrostedGlassPanel
              width={560}
              accent={accent}
              enterFrame={metricBadge.triggerLocalFrame ?? 18}
            >
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 20 }}>
                <span
                  style={{
                    fontFamily: 'Inter, system-ui, sans-serif',
                    fontSize: 48,
                    fontWeight: 800,
                    color: accent,
                    letterSpacing: '-0.02em',
                  }}
                >
                  {metricBadge.value}
                </span>
                <span
                  style={{
                    fontFamily: 'Inter, system-ui, sans-serif',
                    fontSize: 22,
                    fontWeight: 500,
                    color: '#E6DEC8',
                    lineHeight: 1.3,
                  }}
                >
                  {metricBadge.label}
                </span>
              </div>
            </FrostedGlassPanel>
          </div>
        )}

        {comparison && (
          <div style={{ display: 'flex', gap: 22, marginTop: 6 }}>
            <FrostedGlassPanel width={290} accent="#5FA87C" enterFrame={Math.max(4, comparison.splitFrame - 30)}>
              <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 42, fontWeight: 800, color: '#5FA87C' }}>
                {comparison.leftTop}
              </div>
              <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 19, color: '#D7D2C8', marginTop: 4 }}>
                {comparison.leftSub}
              </div>
            </FrostedGlassPanel>
            <FrostedGlassPanel width={290} accent="#D96B5A" enterFrame={comparison.splitFrame}>
              <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 42, fontWeight: 800, color: '#D96B5A' }}>
                {comparison.rightTop}
              </div>
              <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 19, color: '#D7D2C8', marginTop: 4 }}>
                {comparison.rightSub}
              </div>
            </FrostedGlassPanel>
          </div>
        )}

        {squircles && squircles.length > 0 && (
          <div style={{ display: 'flex', gap: 28, marginTop: 10 }}>
            {squircles.map((sq, idx) => (
              <GlowingSquircleCard
                key={idx}
                icon={sq.icon}
                label={sq.label}
                accent={accent}
                enterFrame={sq.localFrame}
                clickFrame={sq.clickOffset !== undefined ? sq.localFrame + sq.clickOffset : undefined}
                size={112}
                tiltDeg={idx % 2 === 0 ? -4 : 4}
              />
            ))}
          </div>
        )}

        {curvedNote && (
          <div style={{ marginTop: 8 }}>
            <CurvedCalloutArrow
              enterFrame={curvedNote.localFrame}
              label={curvedNote.label}
              direction={negIsLeft ? 'right' : 'left'}
              accent="#F2E8DF"
            />
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

/**
 * Recurring Leather Contractor Fieldbook Chapter Motif (CH-00 -> CH-06).
 * Keeps the exact same physical object across the entire 4:50 edit for instant viewer orientation.
 */
export const FieldbookChapterScene: React.FC<{
  mode: 'open_intro' | 'chapter_reveal';
  chapterNum: string;
  chapterTitle: string;
  subtitle: string;
  accent?: string;
  durationFrames: number;
}> = ({ mode, chapterNum, chapterTitle, subtitle, accent = '#D4A853', durationFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const openBlend =
    mode === 'open_intro'
      ? interpolate(frame, [10, 26], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
      : 1;
  const zoomScale =
    mode === 'open_intro'
      ? interpolate(frame, [0, Math.max(1, durationFrames - 1)], [1.0, 1.12], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : interpolate(frame, [0, Math.max(1, durationFrames - 1)], [1.14, 1.24], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });

  const inkReveal = spring({
    frame: Math.max(0, frame - (mode === 'open_intro' ? 20 : 6)),
    fps,
    config: { mass: 0.85, damping: 22, stiffness: 210 },
  });

  return (
    <AbsoluteFill>
      <ObsidianAmberCanvas glowX="50%" glowY="48%" glowColor={accent} intensity={0.26} />

      {mode === 'open_intro' && (
        <Img
          src={staticFile('stories/00_fieldbook_closed.png')}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            opacity: 1 - openBlend,
            transform: `scale(${zoomScale.toFixed(4)})`,
          }}
        />
      )}

      <Img
        src={staticFile('stories/00_fieldbook_open.png')}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          opacity: openBlend,
          transform: `scale(${zoomScale.toFixed(4)})`,
        }}
      />

      {/* Crisp inked chapter overlay written directly onto the warm parchment */}
      <AbsoluteFill
        style={{
          alignItems: 'center',
          justifyContent: 'center',
          opacity: inkReveal,
        }}
      >
        <div
          style={{
            width: 520,
            padding: '20px 28px',
            transform: `translateY(${(1 - inkReveal) * 16}px) rotate(-1.5deg)`,
            filter: `blur(${((1 - inkReveal) * 5).toFixed(1)}px)`,
            mixBlendMode: 'multiply',
          }}
        >
          <div
            style={{
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: 16,
              fontWeight: 800,
              letterSpacing: '0.2em',
              color: '#8B5A12',
              textTransform: 'uppercase',
            }}
          >
            {chapterNum}
          </div>
          <div
            style={{
              fontFamily: 'Georgia, "Playfair Display", serif',
              fontStyle: 'italic',
              fontSize: 48,
              fontWeight: 600,
              color: '#17130E',
              lineHeight: 1.12,
              marginTop: 8,
            }}
          >
            {chapterTitle}
          </div>
          <div
            style={{
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: 20,
              fontWeight: 500,
              color: '#4E4438',
              marginTop: 10,
            }}
          >
            {subtitle}
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/**
 * Type 2 Dynamic Conceptual Design (`DYN-01`):
 * Pure black concentric hub dissolving 6 scattered monochrome software tools
 * into one glowing Nordic-Omni core.
 */
export const KillBloatHubScene: React.FC<{
  companyName: string;
  accent?: string;
  durationFrames: number;
}> = ({ companyName, accent = '#D4A853', durationFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const bloatItems = [
    { label: 'Old CRM', angle: -155, radius: 520 },
    { label: 'Spreadsheets', angle: -115, radius: 480 },
    { label: 'Manual Invoices', angle: -25, radius: 520 },
    { label: 'Voicemail', angle: 25, radius: 500 },
    { label: 'Sticky Notes', angle: 140, radius: 490 },
    { label: 'Dashboard Chaos', angle: 175, radius: 520 },
  ];

  const implode = interpolate(frame, [28, Math.min(durationFrames - 20, 180)], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const coreSpring = spring({
    frame: Math.max(0, frame - 8),
    fps,
    config: { mass: 0.9, damping: 20, stiffness: 180 },
  });

  return (
    <AbsoluteFill>
      <ObsidianAmberCanvas glowX="50%" glowY="50%" glowColor={accent} intensity={0.3} />

      {/* Expanding subtle concentric topographic rings */}
      <svg width={1920} height={1080} style={{ position: 'absolute', inset: 0 }}>
        {[170, 290, 420, 560].map((r, i) => (
          <circle
            key={i}
            cx={960}
            cy={540}
            r={r + Math.sin((frame / fps) * 1.8 + i) * 6}
            fill="none"
            stroke={accent}
            strokeWidth={1.2}
            opacity={0.18 - i * 0.03}
          />
        ))}
      </svg>

      {/* Monochrome peripheral bloat imploding inward */}
      {bloatItems.map((item, i) => {
        const rad = (item.angle * Math.PI) / 180;
        const dist = item.radius * (1 - implode * 0.85);
        const x = 960 + Math.cos(rad) * dist;
        const y = 540 + Math.sin(rad) * dist;
        const op = interpolate(implode, [0.55, 0.95], [0.62, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });

        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: x - 110,
              top: y - 28,
              width: 220,
              height: 56,
              borderRadius: 16,
              background: 'rgba(34,36,40,0.68)',
              border: '1px solid rgba(255,255,255,0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: 'Inter, sans-serif',
              fontSize: 18,
              fontWeight: 600,
              color: '#9A9EA6',
              opacity: op,
              transform: `scale(${1 - implode * 0.5})`,
            }}
          >
            {item.label}
          </div>
        );
      })}

      {/* Central glowing Nordic-Omni Core */}
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 22,
            transform: `scale(${0.75 + coreSpring * 0.25})`,
            opacity: coreSpring,
          }}
        >
          <div
            style={{
              padding: '28px 46px',
              borderRadius: 32,
              background: `linear-gradient(145deg, ${accent}38 0%, rgba(16,13,9,0.94) 85%)`,
              border: `2px solid ${accent}`,
              boxShadow: `0 0 80px ${accent}55, 0 24px 60px rgba(0,0,0,0.75)`,
              textAlign: 'center',
            }}
          >
            <div
              style={{
                fontFamily: 'Inter, system-ui, sans-serif',
                fontSize: 16,
                fontWeight: 800,
                letterSpacing: '0.22em',
                color: accent,
                textTransform: 'uppercase',
              }}
            >
              ONE PRIVATE ASSISTANT · {companyName.toUpperCase()}
            </div>
            <div
              style={{
                fontFamily: 'Georgia, "Playfair Display", serif',
                fontStyle: 'italic',
                fontSize: 52,
                fontWeight: 500,
                color: '#F6F2EA',
                marginTop: 8,
              }}
            >
              Talk to it like someone on your team.
            </div>
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/**
 * Clean 3-Mode Speaker Layer:
 * - HIDDEN_STORY: 1x1 offscreen (100% hidden while narration audio continues uninterrupted)
 * - A_ROLL_RETURN: Full-screen framed A-roll with warm amber vignette & lower-third serif pill
 * - LOOM_BUBBLE_MACRO_UI: Locked 224x224 brass-ringed circular Loom bubble (bottom-left)
 */
export const V3SpeakerLayer: React.FC<{
  src: string;
  mode: V3SpeakerMode;
  accent?: string;
  lowerThirdTitle?: string;
  lowerThirdSubtitle?: string;
  aRollEnterFrame?: number;
}> = ({ src, mode, accent = '#D4A853', lowerThirdTitle, lowerThirdSubtitle, aRollEnterFrame = 0 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const barSpring = spring({
    frame: Math.max(0, frame - aRollEnterFrame - 4),
    fps,
    config: { mass: 0.78, damping: 20, stiffness: 240 },
  });

  const isARoll = mode === 'A_ROLL_RETURN';
  const isBubble = mode === 'LOOM_BUBBLE_MACRO_UI';

  const scaleIn = isARoll
    ? interpolate(frame - aRollEnterFrame, [0, 12], [1.05, 1.0], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      })
    : 1;

  const videoBoxStyle: React.CSSProperties = isARoll
    ? {
        position: 'absolute',
        left: 0,
        top: 0,
        width: 1920,
        height: 1080,
        borderRadius: 0,
        overflow: 'hidden',
        backgroundColor: '#070605',
        zIndex: 40,
        transform: `scale(${scaleIn.toFixed(4)})`,
      }
    : isBubble
      ? {
          position: 'absolute',
          left: 34,
          bottom: 34,
          width: 224,
          height: 224,
          borderRadius: 999,
          overflow: 'hidden',
          border: `3.5px solid ${accent}`,
          boxShadow: `0 18px 46px rgba(0,0,0,0.72), 0 0 28px ${accent}55`,
          zIndex: 55,
          backgroundColor: '#0A0907',
        }
      : {
          position: 'absolute',
          left: -20,
          top: -20,
          width: 2,
          height: 2,
          opacity: 0,
          overflow: 'hidden',
          pointerEvents: 'none',
          zIndex: 1,
        };

  return (
    <>
      <div style={videoBoxStyle}>
        <OffthreadVideo
          src={src}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
          }}
        />
      </div>

      {isARoll && (
        <AbsoluteFill style={{ zIndex: 42, pointerEvents: 'none' }}>
          <AbsoluteFill
            style={{
              background:
                'linear-gradient(180deg, rgba(7,6,5,0.12) 0%, rgba(7,6,5,0.0) 58%, rgba(7,6,5,0.78) 100%)',
            }}
          />
          {lowerThirdTitle && (
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 68,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
                opacity: barSpring,
                transform: `translateY(${(1 - barSpring) * 20}px)`,
              }}
            >
              <div
                style={{
                  padding: '14px 36px',
                  borderRadius: 14,
                  background: `linear-gradient(90deg, rgba(16,12,8,0.86) 0%, ${accent}44 50%, rgba(16,12,8,0.86) 100%)`,
                  border: `1.8px solid ${accent}`,
                  boxShadow: `0 10px 40px rgba(0,0,0,0.65), 0 0 32px ${accent}44`,
                  fontFamily: 'Georgia, "Playfair Display", serif',
                  fontSize: 36,
                  fontWeight: 600,
                  letterSpacing: '0.06em',
                  color: '#FFFFFF',
                  textTransform: 'uppercase',
                }}
              >
                {lowerThirdTitle}
              </div>
              {lowerThirdSubtitle && (
                <div
                  style={{
                    fontFamily: 'Inter, system-ui, sans-serif',
                    fontSize: 20,
                    fontWeight: 500,
                    color: '#EAE2D6',
                    textShadow: '0 2px 12px rgba(0,0,0,0.85)',
                  }}
                >
                  {lowerThirdSubtitle}
                </div>
              )}
            </div>
          )}
        </AbsoluteFill>
      )}
    </>
  );
};
