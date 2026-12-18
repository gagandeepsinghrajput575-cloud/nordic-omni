import React from 'react';
import {
  AbsoluteFill,
  Audio,
  OffthreadVideo,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { evolvePath } from '@remotion/paths';
import {
  CheckCircle,
  Clock,
  MapPin,
  Microphone,
  PhoneCall,
  PhoneDisconnect,
  ShieldCheck,
  ToggleLeft,
  ToggleRight,
} from '@phosphor-icons/react';
import { THEMES, resolveAccent } from '../theme';
import { MasterVideoProps } from '../types';
import {
  AnimatedCalloutCircle,
  ArchitecturalBackdrop,
  EditorialCard,
  EditorialHeadline,
  SafeAssetImage,
  SubtitleOverlay,
} from '../components/ImanStage';

type LayoutMode = 'full_speaker' | 'hybrid_pip' | 'full_animation';

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

/**
 * Main composition orchestrating the 4:50 Scalix Elite Master Loom video
 * with Hybrid framing (Full Speaker / Rounded Loom PiP / Full-Screen 2.5D Story),
 * 3 surgical custom incisions from prospect_bundle.json, and syllable-synced beats.
 */
export const ScalixMasterLoom: React.FC<MasterVideoProps> = (props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const theme = THEMES[props.themeName];
  const accent = resolveAccent(theme, props.prospect.brand.accent_hex);

  const sec = frame / fps;
  const sections = props.timeline.sections;
  const getSection = (id: string) => sections.find((s) => s.id === id);

  const s01 = getSection('s01_google_visibility') ?? { startSec: 0, endSec: 41, beats: {} };
  const s02 = getSection('s02_missed_calls') ?? { startSec: 41, endSec: 96, beats: {} };
  const s03 = getSection('s03_site_visits') ?? { startSec: 96, endSec: 134, beats: {} };
  const s04 = getSection('s04_quoting') ?? { startSec: 134, endSec: 165, beats: {} };
  const s05 = getSection('s05_gbp_profile') ?? { startSec: 165, endSec: 196, beats: {} };
  const s06 = getSection('s06_keep_simple') ?? { startSec: 196, endSec: 228, beats: {} };
  const s07 = getSection('s07_try_yourself') ?? { startSec: 228, endSec: 290, beats: {} };

  // Determine Hybrid layout mode by story beat:
  // - Trust lines & open/close: full_speaker
  // - Dramatic contrast beats (19:15 missed call, 40-min drive, 16:00 vs 20:00): full_animation
  // - Product UI & Custom Incisions: hybrid_pip
  let mode: LayoutMode = 'full_speaker';
  if (sec >= s01.startSec + 4 && sec < s01.endSec - 9) {
    mode = 'hybrid_pip';
  } else if (sec >= s02.startSec + 1 && sec < s02.startSec + 22) {
    mode = 'full_animation';
  } else if (sec >= s02.startSec + 22 && sec < s02.endSec - 2) {
    mode = 'hybrid_pip';
  } else if (sec >= s03.startSec + 2 && sec < s03.startSec + 14) {
    mode = 'full_animation';
  } else if (sec >= s03.startSec + 14 && sec < s03.endSec - 5) {
    mode = 'hybrid_pip';
  } else if (sec >= s04.startSec + 2 && sec < s04.startSec + 11) {
    mode = 'full_animation';
  } else if (sec >= s04.startSec + 11 && sec < s04.endSec - 4) {
    mode = 'hybrid_pip';
  } else if (sec >= s05.startSec + 3 && sec < s05.endSec - 4) {
    mode = 'hybrid_pip';
  } else if (sec >= s06.startSec + 4 && sec < s06.endSec - 3) {
    mode = 'hybrid_pip';
  } else if (sec >= s07.startSec + 2 && sec < s07.endSec - 14) {
    mode = 'hybrid_pip';
  }

  const gbpCapture =
    props.prospect.gbp.captures?.da ?? props.prospect.gbp.captures?.en ?? null;
  const gbpImgRel = gbpCapture
    ? `${props.prospectBaseDir}/${gbpCapture.screenshot}`
    : null;
  const heroImgRel = props.prospect.assets.site_hero
    ? `${props.prospectBaseDir}/${props.prospect.assets.site_hero}`
    : null;
  const prospectPhotos = props.prospect.assets.photos.map(
    (p) => `${props.prospectBaseDir}/${p.file}`,
  );

  // Subtle ambient ducking: -24 dB during speech, gentle +4 dB lift in brief section pauses.
  const nearSectionBoundary = sections.some(
    (s) => Math.abs(sec - s.startSec) < 1.2 && s.startSec > 2,
  );
  const bedGain = dbToLinear(
    nearSectionBoundary ? props.ambientVolumeDb + 4 : props.ambientVolumeDb,
  );

  return (
    <AbsoluteFill style={{ backgroundColor: theme.canvasBg }}>
      {/* Procedural Warm Ambient Documentary Bed */}
      <Audio src={staticFile(props.ambientBedFile)} volume={bedGain} loop />

      {/* Subtle Procedural SFX at key story transitions */}
      {props.enableSfx ? (
        <>
          <Sequence from={Math.round((s01.startSec + 4) * fps)} durationInFrames={45}>
            <Audio src={staticFile('audio/sfx_card_slide.wav')} volume={0.28} />
          </Sequence>
          <Sequence from={Math.round((s02.startSec + 2) * fps)} durationInFrames={60}>
            <Audio src={staticFile('audio/sfx_phone_buzz.wav')} volume={0.24} />
          </Sequence>
          <Sequence from={Math.round((s03.startSec + 2) * fps)} durationInFrames={45}>
            <Audio src={staticFile('audio/sfx_sub_whoosh.wav')} volume={0.26} />
          </Sequence>
          <Sequence from={Math.round((s04.startSec + 12) * fps)} durationInFrames={45}>
            <Audio src={staticFile('audio/sfx_card_slide.wav')} volume={0.26} />
          </Sequence>
          <Sequence from={Math.round((s05.startSec + 18) * fps)} durationInFrames={30}>
            <Audio src={staticFile('audio/sfx_ui_click.wav')} volume={0.32} />
          </Sequence>
        </>
      ) : null}

      {/* LAYER 1: Architectural 2.5D Story Stage (rendered beneath PiP or full-screen) */}
      <ArchitecturalBackdrop theme={theme} />

      {/* SCENE 01 — Google Visibility + Custom Incision #1 (Real Scraped GBP & Website) */}
      <Sequence
        from={Math.round((s01.startSec + 4) * fps)}
        durationInFrames={Math.max(1, Math.round((s01.endSec - s01.startSec - 13) * fps))}
      >
        <AbsoluteFill
          style={{
            padding: '76px 96px',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 56,
          }}
        >
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 28 }}>
            <EditorialHeadline
              theme={theme}
              accent={accent}
              eyebrow={`01 · GOOGLE VISIBILITY · ${props.prospect.company.name.toUpperCase()}`}
              line1="Even referrals search you on"
              emphasis="Google first."
              enterFrame={0}
              fontSize={56}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {[
                'Active profile & up-to-date hours',
                'Real before & after project photos',
                'Genuine homeowner reviews & replies',
              ].map((item, idx) => (
                <div
                  key={item}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                    color: theme.inkSecondary,
                    fontFamily: 'Inter, system-ui, sans-serif',
                    fontSize: 25,
                    opacity: interpolate(
                      frame - Math.round((s01.startSec + 4) * fps),
                      [18 + idx * 14, 34 + idx * 14],
                      [0, 1],
                      { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
                    ),
                  }}
                >
                  <CheckCircle size={26} color={accent} weight="fill" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>

          <div style={{ position: 'relative' }}>
            <EditorialCard
              theme={theme}
              accent={accent}
              enterFrame={8}
              width={780}
              height={540}
              tiltY={-6}
            >
              <SafeAssetImage
                srcRel={gbpImgRel ?? heroImgRel}
                fallbackLabel={`${props.prospect.company.name} — Google Business Profile`}
                theme={theme}
              />
              {gbpCapture?.hours_bbox ? (
                <AnimatedCalloutCircle
                  x={gbpCapture.hours_bbox.norm.x * 780}
                  y={gbpCapture.hours_bbox.norm.y * 540}
                  width={Math.max(120, gbpCapture.hours_bbox.norm.width * 780)}
                  height={Math.max(44, gbpCapture.hours_bbox.norm.height * 540)}
                  stroke={accent}
                  enterFrame={42}
                />
              ) : null}
            </EditorialCard>
          </div>
        </AbsoluteFill>
      </Sequence>

      {/* SCENE 02A — Missed Calls Dramatic Contrast (19:15 vs 11:00) */}
      <Sequence
        from={Math.round((s02.startSec + 1) * fps)}
        durationInFrames={Math.max(1, Math.round(21 * fps))}
      >
        <AbsoluteFill
          style={{
            padding: '92px 110px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: 44,
          }}
        >
          <EditorialHeadline
            theme={theme}
            accent={accent}
            eyebrow="02 · THE RESPONSE GAP"
            line1="Homeowners call when you"
            emphasis="can't pick up."
            enterFrame={0}
            fontSize={64}
          />
          <div style={{ display: 'flex', flexDirection: 'row', gap: 40 }}>
            <EditorialCard theme={theme} accent={theme.dangerMuted} enterFrame={10} width={820} height={360} tiltY={3}>
              <div style={{ padding: 40, display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  <Clock size={36} color={theme.dangerMuted} />
                  <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 54, fontWeight: 700, color: theme.inkPrimary }}>
                    19:15
                  </span>
                  <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 22, color: theme.dangerMuted, marginLeft: 'auto' }}>
                    {props.prospect.gbp.closing_time
                      ? `Closed at ${props.prospect.gbp.closing_time}`
                      : 'After hours'}
                  </span>
                </div>
                <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 26, color: theme.inkSecondary, lineHeight: 1.4 }}>
                  Homeowner is finally off work, ready to book a roof or renovation inspection — voicemail only.
                </div>
              </div>
            </EditorialCard>

            <EditorialCard theme={theme} accent={accent} enterFrame={45} width={820} height={360} tiltY={-3}>
              <div style={{ padding: 40, display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  <PhoneDisconnect size={36} color={accent} />
                  <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 54, fontWeight: 700, color: theme.inkPrimary }}>
                    11:00
                  </span>
                  <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 22, color: accent, marginLeft: 'auto' }}>
                    On site with tools
                  </span>
                </div>
                <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 26, color: theme.inkSecondary, lineHeight: 1.4 }}>
                  You can&apos;t drop everything mid-job. By the time you call back, they&apos;ve spoken to another firm.
                </div>
              </div>
            </EditorialCard>
          </div>
        </AbsoluteFill>
      </Sequence>

      {/* SCENE 02B — Custom Incision #2a: 24/7 Danish AI Receptionist branded for prospect */}
      <Sequence
        from={Math.round((s02.startSec + 22) * fps)}
        durationInFrames={Math.max(1, Math.round((s02.endSec - s02.startSec - 24) * fps))}
      >
        <AbsoluteFill
          style={{
            padding: '76px 96px',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 56,
          }}
        >
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 24 }}>
            <EditorialHeadline
              theme={theme}
              accent={accent}
              eyebrow={`24/7 DANISH RECEPTIONIST · ${props.prospect.company.name.toUpperCase()}`}
              line1="Answered in seconds."
              emphasis="Naturally in Danish."
              enterFrame={0}
              fontSize={54}
            />
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              {['Job Type & Scope', 'Postcode & Area', 'Budget Range', 'Handles Interruptions'].map((tag) => (
                <div
                  key={tag}
                  style={{
                    padding: '10px 18px',
                    borderRadius: 999,
                    border: `1px solid ${theme.cardBorder}`,
                    backgroundColor: theme.cardBg,
                    color: theme.inkPrimary,
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 20,
                  }}
                >
                  {tag}
                </div>
              ))}
            </div>
          </div>
          <EditorialCard theme={theme} accent={accent} enterFrame={8} width={780} height={540} tiltY={-5}>
            <SafeAssetImage
              srcRel={props.appScreenshots.inbox}
              fallbackLabel={`Nordic-Omni · ${props.prospect.company.name} Live Danish Receptionist`}
              theme={theme}
            />
          </EditorialCard>
        </AbsoluteFill>
      </Sequence>

      {/* SCENE 03A — 40-Minute Wasted Drive Route Animation */}
      <Sequence
        from={Math.round((s03.startSec + 2) * fps)}
        durationInFrames={Math.max(1, Math.round(12 * fps))}
      >
        <AbsoluteFill
          style={{
            padding: '92px 110px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: 40,
          }}
        >
          <EditorialHeadline
            theme={theme}
            accent={theme.dangerMuted}
            eyebrow="03 · UNNECESSARY SITE VISITS"
            line1="40 minutes in the van —"
            emphasis="wrong budget."
            enterFrame={0}
            fontSize={64}
          />
          <EditorialCard theme={theme} accent={theme.dangerMuted} enterFrame={10} width={1680} height={280} tiltY={0} tiltX={1}>
            <div style={{ padding: '44px 64px', position: 'relative', height: '100%' }}>
              <RoutePathGraphic
                accent={theme.dangerMuted}
                ink={theme.inkPrimary}
                enterFrame={18}
              />
            </div>
          </EditorialCard>
        </AbsoluteFill>
      </Sequence>

      {/* SCENE 03B — Private App + AI Receptionist ON/OFF Toggle */}
      <Sequence
        from={Math.round((s03.startSec + 14) * fps)}
        durationInFrames={Math.max(1, Math.round((s03.endSec - s03.startSec - 19) * fps))}
      >
        <AbsoluteFill
          style={{
            padding: '76px 96px',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 56,
          }}
        >
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 26 }}>
            <EditorialHeadline
              theme={theme}
              accent={accent}
              eyebrow="FULL OWNER CONTROL"
              line1="Qualified leads in your app."
              emphasis="Switch off anytime."
              enterFrame={0}
              fontSize={52}
            />
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 18,
                padding: '20px 26px',
                borderRadius: 14,
                backgroundColor: theme.cardBg,
                border: `1px solid ${theme.cardBorder}`,
                width: 'fit-content',
              }}
            >
              {frame % 90 < 45 ? (
                <ToggleRight size={44} color={theme.successMuted} weight="fill" />
              ) : (
                <ToggleLeft size={44} color={theme.inkMuted} weight="fill" />
              )}
              <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 24, color: theme.inkPrimary }}>
                AI Receptionist · Instant On / Off
              </span>
            </div>
          </div>
          <EditorialCard theme={theme} accent={accent} enterFrame={8} width={780} height={540} tiltY={-5}>
            <SafeAssetImage
              srcRel={props.appScreenshots.receptionistToggle ?? props.appScreenshots.inbox}
              fallbackLabel="Nordic-Omni · Qualified Lead Card & Call Recording"
              theme={theme}
            />
          </EditorialCard>
        </AbsoluteFill>
      </Sequence>

      {/* SCENE 04A — 16:00 On Site vs 20:00 Kitchen Table */}
      <Sequence
        from={Math.round((s04.startSec + 2) * fps)}
        durationInFrames={Math.max(1, Math.round(9 * fps))}
      >
        <AbsoluteFill
          style={{
            padding: '92px 110px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: 44,
          }}
        >
          <EditorialHeadline
            theme={theme}
            accent={accent}
            eyebrow="04 · QUOTING WITHOUT THE SECOND SHIFT"
            line1="Finish on site at 16:00."
            emphasis="Not at the kitchen table at 20:00."
            enterFrame={0}
            fontSize={62}
          />
        </AbsoluteFill>
      </Sequence>

      {/* SCENE 04B — Custom Incision #2b: Draft Quote with Danish 25% VAT + Approval Gate */}
      <Sequence
        from={Math.round((s04.startSec + 11) * fps)}
        durationInFrames={Math.max(1, Math.round((s04.endSec - s04.startSec - 15) * fps))}
      >
        <AbsoluteFill
          style={{
            padding: '76px 96px',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 56,
          }}
        >
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 24 }}>
            <EditorialHeadline
              theme={theme}
              accent={accent}
              eyebrow={`DRAFT QUOTE · ${props.prospect.company.name.toUpperCase()}`}
              line1="Voice, notes, or photo ->"
              emphasis="Danish VAT draft in minutes."
              enterFrame={0}
              fontSize={52}
            />
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                padding: '16px 22px',
                borderRadius: 12,
                backgroundColor: theme.cardBg,
                border: `1px solid ${accent}`,
                width: 'fit-content',
              }}
            >
              <ShieldCheck size={30} color={accent} weight="fill" />
              <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 22, color: theme.inkPrimary, fontWeight: 600 }}>
                Nothing gets sent without your approval
              </span>
            </div>
          </div>
          <EditorialCard theme={theme} accent={accent} enterFrame={8} width={780} height={540} tiltY={-5}>
            <SafeAssetImage
              srcRel={props.appScreenshots.draftQuoteVat}
              fallbackLabel={`${props.prospect.company.name} — Vejledende overslag inkl. 25% moms`}
              theme={theme}
            />
          </EditorialCard>
        </AbsoluteFill>
      </Sequence>

      {/* SCENE 05 — Custom Incision #3: Real Scraped Project Photos -> Active GBP + 1-Tap Review */}
      <Sequence
        from={Math.round((s05.startSec + 3) * fps)}
        durationInFrames={Math.max(1, Math.round((s05.endSec - s05.startSec - 7) * fps))}
      >
        <AbsoluteFill
          style={{
            padding: '76px 96px',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 56,
          }}
        >
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 24 }}>
            <EditorialHeadline
              theme={theme}
              accent={accent}
              eyebrow="05 · GOOGLE BUSINESS PROFILE"
              line1="Drop site photos in."
              emphasis="One-tap homeowner reviews."
              enterFrame={0}
              fontSize={52}
            />
            <div style={{ display: 'flex', gap: 16 }}>
              {prospectPhotos.slice(0, 3).map((photoRel, idx) => (
                <EditorialCard
                  key={photoRel}
                  theme={theme}
                  accent={accent}
                  enterFrame={14 + idx * 10}
                  width={220}
                  height={160}
                  tiltY={0}
                >
                  <SafeAssetImage srcRel={photoRel} fallbackLabel="Site Photo" theme={theme} />
                </EditorialCard>
              ))}
            </div>
          </div>
          <EditorialCard theme={theme} accent={accent} enterFrame={8} width={740} height={540} tiltY={-5}>
            <SafeAssetImage
              srcRel={props.appScreenshots.gbpUpload ?? gbpImgRel}
              fallbackLabel={`${props.prospect.company.name} — Google Business Profile & 1-Tap Review`}
              theme={theme}
            />
          </EditorialCard>
        </AbsoluteFill>
      </Sequence>

      {/* SCENE 06 & 07 — Simple Danish Assistant + Try It Yourself Below */}
      <Sequence
        from={Math.round((s06.startSec + 4) * fps)}
        durationInFrames={Math.max(1, Math.round((s07.endSec - s06.startSec - 18) * fps))}
      >
        <AbsoluteFill
          style={{
            padding: '76px 96px',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 56,
          }}
        >
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 24 }}>
            <EditorialHeadline
              theme={theme}
              accent={accent}
              eyebrow="06–07 · TRY IT YOURSELF BELOW"
              line1="Talk to your AI Assistant"
              emphasis="in Danish."
              enterFrame={0}
              fontSize={54}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {[
                { icon: Microphone, text: 'Type or tap the mic — speak naturally in Danish' },
                { icon: ShieldCheck, text: 'Internal notes stay private — you choose what customers hear' },
                { icon: PhoneCall, text: 'Give your receptionist a live test call & interrupt it mid-sentence' },
              ].map(({ icon: Icon, text }) => (
                <div
                  key={text}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                    color: theme.inkSecondary,
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 23,
                  }}
                >
                  <Icon size={26} color={accent} />
                  <span>{text}</span>
                </div>
              ))}
            </div>
          </div>
          <EditorialCard theme={theme} accent={accent} enterFrame={8} width={760} height={540} tiltY={-5}>
            <SafeAssetImage
              srcRel={props.appScreenshots.aiAssistant ?? heroImgRel}
              fallbackLabel={`Nordic-Omni · AI Assistant pre-loaded for ${props.prospect.company.name}`}
              theme={theme}
            />
          </EditorialCard>
        </AbsoluteFill>
      </Sequence>

      {/* LAYER 2: Master Talking-Head Video (Hybrid Full-Screen vs Rounded Loom PiP vs Hidden) */}
      <TalkingHeadLayer
        src={staticFile(props.masterVideoFile)}
        mode={mode}
        pipRing={theme.pipRing}
      />

      {/* LAYER 3: Optional Toggleable Subtitles */}
      <SubtitleOverlay
        words={props.timeline.words}
        enabled={props.showSubtitles}
        theme={theme}
      />
    </AbsoluteFill>
  );
};

const TalkingHeadLayer: React.FC<{
  src: string;
  mode: LayoutMode;
  pipRing: string;
}> = ({ src, mode, pipRing }) => {
  // Always keep OffthreadVideo mounted so audio stays 100% continuous and frame-locked!
  const isFull = mode === 'full_speaker';
  const isPip = mode === 'hybrid_pip';

  const containerStyle: React.CSSProperties = isFull
    ? {
        position: 'absolute',
        inset: 0,
        width: 1920,
        height: 1080,
        borderRadius: 0,
        overflow: 'hidden',
        opacity: 1,
      }
    : isPip
      ? {
          position: 'absolute',
          left: 56,
          bottom: 52,
          width: 248,
          height: 248,
          borderRadius: 999,
          overflow: 'hidden',
          border: `3px solid ${pipRing}`,
          boxShadow: '0 20px 44px rgba(0,0,0,0.55)',
          opacity: 1,
        }
      : {
          // Keep mounted offscreen at 1px for uninterrupted audio during full-screen story animations
          position: 'absolute',
          left: -10,
          top: -10,
          width: 2,
          height: 2,
          opacity: 0,
          pointerEvents: 'none',
        };

  return (
    <div style={containerStyle}>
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

const RoutePathGraphic: React.FC<{
  accent: string;
  ink: string;
  enterFrame: number;
}> = ({ accent, ink, enterFrame }) => {
  const frame = useCurrentFrame();
  const progress = interpolate(frame, [enterFrame, enterFrame + 48], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const d = 'M 80 110 C 420 20, 980 200, 1460 95';
  const evolved = evolvePath(progress, d);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <svg width="100%" height="100%" viewBox="0 0 1560 200">
        <path
          d={d}
          fill="none"
          stroke={accent}
          strokeWidth={4}
          strokeDasharray={evolved.strokeDasharray}
          strokeDashoffset={evolved.strokeDashoffset}
          strokeLinecap="round"
        />
      </svg>
      <div
        style={{
          position: 'absolute',
          left: 20,
          bottom: 12,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          color: ink,
          fontFamily: 'Inter, sans-serif',
          fontSize: 22,
        }}
      >
        <MapPin size={26} color={accent} weight="fill" />
        <span>Workshop · 0 min</span>
      </div>
      <div
        style={{
          position: 'absolute',
          right: 20,
          bottom: 12,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          color: accent,
          fontFamily: 'Inter, sans-serif',
          fontSize: 24,
          fontWeight: 600,
        }}
      >
        <span>40 min drive · Budget mismatch</span>
      </div>
    </div>
  );
};
