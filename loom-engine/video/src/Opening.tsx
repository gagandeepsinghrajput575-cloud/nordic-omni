import React, { CSSProperties as CSS } from 'react';
import {
  AbsoluteFill,
  Img,
  OffthreadVideo,
  Composition,
  registerRoot,
  staticFile,
  useCurrentFrame,
  delayRender,
  continueRender,
  cancelRender,
} from 'remotion';
import pilot from '../public/prospect/heide-aps/render_props.json';

import { buildMasterWordCues } from './timeline/wordSync';

import {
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
} from './PrintKit';
const cues = buildMasterWordCues();
function Phone({ t, name }: { t: number; name: string }) {
  const push = smooth(t, 3.23, 0.88),
    settle = smooth(t, 4.36, 1.32),
    typing = clip((t - 3.99) / 1.44);
  const z = 60 + t * 16 + push * 1000 - settle * 710;
  const reveal = smooth(t, 3.5, 0.45);
  return (
    <div
      style={{
        ...pos(620 + 138 * push - 430 * settle, 248 - 87 * push - 20 * settle, 400, 752),
        transform: `translateZ(${z}px) scale(${0.84 + 0.16 * push - 0.09 * settle}) rotateY(${-12 + 13 * push - 14 * settle}deg) rotateZ(${-6 + 6 * push - 10 * settle}deg)`,
        borderRadius: 64,
        border: '4px solid #696969',
        background: '#09090a',
        boxShadow: '-9px 10px 0 #252527,-13px 14px 2px #101010,-25px 47px 55px #0009',
        padding: 10,
      }}
    >
      <div
        style={{
          position: 'relative',
          height: '100%',
          borderRadius: 52,
          background: 'linear-gradient(117deg,#303135,#15161a)',
          textAlign: 'center',
          color: '#fff',
          fontWeight: 700,
        }}
      >
        <div style={{ ...pos(123, 12, 126, 34), borderRadius: 20, background: '#090909' }} />
        <div style={{ ...pos(32, 20), fontSize: 17 }}>9:41</div>
        <div style={{ ...pos(286, 25, 39, 13), borderRadius: 4, background: '#eee' }} />
        <div
          style={{
            ...pos(138, 136, 96, 96),
            borderRadius: 60,
            background: 'conic-gradient(from -60deg,#e94837 0 33%,#f9bd0b 33% 66%,#37a457 66%)',
            transform: `rotate(${-15 + 15 * push}deg)`,
          }}
        >
          <div
            style={{
              position: 'absolute',
              inset: 23,
              borderRadius: 35,
              border: '5px solid #fff',
              background: '#4786eb',
            }}
          />
        </div>
        <div style={{ ...pos(0, 244, 372), font: 'bold 60px Arial', letterSpacing: -3 }}>
          {[...'Google'].map((v, i) => (
            <span
              key={i}
              style={{ color: ['#5495fa', '#ef5549', '#f8bc15', '#5495fa', '#45b268', '#ef5549'][i] }}
            >
              {v}
            </span>
          ))}
        </div>
        <div
          style={{
            ...pos(16, 344, 340, 69),
            padding: '0 18px',
            display: 'flex',
            alignItems: 'center',
            borderRadius: 38,
            background: '#414247',
            textAlign: 'left',
            fontSize: reveal > 0.5 ? Math.min(30, 440 / name.length) : 23,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
          }}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" style={{ marginRight: 12 }}>
            <path
              d="M17 17l6 6M18 10a8 8 0 1 1-16 0a8 8 0 1 1 16 0"
              fill="none"
              stroke="#eee"
              strokeWidth={2}
            />
          </svg>
          {reveal < 0.5 ? 'Search Google' : name.slice(0, Math.ceil(name.length * typing))}
          {name.length > 0 && reveal > 0.5 && typing < 1 && <b style={{ background: '#ccc', width: 2, height: 30 }} />}
        </div>
        <div
          style={{
            ...pos(255, 360, 40, 40),
            border: '2px solid white',
            opacity: ease(t, 3.05, 0.17) * (1 - push),
            borderRadius: '50%',
            transform: `scale(${1 + push * 3})`,
          }}
        />
        <div style={{ ...pos(101, 706, 170, 6), background: '#eee', borderRadius: 10 }} />
      </div>
    </div>
  );
}
function Referral({ t, name }: { t: number; name: string }) {
  const push = smooth(t, 3.25, 0.88),
    settle = smooth(t, 4.36, 1.32),
    out = smooth(t, 6.96, 0.33);
  return (
    <AbsoluteFill style={{ perspective: 1900, transform: `translateX(${-W * out}px)` }}>
      <Set t={t} />
      <AbsoluteFill style={{ opacity: settle }}>
        <Set light t={t} />
      </AbsoluteFill>
      <div
        style={{
          ...pos(24, 88, 660, 865),
          opacity: 1 - push,
          transform: `translateZ(${-75 + push * 550}px) rotateZ(${-1 + t * 1.25}deg) translateX(${-push * 300}px)`,
          filter: 'drop-shadow(6px 33px 26px #0009)',
        }}
      >
        <Img
          src={asset('neighbours.jpg')}
          style={{ width: 675, clipPath: 'polygon(0 13%,87.8% 0%,95.7% 23%,79% 24%,89% 90%,27.5% 100%)' }}
        />
      </div>
      <div
        style={{
          ...pos(1004 + push * 600, 232, 876),
          color: paper,
          transform: `translateZ(${t * 23}px) rotate(-7deg)`,
          opacity: 1 - push,
          fontSize: 95,
          letterSpacing: -5,
          lineHeight: 1.06,
        }}
      >
        <div style={{ fontFamily: script, fontSize: 123, fontWeight: 400, letterSpacing: -2 }}>
          It starts with
        </div>
        <div style={{ margin: '18px 0 14px 8px' }}>a personal</div>
        <div style={{ marginLeft: -12, fontSize: 128, position: 'relative' }}>
          <span style={{ ...pos(34, 6), opacity: t > 2.35 ? 0 : 1 }}>referral.</span>
          <Mark u={ease(t, 1.79, 0.55)}>referral.</Mark>
        </div>
      </div>
      <Phone t={t} name={name} />
      <div
        style={{
          ...pos(845, 225, 1020),
          color: ink,
          lineHeight: 1.08,
          letterSpacing: -5,
          fontSize: 106,
          ...pop(ease(t, 4.79, 0.7), -5),
        }}
      >
        <div style={{ fontFamily: script, fontSize: 128, fontWeight: 400, letterSpacing: -2 }}>
          Even referrals
        </div>
        <div style={{ margin: '12px 0 15px', ...pop(ease(t, 5.28)) }}>search you on</div>
        <div style={{ marginLeft: -25, fontSize: 121 }}>
          <Mark u={ease(t, 5.94, 0.43)}>Google first.</Mark>
        </div>
      </div>
    </AbsoluteFill>
  );
}
function Jobs({ t, p }: { t: number; p: string[] }) {
  const select = smooth(t, 9.43, 0.87),
    end = smooth(t, 12.29, 0.64);
  return (
    <AbsoluteFill
      style={{ perspective: 1900, transform: `translateX(${W * (1 - smooth(t, 6.96, 0.33))}px)` }}
    >
      <Set t={t - 7} light />
      <div
        style={{
          ...pos(0, 95, W),
          textAlign: 'center',
          fontSize: 114,
          letterSpacing: -6,
          lineHeight: 1.15,
          opacity: 1 - end,
        }}
      >
        <span style={{ fontFamily: script, letterSpacing: -1, fontWeight: 400, marginRight: 36 }}>
          More work
        </span>
        <span style={{ opacity: ease(t, 8.88) }}>or a better fit?</span>
      </div>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          transform: `translateZ(${-55 - 134 * select}px) translateX(${-235 * end}px)`,
          opacity: (1 - 0.41 * select) * (1 - end),
        }}
      >
        <Print x={188} y={306} w={732} h={530} a={-5 + t * 0.16} u={ease(t, 7.06, 0.78)} url={p[1]} />
      </div>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          transform: `translateZ(${-210 + 300 * select + 35 * end}px) translateX(${28 * end}px) translateY(${-100 * end}px)`,
        }}
      >
        <Print
          x={987}
          y={320}
          w={695}
          h={505}
          a={5 - select * 2 - end * 6}
          u={ease(t, 8.42, 0.69)}
          url={p[0]}
        />
        <svg style={{ ...pos(1510, 288, 223, 193) }} viewBox="0 0 200 170">
          <path
            d="M7 80Q44 98 71 140Q136 44 192 9"
            pathLength="1"
            strokeDasharray="1"
            strokeDashoffset={1 - ease(t, 10.28, 0.6)}
            stroke="#d7961b"
            strokeWidth="18"
            fill="none"
          />
        </svg>
      </div>
      <div
        style={{
          ...pos(197, 277, 820),
          letterSpacing: -5,
          lineHeight: 1.03,
          fontSize: 111,
          ...pop(end, -4),
        }}
      >
        <div style={{ font: '122px Sign', letterSpacing: -3 }}>How you</div>show up
        <div style={{ marginLeft: -21, fontSize: 91, marginTop: 18 }}>
          <Mark color={gold} u={ease(t, 13.51)}>
            really matters.
          </Mark>
        </div>
      </div>
    </AbsoluteFill>
  );
}
function Proof({ t, p }: { t: number; p: string[] }) {
  const time = smooth(t, 20.64, 0.65),
    pull = smooth(t, 19.3, 1.65);
  const points = [cues.proofPhotos - 0.48, cues.proofReviews - 0.12, cues.proofResponsive - 0.07];
  return (
    <AbsoluteFill style={{ perspective: 2000, opacity: ease(t, 14.68, 0.28) }}>
      <Set t={t - 15} warm />
      <div
        style={{
          ...pos(0, 102, W),
          textAlign: 'center',
          fontSize: 110,
          lineHeight: 1,
          letterSpacing: -5,
          color: paper,
          ...pop(ease(t, 14.68), -1),
        }}
      >
        {time < 0.5 ? (
          <div style={{ opacity: 1 - 2 * time }}>
            An <span style={{ font: '133px Sign', letterSpacing: -1, color: gold }}>active</span> profile
          </div>
        ) : (
          <div style={{ opacity: 2 * time - 1 }}>
            Finding the <span style={{ font: '133px Sign', letterSpacing: -1, color: gold }}>time</span>{' '}
            to do it.
          </div>
        )}
      </div>
      {['Project photos', 'Genuine reviews', 'Fast replies'].map((label, i) => {
        const u = ease(t, points[i], 0.68),
          focus = smooth(t, points[i], 0.48) * (1 - smooth(t, points[i] + 0.73, 0.55));
        return (
          <div
            key={label}
            style={{
              position: 'absolute',
              inset: 0,
              transform: `translateZ(${110 * focus - 38 * pull + 12 * (t - 18)}px) translateY(${22 * pull - 27 * focus}px)`,
            }}
          >
            <Print
              x={160 + 548 * i}
              y={318}
              w={505}
              h={553}
              a={[-3, 1, 3][i] + (1 - u) * 12}
              u={u}
              url={[p[0], p[2], asset('rotary.jpg')][i]}
              label={label}
            />
          </div>
        );
      })}
      <div
        style={{
          ...pos(-210 + (t - 15) * 42, 887, 720, 122),
          transform: 'rotate(9deg)',
          background:
            'repeating-linear-gradient(90deg,#37231277 0 2px,transparent 2px 17px) 0 0 / 100% 37px no-repeat,linear-gradient(#d9b172,#8d6635)',
          filter: 'blur(5px)',
          boxShadow: shadow,
        }}
      />
    </AbsoluteFill>
  );
}
function Press({ t }: { t: number }) {
  const a = t - 23.45,
    frame = Math.round(t * 30) - 827,
    height = frame < 0 ? 1 - clip((frame + 10) / 10) ** 3 : clip((frame - 1) / 8) ** 1.7,
    compression = frame < 0 ? 0 : Math.exp(-frame / 1.6) * Math.cos(frame * 1.6);
  return (
    <AbsoluteFill style={{ perspective: 2000 }}>
      <Set t={a} light />
      <div
        style={{
          ...pos(204, 48, 1495, 855),
          filter: 'drop-shadow(6px 17px 17px #0003)',
          transform: `translateZ(${a * 19}px) rotate(${-3 + a * 0.47}deg) scale(${0.75 + 0.25 * ease(a)})`,
        }}
      >
        <Img
          src={asset('news.jpg')}
          style={{
            width: '100%',
            height: '100%',
            clipPath:
              'polygon(4% 13%,31% 2%,33% 13%,65% 2%,66% 9%,93% 15%,91% 38%,97% 42%,92% 68%,72% 71%,74% 93%,64% 90%,35% 98%,34% 89%,7% 95%,2% 48%,7% 46%)',
          }}
        />
      </div>
      <div
        style={{
          ...pos(315, 177, 1290, 559),
          background: paper,
          clipPath: tear,
          padding: '38px 0',
          textAlign: 'center',
          fontSize: 99,
          letterSpacing: -5,
          lineHeight: 1.07,
          ...pop(ease(a, 0, 0.33), -1),
        }}
      >
        <div style={{ font: '130px Sign', letterSpacing: -3 }}>Just to be clear,</div>
        <div style={{ fontSize: 138, letterSpacing: -7 }}>
          <Mark u={ease(t, 24.27, 0.35)}>WE ARE NOT</Mark>
        </div>
        <div style={{ opacity: ease(t, 24.85) }}>an SEO or ad agency.</div>
      </div>
      {frame >= 0 && (
        <div style={{...pos(1285, 664, 474, 159),transform:'rotate(-12deg)',mixBlendMode:'multiply'}}>
          <svg width="474" height="159" viewBox="0 0 474 159">
            <defs><filter id="dryInk">
              <feTurbulence type="fractalNoise" baseFrequency=".35" numOctaves="3" seed="16" result="noise"/>
              <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  6 0 0 0 -1.8" result="mask"/>
              <feComposite in="SourceGraphic" in2="mask" operator="in"/>
            </filter></defs>
            <g filter="url(#dryInk)" fill="none" stroke="#b61415">
              <rect x="7" y="7" width="460" height="145" rx="9" strokeWidth="11"/>
              <rect x="20" y="20" width="434" height="119" rx="3" strokeWidth="3"/>
              <text x="237" y="115" textAnchor="middle" fontWeight="800" fontSize="97" letterSpacing="-4" fill="#b61415" strokeWidth="3">NO ADS</text>
            </g>
          </svg>
        </div>
      )}
      {frame >= -10 && frame < 10 && (
        <div style={{...pos(1267,646,510,195),
          transform:`translate3d(${245*height}px,${-1350*height}px,${580*height}px) rotate(${-12+height*22}deg) scale(${1+.034*compression},${1-.084*compression})`,
          filter:`blur(${height*9}px)`}}>
          <div style={{...pos(0,0,510,195),background:'#351a16',borderRadius:15,boxShadow:`0 ${10+170*height}px ${14+110*height}px #22080055`}}/>
          <div style={{...pos(0,-26,510,202),borderRadius:15,background:'repeating-linear-gradient(3deg,#54270819 0 2px,transparent 2px 7px),linear-gradient(110deg,#a85c28,#efb977 33%,#b56a30 85%,#864019)',border:'4px solid #7c4527',boxShadow:'inset 0 4px 4px #ffdda1,0 12px 0 #673719,0 19px 0 #191311'}}/>
          <div style={{...pos(143,-46,224,192),borderRadius:'50%',background:'radial-gradient(ellipse at 42% 38%,#645445,#201811 64%,#100b07 68%,#574131 72%,#23180f 76%)',boxShadow:'12px 22px 20px #230d0088'}}/>
          <div style={{...pos(148,-124,202,196),borderRadius:'50%',background:'radial-gradient(ellipse at 31% 24%,#e2c5a5 0%,#70432c 12%,#452211 38%,#1a0c07 72%,#67381b)',boxShadow:'5px 16px 0 #25130d,15px 34px 22px #16060088'}}/>
        </div>
      )}
      <div
        style={{
          ...pos(1686 + 40 * a, 25, 48, 490),
          background: 'linear-gradient(90deg,#141414,#484848,#101010)',
          transform: 'rotate(-14deg)',
          borderRadius: 18,
          boxShadow: shadow,
          filter: 'blur(2px)',
        }}
      />
    </AbsoluteFill>
  );
}
function Pipeline({ t, src }: { t: number; src: string }) {
  const a = t - 28.49,
    z = smooth(a, 1.42, 2.43),
    pan = smooth(a, 4.37, 2.47),
    back = smooth(a, 7.04, 2.31);
  const factor = 2.02 + z * 2.36 - back * 1.42 + a * 0.034;
  const target = 400 + z * 39 + pan * 109 - back * 49;
  const x = W / 2 - target * factor + 18 * Math.sin(a * 1.6),
    y = 493 + 9 * Math.sin(a * 1.12) - (225 + z * 130 - back * 18) * factor;
  const appear = ease(a, 0, 0.62);
  return (
    <AbsoluteFill style={{ background: '#141312', opacity: appear, perspective: 1850 }}>
      <div
        style={{
          ...pos(x, y, 800 * factor, 500 * factor),
          overflow: 'hidden',
          borderRadius: 21,
          boxShadow: shadow,
          opacity: appear,
          transform: `translateZ(${(appear - 1) * 520}px) rotateY(${(appear - 1) * 10}deg)`,
        }}
      >
        <Img src={staticFile(src)} style={{ width: '100%' }} />
        {[0, 1].map((i) => (
          <div
            key={i}
            style={{
              ...pos((382 + i * 109) * factor, 272 * factor, 108 * factor, 181 * factor),
              border: '4px solid #ffbc4d',
              borderRadius: 26,
              opacity: z * (1 - back) * 0.93 * (i ? smooth(pan, 0.62, 0.38) : 1 - smooth(pan, 0, 0.38)),
              boxShadow: '0 0 0 4000px #0005',
            }}
          />
        ))}
      </div>
      <div
        style={{
          ...pos(43, 716, 310, 310),
          borderRadius: '50%',
          overflow: 'hidden',
          boxShadow: '0 12px 32px #0009',
          border: '5px solid #eeeae3',
          transform: `scale(${ease(a, 0.06, 0.52)})`,
        }}
      >
        <OffthreadVideo
          muted
          src={staticFile('video/Scalix_Elite_Master_Edited.mp4')}
          style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '45% center' }}
        />
      </div>
    </AbsoluteFill>
  );
}
type Props = typeof pilot;
function Film({ prospect, appScreenshots, showSubtitles }: Props) {
  const f = useCurrentFrame(),
    t = f / 30;
  const [hold] = React.useState(() => delayRender('Local display faces'));
  React.useEffect(() => {
    Promise.all(
      [
        new FontFace('Man', `url(${asset('sans.woff2')})`, { weight: '200 800' }),
        new FontFace('Sign', `url(${asset('script.woff2')})`),
      ].map(async (face) => {
        document.fonts.add(await face.load());
      }),
    )
      .then(() => continueRender(hold))
      .catch(cancelRender);
  }, [hold]);
  const p = [0, 1, 2].map((i) =>
    prospect.assets.photos[i]?.file
      ? staticFile(prospect.assets.photos[i].file)
      : asset(`default-${i}.jpg`),
  );
  return (
    <AbsoluteFill
      style={{ fontFamily: 'Man', fontWeight: 800, color: ink, overflow: 'hidden', background: ink }}
    >
      {t < 7.3 && <Referral t={t} name={prospect.company.name} />}
      {t >= 6.96 && t < 14.97 && <Jobs t={t} p={p} />}
      {t >= 14.68 && t < 23.45 && <Proof t={t} p={p} />}
      {t >= 23.45 && t < 28.79 && <Press t={t} />}
      {t >= 28.5 && <Pipeline t={t} src={appScreenshots.inbox} />}
      {showSubtitles && <Sub t={t} />}
    </AbsoluteFill>
  );
}
const Root = () => (
  <Composition
    id="Opening"
    component={Film}
    durationInFrames={1143}
    fps={30}
    width={W}
    height={H}
    defaultProps={pilot}
  />
);
registerRoot(Root);
