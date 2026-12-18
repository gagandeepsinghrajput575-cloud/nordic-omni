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
      {t < 109.27 ? (
        <Story t={t} p={p} />
      ) : (
        <Later t={t} p={p} a={appScreenshots} site={prospect.assets.site_hero} />
      )}
      {showSubtitles && t < 266.5 && (t < 128 || t >= 129.5) && <Sub t={t} />}
    </AbsoluteFill>
  );
}
const Root = () => (
  <Composition
    id="Continuation"
    component={Film}
    durationInFrames={8705}
    fps={30}
    width={W}
    height={H}
    defaultProps={pilot}
  />
);
registerRoot(Root);
const mint = '#43e0ab',
  green = '#077552',
  forest = '#0d2923';
const art = (s: string) => staticFile('master/' + s + '.jpg');
const wave = (t: number, width = 560, color = mint) => (
  <div
    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width, height: 112 }}
  >
    {Array.from({ length: 63 }, (_, i) => (
      <i
        key={i}
        style={{
          width: width / 100,
          borderRadius: 8,
          background: color,
          height:
            7 +
            97 *
              Math.sin((i * Math.PI) / 62) ** 0.6 *
              Math.abs(Math.sin(t * 6 - i * 0.32) * Math.cos(i * 1.93 - t * 2)),
        }}
      />
    ))}
  </div>
);
function Stage({
  d,
  light = false,
  voice = false,
  warm = false,
  children,
}: {
  d: number;
  light?: boolean;
  voice?: boolean;
  warm?: boolean;
  children: React.ReactNode;
}) {
  return (
    <AbsoluteFill
      style={{ background: light ? paper : ink, color: light ? ink : paper, perspective: 2200 }}
    >
      <Set t={d} light={light} warm={warm} />
      {voice && <AbsoluteFill style={{ background: light ? '#c6f5e452' : '#002e23a3' }} />}
      {children}
    </AbsoluteFill>
  );
}
function Tag({ text, d, color = red }: { text: string; d: number; color?: string }) {
  return (
    <div
      style={{
        ...pos(130, 94),
        ...pop(ease(d)),
        fontSize: 30,
        letterSpacing: 4,
        display: 'flex',
        alignItems: 'center',
        gap: 20,
      }}
    >
      <b style={{ width: 78, height: 10, background: color }} />
      {text.toUpperCase()}
    </div>
  );
}
function Lines({
  t,
  x,
  y,
  lines,
  sz = 100,
  color = red,
  center = false,
  width = 950,
}: {
  t: number;
  x: number;
  y: number;
  lines: [number, string, string?][];
  sz?: number;
  color?: string;
  center?: boolean;
  width?: number;
}) {
  return (
    <div
      style={{
        ...pos(x, y, width),
        textAlign: center ? 'center' : 'left',
        fontSize: sz,
        lineHeight: 1.15,
        letterSpacing: -sz * 0.055,
        whiteSpace: 'nowrap',
      }}
    >
      {lines.map(([start, text, style]) => {
        const u = ease(t, start);
        return (
          <div
            key={text}
            style={{
              ...pop(u),
              ...(style === 'script'
                ? {
                    fontFamily: script,
                    fontSize: sz * 0.96,
                    letterSpacing: -1,
                    fontWeight: 400,
                    marginBottom: 7,
                  }
                : {}),
              marginLeft: style === 'mark' && !center ? -26 : 0,
            }}
          >
            {style === 'mark' ? (
              <Mark u={u} color={color}>
                {text}
              </Mark>
            ) : (
              text
            )}
          </div>
        );
      })}
    </div>
  );
}
function Calls({ t, p }: { t: number; p: string[] }) {
  const day = t >= 50.7,
    d = t - (day ? 50.7 : 38.1),
    zoom = smooth(d, day ? 5.9 : 8.8, day ? 3.1 : 3.5),
    ph = ease(d, 0.65, 0.82);
  const src = art(day ? 'call03' : 'call04');
  return (
    <Stage d={d} light={day}>
      <Tag text={day ? '02   /   On site' : '02   /   After hours'} d={d} />
      <div
        style={{
          ...pos(62, 145, 825, 745),
          transform: `translateZ(${10 * d + 125 * zoom}px) rotateY(${(1 - ease(d)) * 18}deg)`,
          transformStyle: 'preserve-3d',
        }}
      >
        <div style={{ ...pos(0, 0), ...pop(ease(d)), filter: 'drop-shadow(0 18px 22px #0006)' }}>
          <Img
            src={src}
            style={{
              width: 785,
              clipPath: 'polygon(9% 15.7%,62.3% 4.3%,67% 25%,58% 31%,63% 86%,26% 95%)',
            }}
          />
        </div>
        <div
          style={{
            ...pos(0, 0),
            filter: 'drop-shadow(2px 18px 12px #0007)',
            transform: `translate3d(${80 - 90 * (1 - ph)}px,${100 * (1 - ph) + 20 - d * 3}px,${85 + zoom * 110}px) rotate(${4 - ph * 6}deg)`,
            opacity: ph,
          }}
        >
          <Img
            src={src}
            style={{
              width: 785,
              clipPath:
                'polygon(57.6% 30%,58.8% 27%,62% 25.5%,84% 23.8%,87% 25%,89% 28%,97.5% 87%,96% 90%,94% 92%,69% 96%,65% 94%,64% 91%)',
            }}
          />
          <div
            style={{
              ...pos(491, 340, 216, 54),
              borderRadius: 13,
              transform: 'rotate(-5deg)',
              boxShadow: '0 0 32px 9px #fe392f',
              border: '3px solid #ff574f',
              opacity: zoom * (0.65 + 0.26 * Math.sin(t * 6)),
            }}
          />
        </div>
      </div>
      {!day && t < 43.7 ? (
        <Lines
          t={t}
          x={995}
          y={276}
          sz={116}
          lines={[
            [38.18, 'A homeowner', 'script'],
            [39.4, '7:15 PM'],
            [41.15, 'Home from work', 'script'],
          ]}
        />
      ) : !day && t < 47.57 ? (
        <>
          <Print
            url={p[1]}
            x={1030}
            y={180}
            w={700}
            h={590}
            u={ease(t, 43.65)}
            a={4 - (t - 43.7) * 0.6}
            gray={false}
            label="Roof renovation"
          />
        </>
      ) : !day ? (
        <Lines
          t={t}
          x={974}
          y={265}
          sz={94}
          lines={[
            [47.53, 'Most contractors', 'script'],
            [48.34, 'have finished'],
            [49.29, 'for the day.', 'mark'],
          ]}
        />
      ) : t < 57.58 ? (
        <Lines
          t={t}
          x={972}
          y={257}
          sz={103}
          lines={[
            [50.71, 'On site at', 'script'],
            [51.32, '11 AM'],
            [53.6, t < 56.3 ? 'Site inspection' : 'Tools in hand', t < 56.3 ? 'script' : 'mark'],
          ]}
        />
      ) : (
        <Lines
          t={t}
          x={982}
          y={246}
          sz={94}
          lines={[
            [57.55, 'You can’t just', 'script'],
            [58.37, 'drop everything'],
            [59.47, 'for a call.', 'mark'],
          ]}
        />
      )}
    </Stage>
  );
}
function Talk({ t, start, end = false }: { t: number; start: number; end?: boolean }) {
  const d = t - start,
    turn = smooth(d, 1.48, 0.5),
    reply = smooth(d, 3.55, 0.35);
  return (
    <Stage d={d} voice>
      <Tag
        text={end ? 'Test call   /   Try interrupting' : '02   /   A change of question'}
        d={d}
        color={mint}
      />
      {['Receptionist', end ? 'You' : 'Homeowner'].map((s, i) => (
        <div
          key={s}
          style={{
            ...pos(202, 278 + 225 * i, 1540, 180),
            display: 'flex',
            alignItems: 'center',
            gap: 82,
            ...pop(ease(d, i * 0.72)),
            borderBottom: '2px solid #ccffed38',
          }}
        >
          <span style={{ width: 370, fontSize: 52, letterSpacing: -2 }}>{s}</span>
          <div style={{ opacity: i ? 0.16 + 0.84 * (turn - reply) : 1 - 0.84 * (turn - reply) }}>
            {wave(t + i * 3, 1010, i ? paper : mint)}
          </div>
        </div>
      ))}
      <div
        style={{
          ...pos(642 + clip(d / 5) * 970, 255, 4, 467),
          background: mint,
          boxShadow: '0 0 26px #3ff9ba',
        }}
      />
      <div
        style={{
          ...pos(0, 752, W),
          fontFamily: script,
          textAlign: 'center',
          fontSize: 78,
          fontWeight: 400,
          color: mint,
        }}
      >
        {d < 1.5 ? 'Mid-sentence…' : d < 3.62 ? 'A new question' : 'Back to the conversation'}
      </div>
    </Stage>
  );
}
function Route({ t }: { t: number }) {
  const d = t - 91.88,
    k = smooth(d, 0.8, 3.55),
    late = t >= 102.1,
    r = late ? 1 - smooth(d, 12, 3) : 1;
  return (
    <Stage d={d} light>
      <Tag text="03   /   Before the site visit" d={d} />
      <div
        style={{ ...pos(0, 0, W, H), transform: `translateZ(${d * 7}px) rotateZ(${-2 + d * 0.19}deg)` }}
      >
        <svg width={W} height={H} style={{ ...pos(0, 0) }} fill="none" strokeLinecap="round">
          <g stroke="#817f7536" strokeWidth={3}>
            {Array.from({ length: 18 }, (_, i) => (
              <path
                key={i}
                d={`M${(i % 6) * 340 - 100} ${300 + Math.floor(i / 6) * 220} l110 -49 79 93 131 -32 10 81 -180 44 -67 -51 Z`}
              />
            ))}
          </g>
          <path
            id="road"
            d="M330 595 C545 580 434 312 730 399 S932 700 1140 564 S1232 315 1570 417"
            pathLength="1"
            stroke={red}
            strokeWidth="13"
            strokeDasharray="1"
            strokeDashoffset={1 - k * r}
          />
          <use href="#road" stroke={paper} strokeWidth="17" strokeDasharray=".006 .016" />
          <g stroke={ink} strokeWidth="14" fill={paper} strokeLinejoin="round">
            <path d="M169 556V450H307L364 485V556Z M300 456V505H358" />
            <circle cx="218" cy="556" r="24" />
            <circle cx="321" cy="556" r="24" />
            <path d="M1480 366V297L1570 217L1660 297V366Z M1455 319L1570 217L1685 319 M1550 364V309H1590V364" />
          </g>
          <circle cx={1570} cy={417} r={20 * k} fill={red} />
        </svg>
        <div style={{ ...pos(146, 636), fontSize: 46 }}>Leave the yard</div>
        <div style={{ ...pos(1420, 469), fontSize: 46 }}>Site visit</div>
      </div>
      <div
        style={{
          ...pos(0, 170, W),
          textAlign: 'center',
          fontSize: 122,
          letterSpacing: -7,
          ...pop(ease(d, 0.56)),
        }}
      >
        {late ? 'Time lost' : `${Math.round(40 * k)} min`}
      </div>
      <Lines
        x={245}
        y={695}
        width={1430}
        center
        t={t}
        sz={83}
        lines={
          t < 105.1
            ? [[96.72, 'Budget doesn’t fit the job', 'mark']]
            : [[105.1, 'Ask before you drive.', 'script']]
        }
      />
    </Stage>
  );
}
function Story({ t, p }: { t: number; p: string[] }) {
  if (t < 60.7) return <Calls t={t} p={p} />;
  if (t < 67.88)
    return (
      <Stage d={t - 60.7}>
        <Print
          url={art('contractor')}
          x={1114}
          y={110}
          w={655}
          h={737}
          a={3 - (t - 60.7) * 0.6}
          u={ease(t, 60.64)}
        />
        <Lines
          t={t}
          x={139}
          y={193}
          sz={93}
          lines={[
            [60.69, 'By the time you', 'script'],
            [62.05, 'call back,'],
            [63.61, 'they may have called', 'script'],
            [65.02, 'someone else.', 'mark'],
          ]}
        />
      </Stage>
    );
  if (t < 78.74)
    return (
      <Stage d={t - 67.88} voice light>
        <Tag text="02   /   Answering calls" d={t - 67.87} color={green} />
        <Lines
          t={t}
          x={0}
          y={178}
          sz={111}
          color={green}
          center
          width={W}
          lines={[
            [67.88, 'Your own', 'script'],
            [70.67, 'Danish-speaking receptionist'],
            [72.68, '24/7', 'mark'],
          ]}
        />
        <div
          style={{
            ...pos(603, 636, 714, 153),
            display: 'grid',
            placeItems: 'center',
            background: forest,
            borderRadius: 90,
            boxShadow: shadow,
            ...pop(ease(t, 68.34)),
          }}
        >
          {wave(t)}
        </div>
        {['Business phone', 'Website'].map((s, i) => (
          <div
            key={s}
            style={{
              ...pos(i ? 1330 : 70, 669, 520),
              textAlign: 'center',
              color: green,
              fontSize: 54,
              letterSpacing: -2,
              ...pop(ease(t, i ? 77.02 : 74.38)),
            }}
          >
            {s}
          </div>
        ))}
      </Stage>
    );
  if (t < 83.65) return <Talk t={t} start={78.74} />;
  if (t < 91.88)
    return (
      <Stage d={t - 83.65} voice light>
        <Tag text="02   /   The first call" d={t - 83.64} color={green} />
        <Print
          url={p[1]}
          x={120}
          y={233}
          w={685}
          h={548}
          a={-6 + (t - 83.65) * 0.65}
          u={ease(t, 83.6)}
          gray={false}
        />
        {['What’s the job?', 'Where is it?', 'Budget, if known'].map((s, i) => (
          <div
            key={s}
            style={{
              ...pos(902, 236 + i * 187, 897),
              ...pop(ease(t, [83.67, 86.43, 87.68][i])),
              fontSize: 76,
              letterSpacing: -4,
              borderBottom: '3px solid #09352433',
              paddingBottom: 31,
            }}
          >
            <span style={{ color: green, marginRight: 34, fontFamily: script, fontWeight: 400 }}>
              0{i + 1}
            </span>
            {s}
          </div>
        ))}
      </Stage>
    );
  return <Route t={t} />;
}
type LaterProps = { t: number; p: string[]; a: Props['appScreenshots']; site: string };
const speaker = staticFile('master/speaker.mp4');
function Bubble() {
  return (
    <div
      style={{
        ...pos(43, 716, 310, 310),
        borderRadius: '50%',
        border: '5px solid ' + paper,
        overflow: 'hidden',
        boxShadow: '0 12px 32px #0009',
      }}
    >
      <OffthreadVideo muted src={speaker} style={{ width: '100%', height: '100%' }} />
    </div>
  );
}
type Focus = [number, number, number, number];
function Lens({
  t,
  start,
  src,
  from,
  to,
  move = 0.36,
  duration = 2,
  highlight,
  at = 0,
  pointer,
  box = [0, 0, 1920, 1080],
  accent = gold,
}: {
  t: number;
  start: number;
  src: string;
  from: Focus;
  to?: Focus;
  move?: number;
  duration?: number;
  highlight?: Focus;
  at?: number;
  pointer?: number[];
  box?: Focus;
  accent?: string;
}) {
  const d = t - start,
    m = smooth(d, move, duration),
    [x, y, w, h] = box;
  const [cx, cy, sw, sh] = from.map((v, i) => v + m * ((to || from)[i] - v));
  const k = Math.max(w / sw, h / sh) * (1 + 0.006 * d),
    X = w / 2 - cx * k,
    Y = h / 2 - cy * k;
  const u = ease(d, at, 0.56),
    click = smooth(d, at - 0.95, 0.99),
    pulse = clip((d - at) / 0.49);
  return (
    <div
      style={{
        ...pos(x, y, w, h),
        background: '#11100f',
        overflow: 'hidden',
        borderRadius: w < W ? 30 : 0,
        boxShadow: shadow,
      }}
    >
      <div style={{ ...pos(X, Y, 800 * k, 500 * k) }}>
        <Img src={staticFile(src)} style={{ width: '100%' }} />
        {highlight && (
          <div
            style={{
              ...pos(highlight[0] * k, highlight[1] * k, highlight[2] * k, highlight[3] * k),
              opacity: u,
              border: '4px solid ' + accent,
              borderRadius: 21,
              boxShadow: '0 0 0 5000px #0006, 0 0 26px ' + accent + '47',
            }}
          />
        )}
        {pointer && (
          <div
            style={{
              ...pos(pointer[0] * k - (1 - click) * 216, pointer[1] * k + (1 - click) * 177),
              opacity: clip(click * 5),
            }}
          >
            <div
              style={{
                ...pos(-17, -17, 34, 34),
                borderRadius: 100,
                border: '2px solid ' + accent,
                opacity: 1 - pulse,
                transform: `scale(${1 + pulse * 4})`,
              }}
            />
            <svg
              width="57"
              height="70"
              viewBox="0 0 57 70"
              style={{
                filter: 'drop-shadow(1px 4px 6px #0009)',
                transform: `scale(${1 - 0.2 * Math.sin(Math.PI * pulse)})`,
              }}
            >
              <path
                d="M3 4L6 57L20 44L31 66L43 60L32 39L52 38Z"
                fill="white"
                stroke="#1a1917"
                strokeWidth={4}
              />
            </svg>
          </div>
        )}
      </div>
    </div>
  );
}
function Enquiry({ t, a }: LaterProps) {
  const z = smooth(t, 122.57, 0.63);
  return (
    <Stage d={t - 109.3}>
      {t < 114.43 ? (
        <Lens
          src={a.inbox}
          t={t}
          start={109.3}
          from={[400, 225, 795, 448]}
          to={[445, 353, 355, 200]}
          at={2.42}
          highlight={[386, 302, 98, 126]}
          pointer={[426, 325]}
        />
      ) : t < 118.42 ? (
        <Lens
          t={t}
          start={114.43}
          src={a.detail}
          from={[514, 173, 583, 328]}
          to={[626, 302, 356, 201]}
          move={0.35}
          duration={2.2}
          highlight={[564, 262, 229, 92]}
          at={2.23}
        />
      ) : (
        <>
          <div style={{ ...pos(0, 0, W, H), background: 'linear-gradient(145deg,#271f17,#0e0d0b)' }} />
          <Lines
            t={t}
            x={0}
            y={114}
            width={W}
            center
            sz={79}
            color={gold}
            lines={[
              [
                118.43,
                t < 122 ? 'Taking calls yourself?' : 'Switch off the receptionist',
                t < 122 ? 'script' : 'mark',
              ],
            ]}
          />
          <div style={{opacity:1-z,transform:`translateY(${-110*z}px)`}}>
          <Lens
            t={t}
            start={118.42}
            src={a.receptionistToggle}
            box={[173, 333, 1574, 333]}
            from={[526, 42, 524, 110]}
            to={[688, 21, 196, 42]}
            move={0.57}
            duration={2.98}
            at={3.95}
            highlight={[646, 3, 80, 24]}
            pointer={[699, 17]}
          /></div>
          {z>0 && <div style={{...pos(0,342,1920,320),opacity:z,display:'flex',alignItems:'center',justifyContent:'center',gap:55,fontSize:68,letterSpacing:-3,transform:`translateY(${65*(1-z)}px) scale(${1+0.036*(t-122.57)})`}}>
           Caller {wave(t * 1.3,815,gold)} Your phone
          </div>}
          <div
            style={{
              ...pos(400, 700, 1150),
              fontSize: 64,
              letterSpacing: -3,
              textAlign: 'center',
              ...pop(ease(t, 123.83)),
              color: paper,
            }}
          >
            Calls come straight to you.
          </div>
        </>
      )}
      <Bubble />
    </Stage>
  );
}
function Shift({ t }: LaterProps) {
  const d = t - 129.5,
    u = ease(d, 2.69, 0.81),
    late = t >= 136.22;
  if (late)
    return (
      <Stage d={t - 136.22}>
        <Print
          url={art('desk')}
          x={1060}
          y={216}
          w={722}
          h={527}
          a={5 - (t - 136.2) * 0.83}
          u={ease(t, 136.1)}
        />
        <Lines
          t={t}
          x={136}
          y={234}
          sz={92}
          lines={[
            [136.17, 'A delayed quote', 'script'],
            [137.98, 'gives them time'],
            [139.78, 'to look elsewhere.', 'mark'],
          ]}
        />
      </Stage>
    );
  return (
    <Stage d={d} light>
      <Tag text="04   /   Quoting" d={d} />
      <div style={{ ...pos(460 - 440 * u, 0, 920, H), textAlign: 'center' }}>
        <Lines
          t={t}
          x={0}
          y={186}
          width={920}
          center
          sz={103}
          lines={[
            [129.56, 'Finishing on site', 'script'],
            [131.26, '4:00 PM'],
          ]}
        />
        <Print url={art('boots')} x={104} y={471} w={715} h={410} a={-4 + d * 0.48} u={ease(d, 0.55)} />
      </div>
      <div
        style={{
          ...pos(W - 960 * u, 0, 960, H),
          overflow: 'hidden',
          borderLeft: '13px solid ' + red,
          color: paper,
        }}
      >
        <Set t={d} />
        <Lines
          t={t}
          x={0}
          y={186}
          width={932}
          center
          sz={103}
          lines={[
            [132.31, 'Kitchen shift?', 'script'],
            [134.3, '8:00 PM', 'mark'],
          ]}
        />
        <Print url={art('desk')} x={113} y={471} w={715} h={410} a={6 - d * 0.52} u={ease(d, 3.1)} />
      </div>
    </Stage>
  );
}
function Quote({ t, a }: LaterProps) {
  const d = t - 141.87;
  if (t < 152.24)
    return (
      <Stage d={d} light voice>
        <Tag text="04   /   Your rates" d={d} color={green} />
        <Lines
          t={t}
          x={0}
          y={159}
          width={W}
          center
          sz={89}
          color={green}
          lines={[[141.86, t < 144.49 ? 'Start with your rates' : 'Measurements & scope', 'script']]}
        />
        <div
          style={{
            ...pos(510, 333, 900, 155),
            borderRadius: 98,
            display: 'grid',
            placeItems: 'center',
            background: forest,
            boxShadow: shadow,
            ...pop(ease(d, 0.32)),
          }}
        >
          {wave(t, 710)}
        </div>
        <Lens
          t={t}
          start={141.87}
          box={[281, 553, 1358, 261]}
          src={a.gbpUpload}
          from={[473, 435, 370, 71]}
          to={[387, 452, 198, 38]}
          move={2.3}
          duration={3.15}
          at={5.55}
          highlight={[330, 449, 18, 20]}
          pointer={[338, 461]}
          accent={mint}
        />
        {['Voice', 'Notes', 'Photo'].map((s, i) => (
          <div
            key={s}
            style={{
              ...pos(433 + i * 377, 773, 300),
              fontSize: 52,
              textAlign: 'center',
              ...pop(ease(t, [147.06, 148.84, 149.99][i])),
            }}
          >
            <Mark color={green} u={1}>
              {s}
            </Mark>
          </div>
        ))}
        <Bubble />
      </Stage>
    );
  return (
    <Stage d={d} warm>
      {t < 153.95 ? (
        <Lens
          t={t}
          start={152.23}
          src={a.draftQuoteVat}
          from={[400, 258, 648, 365]}
          to={[361, 229, 480, 270]}
          duration={1.41}
          move={0}
        />
      ) : (
        <Lens
          t={t}
          start={153.95}
          src={a.formalQuoteVat}
          from={[345, 326, 490, 276]}
          to={[275, 369, 331, 186]}
          move={0.6}
          duration={2.55}
          highlight={[199, 375, 106, 46]}
          at={1.06}
          pointer={[289, 403]}
        />
      )}
      <div
        style={{
          ...pos(0, 130, W),
          textAlign: 'center',
          fontSize: 64,
          letterSpacing: -3,
          ...pop(ease(t, 157.22)),
        }}
      >
        <Mark u={ease(t, 157.22)} color={gold}>
          You approve it before it goes out.
        </Mark>
      </div>
      <Bubble />
    </Stage>
  );
}
function Craft({ t, p, a, site }: LaterProps) {
  if (t < 173.49) {
    const d = t - 160.4,
      k = smooth(d, 4.68, 2.4),
      l = smooth(d, 9.53, 2.2);
    return (
      <Stage d={d} light>
        <Tag text="05   /   Google Business Profile" d={d} color="#be7a10" />
        {p.map((url, i) => (
          <div
            key={url}
            style={{ ...pos(0, 0, W, H), transform: `translateZ(${(i - 1) * 68 + d * 3}px)` }}
          >
            <Print
              url={url}
              x={884 + 171 * i - (1 - i) * k * 105 + 52 * l}
              y={169 + 97 * i - 48 * k}
              w={570}
              h={535}
              a={-12 + i * 11 + d * 0.23}
              u={ease(d, 0.31 + i * 0.65, 0.84)}
              gray={!l && i === 0}
            />
          </div>
        ))}
        <Lines
          t={t}
          x={128}
          y={293}
          sz={86}
          color={gold}
          lines={
            t < 165.76
              ? [
                  [160.47, 'Your profile', 'script'],
                  [162.66, 'Your work.', 'mark'],
                ]
              : t < 170.47
                ? [
                    [165.64, 'Keep your', 'script'],
                    [166.92, 'evenings free.', 'mark'],
                  ]
                : [
                    [170.41, 'Our team', 'script'],
                    [170.99, 'keeps it'],
                    [171.96, 'up to date.', 'mark'],
                  ]
          }
        />
      </Stage>
    );
  }
  if (t < 179.04) {
    const d = t - 173.49,
      k = smooth(d, 1.15, 1.59);
    return (
      <Stage d={d} warm>
        <Lines
          t={t}
          x={0}
          y={88}
          width={W}
          center
          sz={78}
          color={gold}
          lines={[
            [
              173.47,
              t < 176.74 ? 'Add your project photos' : 'We update your Google profile.',
              t < 176.74 ? 'script' : 'mark',
            ],
          ]}
        />
        <Lens
          t={t}
          start={173.49}
          src={a.gbpUpload}
          box={[200, 478, 1520, 342]}
          from={[473, 435, 370, 83]}
          to={[355, 449, 182, 41]}
          move={0.3}
          duration={2.25}
          highlight={[300, 448, 20, 22]}
          at={2.41}
          pointer={[313, 460]}
        />
        {[1, 2].map((i) => (
          <div
            key={i}
            style={{
              ...pos(0, 0, W, H),
              transformOrigin: '566px 736px',
              transform: `translate(${-30 * k}px,${26 * k}px) scale(${1 - 0.91 * k})`,
              opacity: 1 - smooth(k, 0.8, 0.2),
            }}
          >
            <Print
              url={p[i]}
              x={430 + i * 235}
              y={222}
              w={338}
              h={280}
              a={i === 1 ? -8 : 7}
              gray={false}
              u={ease(d, 0.15 * i)}
            />
          </div>
        ))}
        <Bubble />
      </Stage>
    );
  }
  if (t < 183.65)
    return (
      <Stage d={t - 179.04} warm>
        <Lens
          t={t}
          start={179.04}
          src={a.review}
          from={[400, 214, 600, 422]}
          to={[400, 148, 350, 292]}
          move={0.56}
          duration={3.1}
          box={[0, 0, 1280, H]}
        />
        <ReviewInviteCue t={t} />
        <Bubble />
      </Stage>
    );
  const d = t - 183.65;
  return (
    <Stage d={d} warm>
      <Lines
        t={t}
        x={0}
        y={114}
        width={W}
        center
        sz={88}
        color={gold}
        lines={[[183.6, 'Let the work speak for itself.', 'script']]}
      />
      {p.map((url, i) => (
        <Print
          key={i}
          url={url}
          x={97 + 586 * i}
          y={300 - 4 * d * (i + 1)}
          w={550}
          h={552}
          a={-4 + i * 3.8 + d * 0.23}
          u={ease(d, 0.24 + i * 0.78, 0.88)}
          gray={false}
        />
      ))}
    </Stage>
  );
}
function ReviewInviteCue({ t }: { t: number }) {
  const enter = ease(t, 179.04, 0.46);
  const exit = 1 - smooth(t, 183.43, 0.22);
  const steps = [
    { at: 179.16, label: 'Job marked complete', color: paper },
    { at: 180.54, label: 'Invite prepared automatically', color: gold },
    { at: 182.09, label: 'Tap to share with the homeowner', color: paper },
  ];
  return (
    <div
      style={{
        ...pos(1256, 232, 568),
        ...pop(enter),
        opacity: enter * exit,
        boxSizing: 'border-box',
        padding: '32px 39px',
        borderRadius: 26,
        border: '2px solid #f5af3955',
        background: '#191716',
        boxShadow: shadow,
      }}
    >
      <div style={{ color: gold, fontSize: 26, letterSpacing: 2.5, marginBottom: 14 }}>
        AUTO-REVIEW MODE
      </div>
      {steps.map(({ at, label, color }) => {
        const reveal = ease(t, at, 0.36);
        return (
          <div
            key={label}
            style={{
              color,
              fontSize: 46,
              lineHeight: 1.1,
              letterSpacing: -1.4,
              minHeight: 66,
              marginTop: 16,
              paddingTop: 13,
              borderTop: '1px solid #f5af3940',
              opacity: reveal,
              transform: `translateY(${14 * (1 - reveal)}px)`,
            }}
          >
            {label}
          </div>
        );
      })}
    </div>
  );
}

function Later(props: LaterProps) {
  const { t } = props;
  if (t < 125.96) return <Enquiry {...props} />;
  if (t < 129.5) {
    // The animated phrase doubles as the subtitle over the dashboard.
    const fade = smooth(t, 127.8, 0.2);
    const underline = smooth(t, 128.51, 0.59);
    const start = 3779 / 30;
    return (
      <Stage d={t - start} warm>
        <Lens
          t={t}
          start={start}
          src={props.a.today}
          from={[386, 207, 764, 430]}
          to={[302, 117, 378, 213]}
          move={0}
          duration={3.65}
          highlight={[157, 65, 153, 42]}
          at={1.08}
        />
        <AbsoluteFill style={{ background: '#100e0ad9', opacity: fade }} />
        <div style={{ ...pos(0, 404, W), textAlign: 'center', color: paper, fontSize: 148, letterSpacing: -7, lineHeight: 1.24 }}>
          <span style={{ opacity: ease(t, 128, .24) }}>That’s </span>
          <Mark u={ease(t, 128.26, .25)} color={gold}>not</Mark>
          <span style={{ opacity: ease(t, 128.38, .26) }}> changing.</span>
        </div>
        <svg style={pos(990, 584, 636, 75)} viewBox="0 0 636 75">
          <path d="M15 55 Q270 14 618 27" pathLength="1" stroke={gold} fill="none"
            strokeWidth="12" strokeLinecap="round" strokeDasharray="1" strokeDashoffset={1 - underline} />
        </svg>
      </Stage>
    );
  }
  if (t < 141.87) return <Shift {...props} />;
  if (t < 160.4) return <Quote {...props} />;
  if (t < 190.5) return <Craft {...props} />;
  return <Closing {...props} />;
}
const quoteSource = [
  'export async function generateBallparkQuote(',
  '  input: BallparkQuoteInput,',
  '): Promise<BallparkQuoteResult> {',
  '  const {',
  '    tenantId,',
  '    contactId,',
  '    catalogItemId,',
  '    projectType,',
  '    scopeDetails,',
  '    squareMeters,',
  '    followupNotes,',
  '    roundtripKm,',
  '    isEmergency,',
  '    activeRiskKeys,',
  '    address,',
  '    propertyAgeYear,',
  '    buildingType,',
  '    workScopeType,',
];
function VoiceReset({ t }: LaterProps) {
  const d = t - 190.5,
    u = smooth(d, 2.83, 1.43),
    s = t >= 197.04 && t < 202.38;
  return (
    <Stage d={d} light voice>
      <Tag text="06   /   Your assistant" d={d} color={green} />
      {Array.from({ length: 5 }, (_, i) => (
        <div
          key={i}
          style={{
            ...pos(-172 + 54 * i - u * 642, 254 + 57 * i, 470, 626),
            border: '20px solid #fffcf3',
            background: 'repeating-linear-gradient(transparent 0 37px,#493e2d33 37px 39px),#eeeae2',
            boxShadow: shadow,
            transform: `rotate(${-27 + i * 13 - d * 1.3}deg)`,
            filter: 'blur(2px)',
          }}
        >
          <div
            style={{
              ...pos(65, -73, 255, 97),
              background: 'linear-gradient(110deg,#181713,#6f706f 29%,#25241e 88%)',
              borderRadius: 23,
              boxShadow: shadow,
            }}
          />
        </div>
      ))}
      <div style={{ ...pos((1 - u) * 200, 0, W, H) }}>
        {t < 197.04 ? (
          <Lines
            t={t}
            x={0}
            y={223}
            width={W}
            center
            sz={105}
            color={green}
            lines={[
              [190.57, 'Another system', 'script'],
              [191.96, 'to learn?'],
              [194.92, 'Keep it simple.', 'mark'],
            ]}
          />
        ) : s ? (
          <>
            <Lines
              t={t}
              x={0}
              y={153}
              width={W}
              center
              sz={92}
              lines={[[197.05, 'Want to change something?', 'script']]}
            />
            {['Hours', 'Prices', 'Types of jobs'].map((x, i) => (
              <div
                key={x}
                style={{
                  ...pos([260, 703, 1131][i], 382),
                  fontSize: 76,
                  letterSpacing: -4,
                  ...pop(ease(t, [198.43, 199.58, 200.68][i])),
                }}
              >
                <Mark u={1} color={green}>
                  {x}
                </Mark>
              </div>
            ))}
          </>
        ) : (
          <Lines
            t={t}
            x={0}
            y={175}
            width={W}
            center
            sz={107}
            color={green}
            lines={[
              [202.37, 'Talk to your assistant', 'script'],
              [204.48, 'like someone'],
              [205.75, 'on your team.', 'mark'],
            ]}
          />
        )}
        {t > 194.4 && (
          <div
            style={{
              ...pos(545, 650, 830, 139),
              borderRadius: 80,
              background: forest,
              color: paper,
              fontSize: 45,
              letterSpacing: -1,
              boxShadow: shadow,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-evenly',
              ...pop(ease(t, 194.52)),
            }}
          >
            {wave(t, 400)}Speak Danish
          </div>
        )}
      </div>
    </Stage>
  );
}
function Tech({ t }: { t: number }) {
  const d = t - 212.99;
  return (
    <Stage d={d}>
      <Lines
        t={t}
        x={129}
        y={299}
        sz={85}
        color={gold}
        lines={[
          [212.96, 'Behind the scenes,', 'script'],
          [213.71, 'our team runs'],
          [214.82, 'the tech.', 'mark'],
        ]}
      />
      <div style={{...pos(856,166,948,658),opacity:ease(d,0,.32),
        transform:`perspective(2200px) translateZ(${d*38-160*(1-ease(d))}px) rotateY(${-6+d*1.35}deg) rotateZ(-1.5deg) scale(0.90)`}}>
        <div style={{...pos(55,573,850,77),background:'#000c',borderRadius:'50%',filter:'blur(28px)'}}/>
        <div style={{...pos(64,0,820,530),borderRadius:'29px 29px 9px 9px',padding:14,
          background:'#08090b',border:'4px solid #9b9da1',boxShadow:'0 10px 38px #0009,inset 0 0 0 2px #303030'}}>
          <div style={{...pos(397,5,7,7),background:'#233247',borderRadius:9}}/>
          <div style={{...pos(14,16,784,485),background:'linear-gradient(130deg,#1a2432,#0b111c)',borderRadius:12,overflow:'hidden'}}>
            <div style={{height:52,background:'#293343',display:'flex',alignItems:'center',gap:10,paddingLeft:22}}>
              {['#fb806b',gold,mint].map(c=><div key={c} style={{background:c,width:12,height:12,borderRadius:12}}/>)}
              <span style={{marginLeft:25,color:'#e0e7ed',font:'21px monospace'}}>quote-assistant.ts</span>
            </div>
            <pre style={{margin:'13px 0',font:'23px/32px monospace',color:'#c6dbef'}}>
              {quoteSource.slice(0,13).map((line,i)=><div key={i} style={{
                color:i===0?'#ffd18e':i===3?'#cfadff':i===8?mint:'#c6dbef',
                background:i===Math.min(12,Math.floor(d*3.5))?'#49678850':'transparent',
                opacity:ease(d,i*.045,.28)}}>
                <span style={{color:'#8090a2'}}>  {78+i}   </span>{line}
              </div>)}
            </pre>
          </div>
        </div>
        <svg width="948" height="145" style={pos(0,521)} viewBox="0 0 948 145">
          <defs>
            <linearGradient id="silver"><stop stopColor="#878b91"/><stop offset=".28" stopColor="#dedfe1"/><stop offset="1" stopColor="#969ba1"/></linearGradient>
            <linearGradient id="edge" x2="0" y2="1"><stop stopColor="#c7c9cc"/><stop offset="1" stopColor="#484b51"/></linearGradient>
          </defs>
          <path d="M65 4H883L945 118H3Z" fill="url(#silver)" stroke="#ddd"/>
          <path d="M138 4H810L816 11H132Z" fill="#18191b"/>
          {Array.from({length:6},(_,r)=>Array.from({length:15},(_,i)=>{
            const step=46+r*.85;
            if(r===5 && i>4 && i<10)return null;
            return <rect key={i} x={474+(i-7.5)*step} y={16+r*10} width={step*(r===5&&i===4?6:1)-4} height={8} rx={2} fill="#202229"/>;
          }))}
          <path d="M358 80H590L599 112H349Z" fill="#ffffff12" stroke="#777b82" strokeWidth="1.6"/>
          <path d="M3 118H945Q942 136 907 136H41Q6 136 3 118" fill="url(#edge)"/>
          <path d="M392 118H556Q554 125 542 125H406Q394 125 392 118" fill="#64676b"/>
        </svg>
      </div>
    </Stage>
  );
}
function Privacy({ t, again = false }: { t: number; again?: boolean }) {
  const d = t - (again ? 241.68 : 207.5),
    u = ease(d, again ? 2.52 : 1.83, 0.86);
  return (
    <Stage d={d} voice light>
      <div style={{...pos(-300,340,2520,410),background:'repeating-linear-gradient(90deg,#07533918 0 3px,transparent 3px 29px)',transform:`rotate(-9deg) translateX(${34*d}px)`}}/>
      <Tag text="06   /   Information you share" d={d} color={green} />
      <Lines
        t={d}
        x={0}
        y={180}
        width={W}
        center
        sz={92}
        lines={[[0, again ? 'What stays private?' : 'Check what’s saved', 'script']]}
      />
      {[0, 1].map((i) => (
        <div
          key={i}
          style={{
            ...pos(172 + 846 * i + (i?1:-1)*(d-3)*8, 366+(i?1:-1)*(d-3)*6, 728, 339),
            background: i ? forest : paper,
            boxShadow: shadow,
            color: i ? paper : ink,
            padding: 58,
            clipPath: tear,
            ...pop(i ? u : ease(d, 0.38), i ? 2-d*.35 : -3+d*.37),
          }}
        >
          <div style={{ fontSize: 31, letterSpacing: 6, color: i ? mint : green }}>
            {i ? 'CUSTOMERS' : 'INTERNAL'}
          </div>
          <div style={{ fontSize: 70, lineHeight: 1.05, letterSpacing: -3.5, marginTop: 33 }}>
            {i ? 'Only what you approve' : 'Your private information'}
          </div>
        </div>
      ))}
      <div style={{ ...pos(925, 473, 86, 96), ...pop(ease(d, 1.1)) }}>
        <svg width="86" height="100" viewBox="0 0 86 100">
          <path d="M19 52V32a24 24 0 0 1 48 0v20" fill="none" stroke={green} strokeWidth="12" />
          <rect x="2" y="37" width="82" height="61" rx="10" fill={green} />
          <circle cx="43" cy="67" r="8" fill={paper} />
        </svg>
      </div>
      <div style={{ ...pos(0, 767, W), textAlign: 'center', fontSize: 59, letterSpacing: -2 }}>
        <Mark u={ease(d, again ? 5.84 : 3.24)} color={green}>
          You decide what’s shared.
        </Mark>
      </div>
    </Stage>
  );
}
function Closing(props: LaterProps) {
  const { t, a, site } = props;
  if (t < 207.5) return <VoiceReset {...props} />;
  if (t < 213) return <Privacy t={t} />;
  if (t < 216.9) return <Tech t={t} />;
  if (t >= 241.68 && t < 250.68) return <Privacy t={t} again />;
  if (t >= 255.48 && t < 260.38) return <Talk t={t} start={255.48} end />;
  const c = t >= 260.38;
  return (
    <Stage d={t - 216.9} voice>
      {t < 223.02 ? (
        <>
          <Lens
            t={t}
            start={216.9}
            src={a.aiAssistant}
            from={[400, 222, 800, 450]}
            to={[243, 128, 502, 283]}
            move={0.86}
            duration={3.21}
            highlight={[6, 94, 135, 22]}
            at={3.86}
            pointer={[82, 106]}
            accent={mint}
          />
          <div style={{ ...pos(0, 750, W), textAlign: 'center', fontSize: 60, letterSpacing: -2 }}>
            <Mark u={ease(t, 220.7)} color={green}>
              Open the assistant below ↓
            </Mark>
          </div>
        </>
      ) : t < 226.64 && site ? (
        <>
          <Lens
            t={t}
            start={223.02}
            src={site}
            from={[400, 225, 800, 450]}
            to={[340, 164, 572, 322]}
            move={0}
            duration={3.64}
          />
          <div style={{ ...pos(0, 756, W), textAlign: 'center', fontSize: 57, letterSpacing: -2 }}>
            <Mark u={ease(t, 224.26)} color={green}>
              Starting with your website
            </Mark>
          </div>
        </>
      ) : t < 232.88 ? (
        <>
          <Lens
            t={t}
            start={226.64}
            src={a.setup}
            from={[400, 225, 798, 449]}
            to={[458, 271, 521, 293]}
            duration={3.74}
            highlight={[252, 215, 438, 54]}
            at={2.57}
            accent={mint}
          />
          <div style={{ ...pos(0, 108, W), textAlign: 'center', fontSize: 60, letterSpacing: -2 }}>
            <Mark u={ease(t, 227.35)} color={green}>
              5–10 minutes
            </Mark>
          </div>
        </>
      ) : t < 241.68 ? (
        <>
          <Lens
            t={t}
            start={232.88}
            src={t>=236.45?a.typed:a.setup}
            from={[462, 350, 556, 313]}
            to={[407, 391, 370, 209]}
            duration={2.05}
            highlight={t < 236.45 ? [266, 410, 82, 30] : undefined}
            pointer={t < 236.45 ? [287, 425] : undefined}
            at={1.43}
            accent={mint}
          />
          <div style={{ ...pos(0, 111, W), textAlign: 'center', fontSize: 58, letterSpacing: -2 }}>
            <Mark u={ease(t, 233.72)} color={green}>
              {t < 236.55 ? 'Type or speak Danish' : 'Postcode + type of work'}
            </Mark>
          </div>
        </>
      ) : (
        <>
          <Lens
            t={t}
            start={c ? 260.38 : 250.68}
            src={a.aiAssistant}
            from={c ? [598, 275, 364, 205] : [401, 224, 795, 448]}
            to={c ? [453, 228, 688, 387] : [598, 275, 364, 205]}
            move={0.31}
            duration={c ? 4.96 : 2.43}
            highlight={[591, 269, 86, 33]}
            at={c ? 0 : 3.08}
            pointer={c ? undefined : [639, 289]}
            accent={mint}
          />
          <div style={{ ...pos(0, 763, W), textAlign: 'center', fontSize: 60, letterSpacing: -2 }}>
            <Mark u={ease(t, c ? 261.42 : 251.31)} color={green}>
              {c ? 'Try it below ↓' : 'Test the receptionist'}
            </Mark>
          </div>
        </>
      )}
      <Bubble />
    </Stage>
  );
}
