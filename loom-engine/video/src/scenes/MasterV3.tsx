import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Img,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { computeNullCamera } from '../camera/useNullCamera';
import {
  FilmGrainAndVignette,
  ImanFilterDefs,
  MacroUIWalkthrough,
} from '../components/TactileStage';
import {
  FieldbookChapterScene,
  GlowingSquircleCard,
  IllustratedStoryScene,
  KillBloatHubScene,
  ObsidianAmberCanvas,
  SquircleIconName,
  V3SpeakerLayer,
  V3SpeakerMode,
} from '../components/ImanV3Stage';
import { buildMasterWordCues } from '../timeline/wordSync';
import { MasterVideoProps } from '../types';

type V3BeatKind =
  | {
      kind: 'fieldbook';
      mode: 'open_intro' | 'chapter_reveal';
      chapterNum: string;
      chapterTitle: string;
      subtitle: string;
    }
  | {
      kind: 'illustrated';
      imageRel: string;
      subjectSide: 'left' | 'right';
      eyebrow: string;
      line1: string;
      emphasis: string;
      metricBadge?: { value: string; label: string; triggerAbsSec?: number };
      squircles?: Array<{ icon: SquircleIconName; label: string; absSec: number; clickDelayFrames?: number }>;
      comparison?: { leftTop: string; leftSub: string; rightTop: string; rightSub: string; splitAbsSec: number };
      curvedNote?: { label: string; absSec: number };
    }
  | {
      kind: 'kill_bloat';
    }
  | {
      kind: 'macro_ui';
      screenshotKey: keyof MasterVideoProps['appScreenshots'];
      badgeTitle: string;
      calloutText: string;
      focusX: number;
      focusY: number;
      zoomScale: number;
      tiltY: number;
      hudPills?: Array<{ icon: SquircleIconName; label: string; absSec: number }>;
    }
  | {
      kind: 'aroll';
      lowerThirdTitle: string;
      lowerThirdSubtitle: string;
    };

interface V3Beat {
  id: string;
  startSec: number;
  endSec: number;
  speakerMode: V3SpeakerMode;
  entryWhip: 'left' | 'right' | 'up' | 'down' | 'zoom' | 'none';
  exitWhip: 'left' | 'right' | 'up' | 'down' | 'zoom' | 'none';
  accent?: string;
  sfx?: { file: string; volume: number };
  content: V3BeatKind;
}

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

const PRELOAD_STORY_IMAGES = [
  'stories/00_fieldbook_closed.png',
  'stories/00_fieldbook_open.png',
  'stories/01_homeowner_search.png',
  'stories/02_evening_1915.png',
  'stories/03_onsite_1100.png',
  'stories/04_van_drive_40min.png',
  'stories/05_kitchen_2000.png',
  'stories/06_finished_extension.png',
];

export function buildV3Beats(companyName: string): V3Beat[] {
  const co = companyName.toUpperCase();
  const cues = buildMasterWordCues();

  return [
    // INTRO — 0.00 -> 38.08s
    {
      id: 'ch00_fieldbook_open',
      startSec: 0,
      endSec: 2.8,
      speakerMode: 'HIDDEN_STORY',
      entryWhip: 'none',
      exitWhip: 'zoom',
      content: {
        kind: 'fieldbook',
        mode: 'open_intro',
        chapterNum: `BRIEFING · ${co}`,
        chapterTitle: '6 Operational Gaps Costing Jobs',
        subtitle: 'Built around your enquiries, site days & quoting',
      },
      sfx: { file: 'audio/sfx_sub_whoosh.wav', volume: 0.24 },
    },
    {
      id: 'ill01_google_search',
      startSec: 2.8,
      endSec: 21.1,
      speakerMode: 'HIDDEN_STORY',
      entryWhip: 'zoom',
      exitWhip: 'left',
      content: {
        kind: 'illustrated',
        imageRel: 'stories/01_homeowner_search.png',
        subjectSide: 'left',
        eyebrow: `01 · GOOGLE VISIBILITY · ${co}`,
        line1: 'Even referrals search you on',
        emphasis: 'Google first.',
        metricBadge: {
          value: '94%',
          label: 'Homeowners verify you on Google before calling',
          triggerAbsSec: cues.googleHook,
        },
        squircles: [
          { icon: 'camera', label: 'Real Photos', absSec: cues.proofPhotos, clickDelayFrames: 10 },
          { icon: 'star', label: 'Genuine Reviews', absSec: cues.proofReviews, clickDelayFrames: 10 },
          { icon: 'bolt', label: 'Responsive', absSec: cues.proofResponsive, clickDelayFrames: 10 },
        ],
      },
      sfx: { file: 'audio/sfx_card_slide.wav', volume: 0.22 },
    },
    {
      id: 'aroll01_no_seo',
      startSec: 21.1,
      endSec: 28.6,
      speakerMode: 'A_ROLL_RETURN',
      entryWhip: 'right',
      exitWhip: 'down',
      content: {
        kind: 'aroll',
        lowerThirdTitle: 'NO SEO AGENCY FLUFF',
        lowerThirdSubtitle: 'No ad spend · Make better use of enquiries you already get',
      },
    },
    {
      id: 'ui01_live_inbox',
      startSec: 28.6,
      endSec: 38.08,
      speakerMode: 'LOOM_BUBBLE_MACRO_UI',
      entryWhip: 'up',
      exitWhip: 'right',
      content: {
        kind: 'macro_ui',
        screenshotKey: 'inbox',
        badgeTitle: `${co} · LIVE ENQUIRY COMMAND`,
        calloutText: 'Every incoming call & web lead organized cleanly for you & your team',
        focusX: 0.62,
        focusY: 0.66,
        zoomScale: 1.5,
        tiltY: -6,
      },
      sfx: { file: 'audio/sfx_card_slide.wav', volume: 0.24 },
    },

    // SECTION 02 — MISSED CALLS (38.08 -> 92.15s)
    {
      id: 'ch02_missed_calls',
      startSec: 38.08,
      endSec: 39.6,
      speakerMode: 'HIDDEN_STORY',
      entryWhip: 'left',
      exitWhip: 'zoom',
      content: {
        kind: 'fieldbook',
        mode: 'chapter_reveal',
        chapterNum: 'CHAPTER 02',
        chapterTitle: 'The 19:15 & 11:00 Gap',
        subtitle: 'Why high-value renovation jobs go to whoever picks up first',
      },
      sfx: { file: 'audio/sfx_ui_click.wav', volume: 0.26 },
    },
    {
      id: 'ill02_evening_1915',
      startSec: 39.6,
      endSec: 50.8,
      speakerMode: 'HIDDEN_STORY',
      entryWhip: 'zoom',
      exitWhip: 'left',
      accent: '#D96B5A',
      content: {
        kind: 'illustrated',
        imageRel: 'stories/02_evening_1915.png',
        subjectSide: 'right',
        eyebrow: 'AFTER-HOURS ENQUIRY',
        line1: 'Homeowners call at 19:15',
        emphasis: 'after work.',
        metricBadge: {
          value: '19:15',
          label: 'Evening renovation calls hit voicemail for most contractors',
          triggerAbsSec: cues.evening1915,
        },
        curvedNote: {
          label: 'Ready to book a roof / bath job',
          absSec: cues.evening1915 + 3.2,
        },
      },
      sfx: { file: 'audio/sfx_phone_buzz.wav', volume: 0.28 },
    },
    {
      id: 'ill03_onsite_1100',
      startSec: 50.8,
      endSec: 67.8,
      speakerMode: 'HIDDEN_STORY',
      entryWhip: 'right',
      exitWhip: 'zoom',
      accent: '#D96B5A',
      content: {
        kind: 'illustrated',
        imageRel: 'stories/03_onsite_1100.png',
        subjectSide: 'left',
        eyebrow: 'MID-MORNING ON THE TOOLS',
        line1: 'At 11:00 your hands are',
        emphasis: 'on the roof.',
        metricBadge: {
          value: '11:00',
          label: 'By the time you call back, they hired someone else',
          triggerAbsSec: cues.morning1100,
        },
        squircles: [
          { icon: 'phone', label: 'Tools in Hand', absSec: cues.morning1100 + 2.5 },
          { icon: 'warn', label: 'Called Next Guy', absSec: 62.2 },
        ],
      },
      sfx: { file: 'audio/sfx_phone_buzz.wav', volume: 0.24 },
    },
    {
      id: 'ui02_receptionist',
      startSec: 67.8,
      endSec: 92.15,
      speakerMode: 'LOOM_BUBBLE_MACRO_UI',
      entryWhip: 'up',
      exitWhip: 'left',
      content: {
        kind: 'macro_ui',
        screenshotKey: 'inbox',
        badgeTitle: `24/7 DANISH RECEPTIONIST · ${co}`,
        calloutText: 'Connected to your +45 number & website · Scope, postcode & budget',
        focusX: 0.45,
        focusY: 0.5,
        zoomScale: 1.6,
        tiltY: -5,
        hudPills: [
          { icon: 'phone', label: '24/7 Danish', absSec: cues.ai247 },
          { icon: 'bolt', label: 'Phone + Web', absSec: cues.aiWebsite },
          { icon: 'sparkle', label: 'Interruption-Proof', absSec: cues.aiInterruption },
          { icon: 'check', label: 'Scope & Budget', absSec: cues.aiBudget },
        ],
      },
      sfx: { file: 'audio/sfx_card_slide.wav', volume: 0.24 },
    },

    // SECTION 03 — WASTED SITE VISITS (92.15 -> 129.20s)
    {
      id: 'ch03_site_visits',
      startSec: 92.15,
      endSec: 93.8,
      speakerMode: 'HIDDEN_STORY',
      entryWhip: 'right',
      exitWhip: 'zoom',
      content: {
        kind: 'fieldbook',
        mode: 'chapter_reveal',
        chapterNum: 'CHAPTER 03',
        chapterTitle: 'Stop Unnecessary Site Visits',
        subtitle: 'Filter mismatched budgets before starting the van',
      },
      sfx: { file: 'audio/sfx_ui_click.wav', volume: 0.25 },
    },
    {
      id: 'ill04_van_drive',
      startSec: 93.8,
      endSec: 109.2,
      speakerMode: 'HIDDEN_STORY',
      entryWhip: 'zoom',
      exitWhip: 'left',
      accent: '#D96B5A',
      content: {
        kind: 'illustrated',
        imageRel: 'stories/04_van_drive_40min.png',
        subjectSide: 'right',
        eyebrow: 'THE UNQUALIFIED ESTIMATE RUN',
        line1: '40 minutes in the van —',
        emphasis: 'wrong budget.',
        metricBadge: {
          value: '80 min',
          label: 'Round trip lost before checking postcode & price fit',
          triggerAbsSec: cues.van40Min,
        },
        squircles: [
          { icon: 'clock', label: '40 Min Drive', absSec: cues.van40Min },
          { icon: 'warn', label: 'Budget Mismatch', absSec: cues.wrongBudget },
        ],
      },
      sfx: { file: 'audio/sfx_sub_whoosh.wav', volume: 0.26 },
    },
    {
      id: 'ui03_toggle',
      startSec: 109.2,
      endSec: 125.7,
      speakerMode: 'LOOM_BUBBLE_MACRO_UI',
      entryWhip: 'right',
      exitWhip: 'down',
      content: {
        kind: 'macro_ui',
        screenshotKey: 'receptionistToggle',
        badgeTitle: `${co} · CALL RECORDINGS + ONE-TAP TOGGLE`,
        calloutText: 'Summary + recording in your app · Switch AI off anytime',
        focusX: 0.56,
        focusY: 0.44,
        zoomScale: 1.56,
        tiltY: 6,
        hudPills: [
          { icon: 'mic', label: 'Call Recordings', absSec: cues.recordings },
          { icon: 'shield', label: 'Switch Off Anytime', absSec: cues.switchOff },
        ],
      },
      sfx: { file: 'audio/sfx_ui_click.wav', volume: 0.28 },
    },
    {
      id: 'aroll02_still_control',
      startSec: 125.7,
      endSec: 129.2,
      speakerMode: 'A_ROLL_RETURN',
      entryWhip: 'up',
      exitWhip: 'zoom',
      content: {
        kind: 'aroll',
        lowerThirdTitle: "YOU'RE STILL RUNNING IT",
        lowerThirdSubtitle: 'One tap puts calls straight back to your phone',
      },
    },

    // SECTION 04 — QUOTING WITHOUT THE SECOND SHIFT (129.20 -> 160.30s)
    {
      id: 'ch04_quoting',
      startSec: 129.2,
      endSec: 131.3,
      speakerMode: 'HIDDEN_STORY',
      entryWhip: 'zoom',
      exitWhip: 'left',
      content: {
        kind: 'fieldbook',
        mode: 'chapter_reveal',
        chapterNum: 'CHAPTER 04',
        chapterTitle: 'No Kitchen-Table Second Shift',
        subtitle: 'Voice or scribbled notes -> draft quote with 25% moms',
      },
      sfx: { file: 'audio/sfx_ui_click.wav', volume: 0.25 },
    },
    {
      id: 'ill05_kitchen_table',
      startSec: 131.3,
      endSec: 141.9,
      speakerMode: 'HIDDEN_STORY',
      entryWhip: 'left',
      exitWhip: 'zoom',
      content: {
        kind: 'illustrated',
        imageRel: 'stories/05_kitchen_2000.png',
        subjectSide: 'left',
        eyebrow: 'SITE AT 16:00 · QUOTING AT 20:00',
        line1: 'Finish on site at 4 —',
        emphasis: 'not at the kitchen table at 8.',
        comparison: {
          leftTop: '16:00',
          leftSub: 'Finished on site',
          rightTop: '20:00',
          rightSub: 'Unpaid desk shift',
          splitAbsSec: cues.kitchenAt8,
        },
        curvedNote: {
          label: 'Faster quotes win more jobs',
          absSec: 138.2,
        },
      },
      sfx: { file: 'audio/sfx_card_slide.wav', volume: 0.24 },
    },
    {
      id: 'ui04_draft_quote',
      startSec: 141.9,
      endSec: 160.3,
      speakerMode: 'LOOM_BUBBLE_MACRO_UI',
      entryWhip: 'zoom',
      exitWhip: 'up',
      content: {
        kind: 'macro_ui',
        screenshotKey: 'draftQuoteVat',
        badgeTitle: `${co} · DRAFT QUOTE + 25% DANISH VAT`,
        calloutText: 'Say it out loud, type notes, or snap a photo · Your rates · Owner approval',
        focusX: 0.78,
        focusY: 0.42,
        zoomScale: 1.55,
        tiltY: -5,
        hudPills: [
          { icon: 'mic', label: 'Say Out Loud', absSec: 147.2 },
          { icon: 'note', label: 'Type Notes', absSec: cues.notesInput },
          { icon: 'camera', label: 'Snap Photo', absSec: cues.photoInput },
          { icon: 'shield', label: '25% Moms + Gate', absSec: cues.ownerApproval },
        ],
      },
      sfx: { file: 'audio/sfx_ui_click.wav', volume: 0.28 },
    },

    // SECTION 05 — GOOGLE BUSINESS PROFILE (160.30 -> 190.20s)
    {
      id: 'ch05_gbp',
      startSec: 160.3,
      endSec: 162.3,
      speakerMode: 'HIDDEN_STORY',
      entryWhip: 'down',
      exitWhip: 'zoom',
      content: {
        kind: 'fieldbook',
        mode: 'chapter_reveal',
        chapterNum: 'CHAPTER 05',
        chapterTitle: 'Show Your Craft on Google',
        subtitle: 'Turn completed builds into live proof & reviews automatically',
      },
      sfx: { file: 'audio/sfx_ui_click.wav', volume: 0.25 },
    },
    {
      id: 'ill06_finished_build',
      startSec: 162.3,
      endSec: 173.5,
      speakerMode: 'HIDDEN_STORY',
      entryWhip: 'zoom',
      exitWhip: 'right',
      content: {
        kind: 'illustrated',
        imageRel: 'stories/06_finished_extension.png',
        subjectSide: 'right',
        eyebrow: 'GOOGLE BUSINESS PROFILE',
        line1: 'Your finished work,',
        emphasis: 'visible to every search.',
        metricBadge: {
          value: 'Reviews',
          label: 'Before-and-after job photos + 1-tap homeowner reviews',
          triggerAbsSec: 170.8,
        },
      },
      sfx: { file: 'audio/sfx_card_slide.wav', volume: 0.24 },
    },
    {
      id: 'ui05_gbp',
      startSec: 173.5,
      endSec: 190.2,
      speakerMode: 'LOOM_BUBBLE_MACRO_UI',
      entryWhip: 'right',
      exitWhip: 'left',
      content: {
        kind: 'macro_ui',
        screenshotKey: 'gbpUpload',
        badgeTitle: `${co} · PHOTO DROP & 1-TAP REVIEW`,
        calloutText: 'Drop site photos -> GBP updated · 1-tap review link when job wraps',
        focusX: 0.5,
        focusY: 0.48,
        zoomScale: 1.54,
        tiltY: 5,
        hudPills: [
          { icon: 'camera', label: 'Before / After Photos', absSec: cues.gbpPhotos },
          { icon: 'star', label: '1-Tap Review Link', absSec: cues.oneTapReview },
        ],
      },
      sfx: { file: 'audio/sfx_ui_click.wav', volume: 0.26 },
    },

    // SECTION 06 — KILL BLOAT (190.20 -> 207.20s)
    {
      id: 'dyn01_kill_bloat',
      startSec: 190.2,
      endSec: 207.2,
      speakerMode: 'HIDDEN_STORY',
      entryWhip: 'left',
      exitWhip: 'zoom',
      content: {
        kind: 'kill_bloat',
      },
      sfx: { file: 'audio/sfx_sub_whoosh.wav', volume: 0.26 },
    },

    // SECTION 07 — TRY IT YOURSELF BELOW (207.20 -> 290.17s)
    {
      id: 'ui06_assistant_sandbox',
      startSec: 207.2,
      endSec: 266.6,
      speakerMode: 'LOOM_BUBBLE_MACRO_UI',
      entryWhip: 'zoom',
      exitWhip: 'up',
      content: {
        kind: 'macro_ui',
        screenshotKey: 'aiAssistant',
        badgeTitle: `${co} · LIVE SANDBOX READY BELOW`,
        calloutText: 'Pre-loaded from your website · 5–10 min Danish setup · Live test call',
        focusX: 0.5,
        focusY: 0.48,
        zoomScale: 1.54,
        tiltY: -5,
        hudPills: [
          { icon: 'sparkle', label: 'Pre-Loaded From Website', absSec: cues.fromWebsite },
          { icon: 'clock', label: '5–10 Min Setup', absSec: cues.fiveToTenMin },
          { icon: 'mic', label: 'Tap Mic · Speak Danish', absSec: cues.tapMic },
          { icon: 'phone', label: 'Interrupt on Test Call', absSec: cues.testCall },
        ],
      },
      sfx: { file: 'audio/sfx_ui_click.wav', volume: 0.28 },
    },
    {
      id: 'aroll03_honest_cta',
      startSec: 266.6,
      endSec: 290.17,
      speakerMode: 'A_ROLL_RETURN',
      entryWhip: 'down',
      exitWhip: 'none',
      content: {
        kind: 'aroll',
        lowerThirdTitle: `${co} · LIVE BELOW THIS VIDEO`,
        lowerThirdSubtitle: 'Transparent quoting limits · Our team steps in whenever needed',
      },
    },
  ];
}

export const ScalixMasterLoomV3: React.FC<MasterVideoProps> = (props) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  const accent = props.prospect.brand.accent_hex || '#D4A853';
  const companyName = props.prospect.company.name || 'Heide ApS';
  const beats = React.useMemo(() => buildV3Beats(companyName), [companyName]);
  const timeSec = frame / fps;

  const activeBeat =
    beats.find((b) => timeSec >= b.startSec && timeSec < b.endSec) ?? beats[beats.length - 1];
  const startFrame = Math.round(activeBeat.startSec * fps);
  const beatDur = Math.max(1, Math.round((activeBeat.endSec - activeBeat.startSec) * fps));
  const localFrame = Math.max(0, frame - startFrame);

  const cam = computeNullCamera({
    localFrame,
    durationFrames: beatDur,
    fps,
    basePos: [0, 1.3, 7.6],
    endPos: [0.4, 1.2, 6.2],
    lookAtStart: [0, 0.3, -1],
    lookAtEnd: [0, 0.3, -1],
    entryWhip: activeBeat.entryWhip,
    exitWhip: activeBeat.exitWhip,
  });

  // Gentle music ducking during narration and smooth 24-frame outro tail
  const outroFade = interpolate(frame, [durationInFrames - 24, durationInFrames], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const baseBedVol = dbToLinear(props.ambientVolumeDb ?? -24) * 0.72 * outroFade;

  return (
    <AbsoluteFill style={{ backgroundColor: '#070605', overflow: 'hidden' }}>
      <ImanFilterDefs blurX={cam.blur[0]} blurY={cam.blur[1]} />

      {/* Offscreen zero-flicker asset preloader */}
      <div style={{ position: 'absolute', left: '-100%', top: 0, opacity: 0, pointerEvents: 'none' }}>
        {PRELOAD_STORY_IMAGES.map((rel) => (
          <Img key={rel} src={staticFile(rel)} />
        ))}
        {Object.values(props.appScreenshots).map((rel, i) =>
          rel ? <Img key={i} src={staticFile(rel)} /> : null,
        )}
      </div>

      {/* Calm commercial-safe documentary music bed */}
      {props.ambientBedFile && (
        <Audio src={staticFile(props.ambientBedFile)} volume={baseBedVol} loop />
      )}

      {/* Targeted transition SFX */}
      {props.enableSfx &&
        beats.map((b) => {
          if (!b.sfx) return null;
          const sf = Math.round(b.startSec * fps);
          return (
            <Sequence key={`sfx-${b.id}`} from={sf} durationInFrames={60} layout="none">
              <Audio src={staticFile(b.sfx.file)} volume={b.sfx.volume} />
            </Sequence>
          );
        })}

      {/* Main Beat Stage */}
      <AbsoluteFill
        style={{
          filter: cam.blur[0] > 0.6 || cam.blur[1] > 0.6 ? 'url(#iman-motion-blur)' : undefined,
        }}
      >
        {beats.map((b) => {
          const bStart = Math.round(b.startSec * fps);
          const bDur = Math.max(1, Math.round((b.endSec - b.startSec) * fps));
          const c = b.content;

          return (
            <Sequence key={b.id} from={bStart} durationInFrames={bDur}>
              {c.kind === 'fieldbook' && (
                <FieldbookChapterScene
                  mode={c.mode}
                  chapterNum={c.chapterNum}
                  chapterTitle={c.chapterTitle}
                  subtitle={c.subtitle}
                  accent={b.accent ?? accent}
                  durationFrames={bDur}
                />
              )}

              {c.kind === 'illustrated' && (
                <IllustratedStoryScene
                  imageRel={c.imageRel}
                  subjectSide={c.subjectSide}
                  eyebrow={c.eyebrow}
                  line1={c.line1}
                  emphasis={c.emphasis}
                  accent={b.accent ?? accent}
                  metricBadge={
                    c.metricBadge
                      ? {
                          value: c.metricBadge.value,
                          label: c.metricBadge.label,
                          triggerLocalFrame:
                            c.metricBadge.triggerAbsSec !== undefined
                              ? Math.max(4, Math.round((c.metricBadge.triggerAbsSec - b.startSec) * fps))
                              : 14,
                        }
                      : undefined
                  }
                  squircles={c.squircles?.map((sq) => ({
                    icon: sq.icon,
                    label: sq.label,
                    localFrame: Math.max(4, Math.round((sq.absSec - b.startSec) * fps)),
                    clickOffset: sq.clickDelayFrames,
                  }))}
                  comparison={
                    c.comparison
                      ? {
                          leftTop: c.comparison.leftTop,
                          leftSub: c.comparison.leftSub,
                          rightTop: c.comparison.rightTop,
                          rightSub: c.comparison.rightSub,
                          splitFrame: Math.max(10, Math.round((c.comparison.splitAbsSec - b.startSec) * fps)),
                        }
                      : undefined
                  }
                  curvedNote={
                    c.curvedNote
                      ? {
                          label: c.curvedNote.label,
                          localFrame: Math.max(8, Math.round((c.curvedNote.absSec - b.startSec) * fps)),
                        }
                      : undefined
                  }
                  durationFrames={bDur}
                />
              )}

              {c.kind === 'kill_bloat' && (
                <KillBloatHubScene companyName={companyName} accent={accent} durationFrames={bDur} />
              )}

              {c.kind === 'macro_ui' && (
                <AbsoluteFill>
                  <ObsidianAmberCanvas glowX="50%" glowY="24%" glowColor={accent} intensity={0.2} />
                  <MacroUIWalkthrough
                    screenshotRel={props.appScreenshots[c.screenshotKey] || 'app-ui/inbox.png'}
                    badgeTitle={c.badgeTitle}
                    calloutText={c.calloutText}
                    accent={b.accent ?? accent}
                    focusX={c.focusX}
                    focusY={c.focusY}
                    zoomScale={c.zoomScale}
                    tiltY={c.tiltY}
                    durationFrames={bDur}
                  />
                  {/* Word-synced floating squircle pills along bottom-right edge */}
                  {c.hudPills && c.hudPills.length > 0 && (
                    <div
                      style={{
                        position: 'absolute',
                        right: 42,
                        bottom: 34,
                        display: 'flex',
                        gap: 18,
                        zIndex: 45,
                      }}
                    >
                      {c.hudPills.map((pill, idx) => (
                        <GlowingSquircleCard
                          key={idx}
                          icon={pill.icon}
                          label={pill.label}
                          accent={accent}
                          enterFrame={Math.max(8, Math.round((pill.absSec - b.startSec) * fps))}
                          clickFrame={Math.max(18, Math.round((pill.absSec - b.startSec) * fps) + 10)}
                          size={86}
                          tiltDeg={-3}
                        />
                      ))}
                    </div>
                  )}
                </AbsoluteFill>
              )}

              {c.kind === 'aroll' && <ObsidianAmberCanvas glowX="50%" glowY="50%" glowColor={accent} intensity={0.14} />}
            </Sequence>
          );
        })}
      </AbsoluteFill>

      {/* Persistent single <OffthreadVideo> speaker layer (audio never breaks) */}
      <V3SpeakerLayer
        src={staticFile(props.masterVideoFile)}
        mode={activeBeat.speakerMode}
        accent={accent}
        lowerThirdTitle={activeBeat.content.kind === 'aroll' ? activeBeat.content.lowerThirdTitle : undefined}
        lowerThirdSubtitle={
          activeBeat.content.kind === 'aroll' ? activeBeat.content.lowerThirdSubtitle : undefined
        }
        aRollEnterFrame={startFrame}
      />

      {/* Unified 35mm film grain & dark vignette across every mode */}
      <FilmGrainAndVignette />
    </AbsoluteFill>
  );
};
