import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { computeNullCamera } from '../camera/useNullCamera';
import {
  FilmGrainAndVignette,
  FrostedGlassPanel,
  ImanFilterDefs,
  ImanKineticHeadline,
  MacroUIWalkthrough,
  SpeakerMode,
  StrictLoomBubbleLayer,
} from '../components/TactileStage';
import { Iman3DWorldLayer, WorldSceneId } from '../three/Iman3DWorlds';
import { MasterVideoProps } from '../types';

interface StoryBeat {
  id: string;
  startSec: number;
  endSec: number;
  speakerMode: SpeakerMode;
  worldId: WorldSceneId;
  entryWhip: 'left' | 'right' | 'up' | 'down' | 'zoom' | 'none';
  exitWhip: 'left' | 'right' | 'up' | 'down' | 'zoom' | 'none';
  basePos: [number, number, number];
  endPos: [number, number, number];
  lookAtStart: [number, number, number];
  lookAtEnd: [number, number, number];
  eyebrow: string;
  line1: string;
  emphasis: string;
  accent?: string;
  metricBadge?: { value: string; label: string };
  macroUI?: {
    screenshotKey: keyof MasterVideoProps['appScreenshots'];
    badgeTitle: string;
    calloutText: string;
    focusX: number;
    focusY: number;
    zoomScale: number;
    tiltY: number;
  };
  sfx?: { file: string; volume: number };
}

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

/**
 * Exact 4:50 (290.17s) beat timeline locked to FFmpeg silencedetect speech boundaries
 * of Scalix_Elite_Master_Edited.mp4.
 *
 * STRICT SPEAKER RULE:
 * - HIDDEN_STORY        -> Speaker is 100% hidden; full-screen 3D Iman Gadzhi world
 * - LOOM_BUBBLE_MACRO_UI -> Speaker locked in 224px Loom bubble (bottom-left);
 *                           real Nordic-Omni UI fills 88% of screen with macro zoom.
 */
export function buildV2Beats(companyName: string): StoryBeat[] {
  const co = companyName.toUpperCase();
  return [
    // SECTION 01 — GOOGLE VISIBILITY (0.00 - 38.08s)
    {
      id: 'b01_google_hook',
      startSec: 0,
      endSec: 18.5,
      speakerMode: 'HIDDEN_STORY',
      worldId: 'google_visibility',
      entryWhip: 'none',
      exitWhip: 'down',
      basePos: [-5.5, 2.2, 8.2],
      endPos: [1.8, 1.4, 5.4],
      lookAtStart: [-0.8, 0.2, -1.6],
      lookAtEnd: [0.4, 0.4, -1.8],
      eyebrow: `01 · GOOGLE VISIBILITY · ${co}`,
      line1: 'Even referrals search you on',
      emphasis: 'Google first.',
      metricBadge: { value: '94%', label: 'Check Google before calling' },
      sfx: { file: 'audio/sfx_sub_whoosh.wav', volume: 0.24 },
    },
    {
      id: 'b01_visibility_ui',
      startSec: 18.5,
      endSec: 38.08,
      speakerMode: 'LOOM_BUBBLE_MACRO_UI',
      worldId: 'macro_ui_backdrop',
      entryWhip: 'up',
      exitWhip: 'right',
      basePos: [0, 1.4, 7.5],
      endPos: [0.8, 1.2, 6.2],
      lookAtStart: [0, 0, 0],
      lookAtEnd: [0, 0, -1],
      eyebrow: 'NO SEO AGENCY FLUFF',
      line1: 'Make better use of',
      emphasis: 'every enquiry.',
      macroUI: {
        screenshotKey: 'inbox',
        badgeTitle: `${co} · LIVE ENQUIRY COMMAND`,
        calloutText: 'Active profile · Real photos · Instant response',
        focusX: 0.52,
        focusY: 0.34,
        zoomScale: 1.55,
        tiltY: -6,
      },
      sfx: { file: 'audio/sfx_card_slide.wav', volume: 0.24 },
    },

    // SECTION 02 — MISSED CALLS (38.08 - 92.15s)
    {
      id: 'b02_missed_1915',
      startSec: 38.08,
      endSec: 55.5,
      speakerMode: 'HIDDEN_STORY',
      worldId: 'missed_calls_clock',
      entryWhip: 'left',
      exitWhip: 'zoom',
      basePos: [-4.2, 1.6, 7.8],
      endPos: [2.4, 0.9, 5.1],
      lookAtStart: [-1.4, 0.5, -1.4],
      lookAtEnd: [2.2, 0.4, -1.1],
      eyebrow: '02 · THE 19:15 & 11:00 GAP',
      line1: 'Homeowners call when you',
      emphasis: "can't pick up.",
      accent: '#D96B5A',
      metricBadge: { value: '19:15 · 11:00', label: 'After hours & on site with tools' },
      sfx: { file: 'audio/sfx_phone_buzz.wav', volume: 0.28 },
    },
    {
      id: 'b02_ai_core',
      startSec: 55.5,
      endSec: 68.49,
      speakerMode: 'HIDDEN_STORY',
      worldId: 'ai_receptionist_core',
      entryWhip: 'zoom',
      exitWhip: 'down',
      basePos: [0, 1.1, 7.6],
      endPos: [2.2, 1.4, 4.8],
      lookAtStart: [0, 0.5, -1.2],
      lookAtEnd: [0, 0.5, -1.2],
      eyebrow: `24/7 DANISH RECEPTIONIST · ${co}`,
      line1: 'Answered in 2 seconds.',
      emphasis: 'Naturally in Danish.',
      metricBadge: { value: '24/7', label: 'Handles interruptions · Captures scope & budget' },
      sfx: { file: 'audio/sfx_sub_whoosh.wav', volume: 0.25 },
    },
    {
      id: 'b02_receptionist_ui',
      startSec: 68.49,
      endSec: 92.15,
      speakerMode: 'LOOM_BUBBLE_MACRO_UI',
      worldId: 'macro_ui_backdrop',
      entryWhip: 'up',
      exitWhip: 'left',
      basePos: [0, 1.3, 7.2],
      endPos: [-0.8, 1.1, 6.0],
      lookAtStart: [0, 0, 0],
      lookAtEnd: [0, 0, -1],
      eyebrow: 'LIVE CALL QUALIFICATION',
      line1: 'Every detail captured',
      emphasis: 'automatically.',
      macroUI: {
        screenshotKey: 'inbox',
        badgeTitle: `NORDIC-OMNI · ${co} RECEPTIONIST`,
        calloutText: 'Job scope · Postcode · Budget captured in Danish',
        focusX: 0.44,
        focusY: 0.48,
        zoomScale: 1.62,
        tiltY: -5,
      },
      sfx: { file: 'audio/sfx_card_slide.wav', volume: 0.24 },
    },

    // SECTION 03 — UNNECESSARY SITE VISITS (92.15 - 126.63s)
    {
      id: 'b03_wasted_drive',
      startSec: 92.15,
      endSec: 109.7,
      speakerMode: 'HIDDEN_STORY',
      worldId: 'wasted_drive_highway',
      entryWhip: 'right',
      exitWhip: 'left',
      basePos: [-6.5, 2.8, 8.5],
      endPos: [3.2, 1.4, -4.5],
      lookAtStart: [-1.0, -1.4, 0],
      lookAtEnd: [4.5, -0.4, -11],
      eyebrow: '03 · UNNECESSARY SITE VISITS',
      line1: '40 minutes in the van —',
      emphasis: 'wrong budget.',
      accent: '#D96B5A',
      metricBadge: { value: '80 min', label: 'Round trip lost before checking budget' },
      sfx: { file: 'audio/sfx_sub_whoosh.wav', volume: 0.28 },
    },
    {
      id: 'b03_toggle_ui',
      startSec: 109.7,
      endSec: 126.63,
      speakerMode: 'LOOM_BUBBLE_MACRO_UI',
      worldId: 'macro_ui_backdrop',
      entryWhip: 'right',
      exitWhip: 'down',
      basePos: [0, 1.3, 7.2],
      endPos: [0.6, 1.1, 6.2],
      lookAtStart: [0, 0, 0],
      lookAtEnd: [0, 0, -1],
      eyebrow: 'FULL OWNER CONTROL',
      line1: 'Switch AI off anytime.',
      emphasis: "You're still running it.",
      macroUI: {
        screenshotKey: 'receptionistToggle',
        badgeTitle: 'NORDIC-OMNI · INSTANT ON / OFF CONTROL',
        calloutText: 'Call recording + summary · One-tap receptionist toggle',
        focusX: 0.56,
        focusY: 0.42,
        zoomScale: 1.65,
        tiltY: 6,
      },
      sfx: { file: 'audio/sfx_ui_click.wav', volume: 0.3 },
    },

    // SECTION 04 — QUOTING (126.63 - 160.68s)
    {
      id: 'b04_kitchen_vs_site',
      startSec: 126.63,
      endSec: 142.16,
      speakerMode: 'HIDDEN_STORY',
      worldId: 'kitchen_vs_site',
      entryWhip: 'up',
      exitWhip: 'zoom',
      basePos: [-4.5, 1.6, 6.8],
      endPos: [3.8, 1.3, 5.2],
      lookAtStart: [-3.0, 0.2, -1.6],
      lookAtEnd: [3.1, 0.5, -1.4],
      eyebrow: '04 · QUOTING WITHOUT THE SECOND SHIFT',
      line1: 'Finish on site at 16:00.',
      emphasis: 'Not at the kitchen table at 20:00.',
      metricBadge: { value: '16:00 vs 20:00', label: 'Voice, notes, or photo -> draft in minutes' },
      sfx: { file: 'audio/sfx_card_slide.wav', volume: 0.26 },
    },
    {
      id: 'b04_vat_quote_ui',
      startSec: 142.16,
      endSec: 160.68,
      speakerMode: 'LOOM_BUBBLE_MACRO_UI',
      worldId: 'macro_ui_backdrop',
      entryWhip: 'zoom',
      exitWhip: 'up',
      basePos: [0, 1.2, 7.0],
      endPos: [-0.6, 1.0, 5.9],
      lookAtStart: [0, 0, 0],
      lookAtEnd: [0, 0, -1],
      eyebrow: '25% DANISH MOMS · APPROVAL GATE',
      line1: 'Draft ready in minutes.',
      emphasis: 'Nothing sent without approval.',
      macroUI: {
        screenshotKey: 'draftQuoteVat',
        badgeTitle: `${co} · DRAFT QUOTE + 25% DANISH VAT`,
        calloutText: 'Your rates · 25% moms calculated · Owner approval required',
        focusX: 0.55,
        focusY: 0.46,
        zoomScale: 1.65,
        tiltY: -6,
      },
      sfx: { file: 'audio/sfx_ui_click.wav', volume: 0.28 },
    },

    // SECTION 05 — GOOGLE BUSINESS PROFILE (160.68 - 190.72s)
    {
      id: 'b05_gbp_3d',
      startSec: 160.68,
      endSec: 174.5,
      speakerMode: 'HIDDEN_STORY',
      worldId: 'gbp_photo_monolith',
      entryWhip: 'down',
      exitWhip: 'zoom',
      basePos: [-3.4, 1.6, 7.8],
      endPos: [2.6, 1.2, 5.4],
      lookAtStart: [0, 0.4, -1.5],
      lookAtEnd: [0, 0.8, -1.5],
      eyebrow: '05 · GOOGLE BUSINESS PROFILE',
      line1: 'Real site work,',
      emphasis: 'visible on Google.',
      metricBadge: { value: 'Reviews', label: 'Before-and-after photos + 1-tap reviews' },
      sfx: { file: 'audio/sfx_card_slide.wav', volume: 0.25 },
    },
    {
      id: 'b05_gbp_ui',
      startSec: 174.5,
      endSec: 190.72,
      speakerMode: 'LOOM_BUBBLE_MACRO_UI',
      worldId: 'macro_ui_backdrop',
      entryWhip: 'zoom',
      exitWhip: 'right',
      basePos: [0, 1.2, 7.2],
      endPos: [0.5, 1.0, 6.2],
      lookAtStart: [0, 0, 0],
      lookAtEnd: [0, 0, -1],
      eyebrow: 'DROP PHOTOS · 1-TAP REVIEW LINK',
      line1: 'Updated automatically',
      emphasis: 'when the job wraps.',
      macroUI: {
        screenshotKey: 'gbpUpload',
        badgeTitle: `${co} · PHOTO DROP & 1-TAP REVIEW`,
        calloutText: 'Drop site photos -> GBP stays active · 1-tap review link',
        focusX: 0.5,
        focusY: 0.45,
        zoomScale: 1.58,
        tiltY: 5,
      },
      sfx: { file: 'audio/sfx_ui_click.wav', volume: 0.28 },
    },

    // SECTION 06 — KEEPING THINGS SIMPLE (190.72 - 229.70s)
    {
      id: 'b06_kill_bloat',
      startSec: 190.72,
      endSec: 207.68,
      speakerMode: 'HIDDEN_STORY',
      worldId: 'kill_bloat_implode',
      entryWhip: 'left',
      exitWhip: 'zoom',
      basePos: [0, 2.0, 8.6],
      endPos: [0.6, 0.9, 4.8],
      lookAtStart: [0, 0.4, -1.5],
      lookAtEnd: [0, 0.4, -1.5],
      eyebrow: '06 · ZERO NEW SOFTWARE TO LEARN',
      line1: 'Talk to it like someone',
      emphasis: 'on your team.',
      metricBadge: { value: '1 Assistant', label: 'Hours · Prices · Job rules in plain Danish' },
      sfx: { file: 'audio/sfx_sub_whoosh.wav', volume: 0.28 },
    },
    {
      id: 'b06_assistant_ui',
      startSec: 207.68,
      endSec: 229.7,
      speakerMode: 'LOOM_BUBBLE_MACRO_UI',
      worldId: 'macro_ui_backdrop',
      entryWhip: 'zoom',
      exitWhip: 'right',
      basePos: [0, 1.2, 7.2],
      endPos: [-0.5, 1.0, 6.1],
      lookAtStart: [0, 0, 0],
      lookAtEnd: [0, 0, -1],
      eyebrow: 'PRIVATE AI ASSISTANT',
      line1: 'Our technical team runs',
      emphasis: 'everything behind the scenes.',
      macroUI: {
        screenshotKey: 'aiAssistant',
        badgeTitle: `NORDIC-OMNI · ${co} AI ASSISTANT`,
        calloutText: 'Speak or type Danish · Internal info stays 100% private',
        focusX: 0.52,
        focusY: 0.56,
        zoomScale: 1.6,
        tiltY: -6,
      },
      sfx: { file: 'audio/sfx_card_slide.wav', volume: 0.24 },
    },

    // SECTION 07 — TRY IT YOURSELF BELOW (229.70 - 290.17s)
    {
      id: 'b07_sandbox_ui',
      startSec: 229.7,
      endSec: 266.88,
      speakerMode: 'LOOM_BUBBLE_MACRO_UI',
      worldId: 'macro_ui_backdrop',
      entryWhip: 'left',
      exitWhip: 'down',
      basePos: [0, 1.2, 7.2],
      endPos: [0.6, 1.0, 6.0],
      lookAtStart: [0, 0, 0],
      lookAtEnd: [0, 0, -1],
      eyebrow: '07 · PRE-LOADED FOR YOUR BUSINESS',
      line1: 'Give your receptionist',
      emphasis: 'a live test call.',
      macroUI: {
        screenshotKey: 'aiAssistant',
        badgeTitle: `${co} · LIVE SANDBOX READY BELOW`,
        calloutText: '5–10 min Danish setup · Interrupt the AI mid-sentence',
        focusX: 0.48,
        focusY: 0.44,
        zoomScale: 1.55,
        tiltY: 5,
      },
      sfx: { file: 'audio/sfx_ui_click.wav', volume: 0.26 },
    },
    {
      id: 'b07_cta_vault',
      startSec: 266.88,
      endSec: 290.17,
      speakerMode: 'HIDDEN_STORY',
      worldId: 'cta_vault_dial',
      entryWhip: 'up',
      exitWhip: 'none',
      basePos: [0, 1.3, 8.2],
      endPos: [0, 0.7, 5.4],
      lookAtStart: [0, 0.4, -1.8],
      lookAtEnd: [0, 0.4, -1.8],
      eyebrow: `BUILT FOR ${co}`,
      line1: 'Open your AI Assistant',
      emphasis: 'right below this video.',
      metricBadge: { value: '↓ BELOW', label: 'Pre-loaded with your website · Ready to test' },
      sfx: { file: 'audio/sfx_sub_whoosh.wav', volume: 0.22 },
    },
  ];
}

export const ScalixMasterLoomV2: React.FC<MasterVideoProps> = (props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sec = frame / fps;
  const accent = '#D4A853';

  const beats = buildV2Beats(props.prospect.company.name);
  const activeBeat =
    beats.find((b) => sec >= b.startSec && sec < b.endSec) ?? beats[beats.length - 1];

  const localFrame = Math.max(0, frame - Math.round(activeBeat.startSec * fps));
  const durationFrames = Math.max(1, Math.round((activeBeat.endSec - activeBeat.startSec) * fps));

  const cam = computeNullCamera({
    localFrame,
    durationFrames,
    fps,
    basePos: activeBeat.basePos,
    endPos: activeBeat.endPos,
    lookAtStart: activeBeat.lookAtStart,
    lookAtEnd: activeBeat.lookAtEnd,
    entryWhip: activeBeat.entryWhip,
    exitWhip: activeBeat.exitWhip,
  });

  const beatAccent = activeBeat.accent ?? accent;
  const bedGain = dbToLinear(props.ambientVolumeDb ?? -24);
  const hasBlur = cam.blur[0] > 0.4 || cam.blur[1] > 0.4;

  return (
    <AbsoluteFill style={{ backgroundColor: '#0A0C11', overflow: 'hidden' }}>
      {/* SVG Filters (10 fps subtle wobble + velocity-driven directional motion blur) */}
      <ImanFilterDefs blurX={cam.blur[0]} blurY={cam.blur[1]} />

      {/* Calm Real Documentary Music Bed (Piano Magic Motive -> Sweet September) */}
      <Audio src={staticFile(props.ambientBedFile)} volume={bedGain} />

      {/* Timed Subtle Editorial SFX on major transitions */}
      {props.enableSfx
        ? beats.map((b) =>
            b.sfx ? (
              <Sequence
                key={b.id}
                from={Math.max(0, Math.round(b.startSec * fps))}
                durationInFrames={45}
              >
                <Audio src={staticFile(b.sfx.file)} volume={b.sfx.volume} />
              </Sequence>
            ) : null,
          )
        : null}

      {/* LAYER 1 + 2: Synchronized 3D World + Macro UI wrapped in Whip Motion Blur */}
      <AbsoluteFill
        style={{
          filter: hasBlur ? 'url(#iman-motion-blur)' : undefined,
          transform: activeBeat.speakerMode === 'LOOM_BUBBLE_MACRO_UI' ? cam.cssTransform : undefined,
        }}
      >
        {/* Real WebGL <ThreeCanvas> Architectural World */}
        <Iman3DWorldLayer
          worldId={activeBeat.worldId}
          localFrame={localFrame}
          cam={cam}
          accent={beatAccent}
        />

        {/* STORY BEATS (Speaker 100% Hidden): Editorial Kinetic Type + Floating Frosted Metric */}
        {activeBeat.speakerMode === 'HIDDEN_STORY' ? (
          <AbsoluteFill
            style={{
              padding: '84px 104px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              pointerEvents: 'none',
            }}
          >
            <div style={{ maxWidth: 1120 }}>
              <ImanKineticHeadline
                eyebrow={activeBeat.eyebrow}
                line1={activeBeat.line1}
                emphasis={activeBeat.emphasis}
                accent={beatAccent}
                enterFrame={Math.round(activeBeat.startSec * fps)}
                fontSize={70}
              />
            </div>

            {activeBeat.metricBadge ? (
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <FrostedGlassPanel
                  width={540}
                  accent={beatAccent}
                  enterFrame={Math.round(activeBeat.startSec * fps) + 14}
                >
                  <div style={{ padding: '26px 34px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div
                      style={{
                        fontFamily: 'Inter, system-ui, sans-serif',
                        fontSize: 52,
                        fontWeight: 800,
                        letterSpacing: '-0.02em',
                        color: beatAccent,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {activeBeat.metricBadge.value}
                    </div>
                    <div
                      style={{
                        fontFamily: 'Inter, system-ui, sans-serif',
                        fontSize: 22,
                        color: '#E2E8F0',
                      }}
                    >
                      {activeBeat.metricBadge.label}
                    </div>
                  </div>
                </FrostedGlassPanel>
              </div>
            ) : null}
          </AbsoluteFill>
        ) : null}

        {/* MACRO UI BEATS (Speaker in Loom Bubble): 88%-frame readable 3D tilted app walkthrough */}
        {activeBeat.speakerMode === 'LOOM_BUBBLE_MACRO_UI' && activeBeat.macroUI ? (
          <Sequence
            from={Math.round(activeBeat.startSec * fps)}
            durationInFrames={durationFrames}
          >
            <MacroUIWalkthrough
              screenshotRel={
                props.appScreenshots[activeBeat.macroUI.screenshotKey] ?? 'app-ui/inbox.png'
              }
              badgeTitle={activeBeat.macroUI.badgeTitle}
              calloutText={activeBeat.macroUI.calloutText}
              accent={beatAccent}
              focusX={activeBeat.macroUI.focusX}
              focusY={activeBeat.macroUI.focusY}
              zoomScale={activeBeat.macroUI.zoomScale}
              tiltY={activeBeat.macroUI.tiltY}
              durationFrames={durationFrames}
            />
          </Sequence>
        ) : null}
      </AbsoluteFill>

      {/* LAYER 3: 15 fps Tactile 35mm Film Grain + Subtle Vignette */}
      <FilmGrainAndVignette />

      {/* LAYER 4: STRICT LOOM BUBBLE LAYER (Hidden on stories, circular bubble on UI, NEVER full screen) */}
      <StrictLoomBubbleLayer
        src={staticFile(props.masterVideoFile)}
        mode={activeBeat.speakerMode}
        accent={beatAccent}
      />

      {/* Subtle transition brightness dip for zero harsh hard-cut feel */}
      <AbsoluteFill
        style={{
          backgroundColor: '#05070A',
          opacity: interpolate(cam.cutVelocity, [0.55, 1], [0, 0.35], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          }),
          pointerEvents: 'none',
        }}
      />
    </AbsoluteFill>
  );
};
