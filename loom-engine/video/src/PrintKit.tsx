import React, { CSSProperties as CSS } from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';
import captions from '../public/english.json';
const W = 1920,
  H = 1080,
  ink = '#19191a',
  paper = '#f5f2ea',
  red = '#c91d23',
  gold = '#f5af39';
const script = 'Sign, cursive',
  shadow = '0 24px 52px #0005,0 4px 8px #0003';
const asset = (n: string) => staticFile('opening/' + n);
const clip = (n: number) => Math.min(1, Math.max(0, n));
const ease = (t: number, d = 0, l = 0.52) => 1 - (1 - clip((t - d) / l)) ** 4;
const smooth = (t: number, d: number, l: number) => {
  const u = clip((t - d) / l);
  return u * u * (3 - 2 * u);
};
const pos = (left: number, top: number, width?: number, height?: number): CSS => ({
  position: 'absolute',
  left,
  top,
  width,
  height,
});
const pop = (u: number, angle = 0): CSS => ({
  opacity: clip(u * 2.3),
  transform: `translateY(${(1 - u) * 85}px) rotate(${angle}deg) scale(${0.93 + 0.07 * u})`,
});

const rough =
  'polygon(0 9%,5% 6%,4% 3%,24% 5%,54% 0,89% 3%,99% 1%,98% 12%,100% 17%,99% 67%,100% 74%,98% 82%,99% 97%,73% 94%,64% 99%,32% 95%,5% 100%,1% 94%,2% 85%,0 80%,1% 48%)';
const tear =
  'polygon(0 1%,9% 1.4%,14% 0,29% 1%,41% .4%,52% 1.2%,69% 0,81% 1%,98% .5%,100% 12%,99% 37%,100% 70%,99% 98.8%,88% 100%,73% 99%,49% 100%,39% 99%,26% 99.8%,11% 99%,1% 100%,0 81%,1% 62%,0 52%,1% 37%)';
const Mark = ({ children, u, color = red }: { children: React.ReactNode; u: number; color?: string }) => (
  <span
    style={{
      position: 'relative',
      display: 'inline-block',
      padding: '6px 34px 17px',
      color: color === gold ? ink : paper,
      whiteSpace: 'nowrap',
      clipPath: `inset(0 ${(1 - u) * 100}% 0 0)`,
    }}
  >
    <span style={{ ...pos(0, 0), width: '100%', height: '100%', background: color, clipPath: rough }} />
    <span style={{ position: 'relative' }}>{children}</span>
  </span>
);
const paperGrid = (light: boolean): CSS => {
  const l = light ? '#453c3022' : '#ffffff16';
  return {
    backgroundImage: `linear-gradient(${l} 1.5px,transparent 1.5px),linear-gradient(90deg,${l} 1.5px,transparent 1.5px)`,
    backgroundSize: '78px 78px',
  };
};
function Set({ t, light = false, warm = false }: { t: number; light?: boolean; warm?: boolean }) {
  return (
    <AbsoluteFill
      style={{
        overflow: 'hidden',
        background: light
          ? 'radial-gradient(ellipse at 46% 35%,#fffef9,#ede9df 74%,#d7d1c5)'
          : warm
            ? 'radial-gradient(ellipse at 40% 10%,#332c23,#151310 76%)'
            : 'radial-gradient(ellipse at 43% 35%,#333437,#161718 83%)',
      }}
    >
      <div
        style={{
          ...pos(-400, -410, 2750, 1950),
          ...paperGrid(light),
          transform: `perspective(2400px) rotateX(9deg) rotateZ(${warm ? 0 : -7 + t * 0.14}deg) translateX(${t * 5}px)`,
        }}
      >
        {Array.from({ length: 40 }, (_, i) => (
          <span
            key={i}
            style={{
              ...pos(78 + 312 * (i % 8) - 9, 234 + 312 * Math.floor(i / 8) - 15),
              color: light ? '#211d1755' : '#ffffff38',
              font: '26px Arial',
            }}
          >
            +
          </span>
        ))}
        <div
          style={{
            ...pos(240, 470, 2000, 31),
            background: 'repeating-linear-gradient(90deg,currentColor 0 1px,transparent 1px 11px)',
            opacity: 0.13,
            color: light ? ink : paper,
          }}
        />
      </div>
      {[0, 1].map((i) => (
        <div
          key={i}
          style={{
            ...pos(i ? 1810 + t * 11 : -145 + t * 8, i ? -115 + t * 19 : 820 + t * 12, 235, 285),
            filter: 'blur(11px)',
            background: 'linear-gradient(115deg,#121214 40%,#474747 40%,#343435 76%,#171718 76%)',
            boxShadow: shadow,
            transform: `rotate(${(i ? -1 : 1) * (32 + t * 2)}deg)`,
          }}
        />
      ))}
    </AbsoluteFill>
  );
}
const Print = ({
  url,
  x,
  y,
  w,
  h,
  a,
  u,
  label,
  gray = true,
}: {
  url: string;
  x: number;
  y: number;
  w: number;
  h: number;
  a: number;
  u: number;
  label?: string;
  gray?: boolean;
}) => (
  <div style={{ ...pos(x, y, w, h), filter: 'drop-shadow(2px 17px 17px #0005)', ...pop(u, a) }}>
    <div style={{ ...pos(0, 0, w, h), background: paper, clipPath: tear, padding: 22 }}>
      <Img
        src={url}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          filter: gray ? 'grayscale(1) contrast(1.13)' : 'none',
        }}
      />
      <div
        style={{
          position: 'absolute',
          inset: 22,
          background: 'radial-gradient(#0005 .8px,transparent 1.4px) 0 0 / 4px 4px',
        }}
      />
      {label === 'Genuine reviews' && (
        <div
          style={{
            ...pos(0, 120, w),
            textAlign: 'center',
            font: 'bold 220px Georgia',
            color: ink,
            opacity: 0.87,
          }}
        >
          “ ”
        </div>
      )}
      {label && (
        <span style={{ ...pos(0, h - 130, w), textAlign: 'center', fontSize: 43, letterSpacing: -1.8 }}>
          <Mark u={u} color={gold}>
            {label}
          </Mark>
        </span>
      )}
    </div>
  </div>
);
function Sub({ t }: { t: number }) {
  const cue = captions.find((c) => c.start <= t && c.end > t);
  if (!cue) return null;
  return (
    <div style={{ ...pos(0, 923, W), textAlign: 'center' }}>
      <span
        style={{
          display: 'inline-block',
          color: '#fffefa',
          fontWeight: 700,
          fontSize: 48,
          lineHeight: 1.24,
          letterSpacing: -1.15,
          background: '#101113f5',
          padding: '12px 32px 17px',
          borderRadius: 18,
          boxShadow: '0 5px 18px #0003',
        }}
      >
        {cue.text}
      </span>
    </div>
  );
}
export {
  W,
  H,
  ink,
  paper,
  red,
  gold,
  script,
  shadow,
  asset,
  clip,
  ease,
  smooth,
  pos,
  pop,
  rough,
  tear,
  Mark,
  Set,
  Print,
  Sub,
};
