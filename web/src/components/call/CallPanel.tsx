'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { readReceptionistSetup } from '@/lib/receptionist-onboarding';
import Link from 'next/link';
import { Room, RoomEvent, Track } from 'livekit-client';
import { MessageSquare, Mic, MicOff, Phone, PhoneOff, RotateCcw } from 'lucide-react';
import { useAudioBands, peakOf } from '@/lib/audio/useAudioBands';
import { Waveform } from '@/components/audio/Waveform';
import { buttonClass } from '@/components/ui/form';
import { Spinner } from '@/components/ui/SubmitButton';
import { abandonCallAttempt, disposeAudioElement } from '@/lib/livekit/attempt';

export type CallPanelStage =
  | 'idle'
  | 'requesting'
  | 'connecting'
  | 'waiting_for_agent'
  | 'live'
  | 'ended'
  | 'error';

const AGENT_TIMEOUT_MS = 30_000;

type CallPanelProps = {
  tenantSlug: string;
  contactName: string;
  simulator?: boolean;
  isDanish: boolean;
  startLabel?: string;
  retryLabel?: string;
  compactEnded?: boolean;
  onCallEnded?: () => void;
  onStageChange?: (stage: CallPanelStage) => void;
} & (
  | {
      prospectAnswers: string[];
      prospectMode?: 'quick_audio_check' | 'custom_setup';
      prospectToken?: string | null;
      tenantId?: never;
      contactId?: never;
      receptionistOnboarding?: never;
    }
  | {
      prospectAnswers?: never;
      prospectMode?: never;
      prospectToken?: never;
      tenantId: string;
      contactId: string;
      receptionistOnboarding?: boolean;
    }
);

/** Compact, real LiveKit call control. It never simulates a connected agent. */
export function CallPanel({
  receptionistOnboarding,
  prospectAnswers,
  prospectMode,
  prospectToken,
  startLabel,
  retryLabel,
  compactEnded = false,
  onCallEnded,
  onStageChange,
  tenantId,
  tenantSlug,
  contactId,
  contactName,
  isDanish,
  simulator = false,
}: CallPanelProps) {
  const [optIn, setOptIn] = useState(false);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [playback, setPlayback] = useState<'pending' | 'ready' | 'missing'>('pending');
  const [recordNotice, setRecordNotice] = useState('');
  const [showSetup, setShowSetup] = useState(false);
  const [stage, setStage] = useState<CallPanelStage>('idle');
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [agentSpeaking, setAgentSpeaking] = useState(false);
  const [agentStream, setAgentStream] = useState<MediaStream | null>(null);
  const roomRef = useRef<Room | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pendingCallRef = useRef<AbortController | null>(null);
  const attemptIdRef = useRef<string | null>(null);
  const reachedAgentRef = useRef(false);
  const bands = useAudioBands(agentStream, 24);
  const peak = peakOf(bands);
  const t = (da: string, en: string) => (isDanish ? da : en);

  useEffect(() => {
    onStageChange?.(stage);
  }, [stage, onStageChange]);

  useEffect(() => {
    if (stage !== 'ended' || !recordingId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let retries = 15;
    async function check() {
      try {
        const response = await fetch(`/api/recordings/${recordingId}`, {
          headers: { Range: 'bytes=0-0' }, signal: controller.signal, cache: 'no-store',
        });
        await response.body?.cancel();
        if (response.ok && !response.redirected && !controller.signal.aborted) {
          setPlayback('ready');
          return;
        }
      } catch { /* The worker may still be finalizing the audio. */ }
      if (controller.signal.aborted) return;
      if (retries-- > 0) timer = setTimeout(check, 2000);
      else setPlayback('missing');
    }
    void check();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [stage, recordingId]);

  async function sendChoice(room: Room, digit: '1' | '2' | '0') {
    const packet = new TextEncoder().encode(JSON.stringify({ type: 'dtmf', digit }));
    await room.localParticipant.publishData(packet, { reliable: true });
  }

  const cleanupCall = useCallback(() => {
    // Abandon a cancelled attempt that never reached the agent so its
    // call_logs row cannot stay 'ringing' forever.
    const attemptId = attemptIdRef.current;
    attemptIdRef.current = null;
    if (attemptId) abandonCallAttempt(attemptId, reachedAgentRef.current);
    reachedAgentRef.current = false;
    const pendingCall = pendingCallRef.current;
    pendingCallRef.current = null;
    pendingCall?.abort();
    const room = roomRef.current;
    roomRef.current = null;
    void room?.disconnect();
    if (audioRef.current) disposeAudioElement(audioRef.current);
    audioRef.current = null;
    setAgentStream(null);
    setAgentSpeaking(false);
    setMuted(false);
  }, []);

  useEffect(() => () => cleanupCall(), [cleanupCall]);
  useEffect(() => {
    if (stage !== 'live') return;
    const id = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(id);
  }, [stage]);

  const hangUp = useCallback(() => {
    cleanupCall();
    setStage('ended');
    onCallEnded?.();
  }, [cleanupCall, onCallEnded]);

  async function startCall() {
    if (pendingCallRef.current) return;
    const answers = receptionistOnboarding ? readReceptionistSetup(tenantSlug) : null;
    if (receptionistOnboarding && !answers) {
      setShowSetup(true);
      return;
    }
    setError(null);
    setRecordingId(null);
    setRecordNotice('');
    setPlayback('pending');
    setOptIn(false);
    setStage('requesting');
    setSeconds(0);
    const call = new AbortController();
    pendingCallRef.current = call;
    const isCurrent = () => pendingCallRef.current === call;
    attemptIdRef.current = null;
    reachedAgentRef.current = false;
    let agentAudioResolved = false;

    try {
      const url = prospectAnswers ? '/api/showcases/receptionist-test' : '/api/livekit/token';
      const payload = prospectAnswers
        ? { slug: tenantSlug, language: isDanish ? 'da' : 'en', mode: prospectMode ?? 'custom_setup', answers: prospectAnswers }
        : { tenantId, contactId, role: 'customer', simulator, ...(answers ? { receptionistSetup: answers } : {}) };
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (prospectAnswers && prospectToken) headers['x-prospect-token'] = prospectToken;
      const response = await fetch(url, {
        method: 'POST', headers, body: JSON.stringify(payload),
        signal: AbortSignal.any([call.signal, AbortSignal.timeout(AGENT_TIMEOUT_MS)]),
      });
      const data = await response.json().catch(() => ({}));
      if (!isCurrent()) return;
      if (!response.ok || !data.token || !data.serverUrl) {
        throw new Error(data.error ?? t('Kunne ikke starte opkaldet.', 'Could not start the call.'));
      }
      attemptIdRef.current = data.attemptId ?? null;
      setStage('connecting');
      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;
      let resolveAgentAudio: ((element: HTMLAudioElement | null) => void) | null = null;
      const agentAudio = new Promise<HTMLAudioElement | null>((resolve) => {
        resolveAgentAudio = resolve;
      });

      room.on(RoomEvent.TrackSubscribed, (track) => {
        if (!isCurrent() || track.kind !== Track.Kind.Audio) return;
        const element = track.attach();
        element.autoplay = true;
        element.style.display = 'none';
        document.body.appendChild(element);
        audioRef.current = element;
        const media = track.mediaStreamTrack;
        if (media) setAgentStream(new MediaStream([media]));
        agentAudioResolved = true;
        resolveAgentAudio?.(element);
      });
      room.on(RoomEvent.TrackUnsubscribed, (track) => {
        track.detach().forEach((element) => {
          if (element instanceof HTMLAudioElement) disposeAudioElement(element);
          else element.remove();
        });
        if (audioRef.current && !audioRef.current.isConnected) {
          audioRef.current = null;
          setAgentStream(null);
        }
      });
      room.on(RoomEvent.ActiveSpeakersChanged, (speakers) =>
        setAgentSpeaking(speakers.some((participant) => !participant.isLocal)),
      );
      room.on(RoomEvent.Disconnected, () => {
        if (!isCurrent()) return;
        cleanupCall();
        setStage('ended');
        onCallEnded?.();
      });

      await room.connect(data.serverUrl, data.token);
      if (!isCurrent()) return;
      await room.startAudio();
      if (!isCurrent()) return;
      await room.localParticipant.setMicrophoneEnabled(true, {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      });
      if (!isCurrent()) return;
      if (!agentAudioResolved) setStage('waiting_for_agent');

      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      const timeout = new Promise<null>((resolve) => {
        timeoutId = setTimeout(() => resolve(null), AGENT_TIMEOUT_MS);
      });
      const cancelAudioWait = () => resolveAgentAudio?.(null);
      call.signal.addEventListener('abort', cancelAudioWait, { once: true });
      const audioElement = await Promise.race([agentAudio, timeout]);
      call.signal.removeEventListener('abort', cancelAudioWait);
      if (timeoutId) clearTimeout(timeoutId);
      if (!isCurrent()) return;
      if (!audioElement) {
        throw new Error(
          t(
            'Receptionisten svarede ikke. Prøv igen eller fortsæt til assistenten.',
            'The receptionist did not answer. Try again or continue to the assistant.',
          ),
        );
      }
      await audioElement.play();
      if (isCurrent()) {
        reachedAgentRef.current = true;
        setStage('live');
        if (simulator && !prospectAnswers && optIn && data.attemptId) {
          try {
            await sendChoice(room, '2');
            await sendChoice(room, '1');
            if (isCurrent()) setRecordingId(data.attemptId);
          } catch {
            if (isCurrent()) setRecordNotice(t('Samtykke kunne ikke sendes.', 'Could not send recording consent.'));
          }
        }
      }
    } catch (reason) {
      if (!isCurrent()) return;
      // cleanupCall abandons the attempt because it never reached the agent.
      cleanupCall();
      setStage('error');
      setError(reason instanceof Error ? reason.message : t('Opkaldet fejlede.', 'The call failed.'));
    }
  }

  async function toggleMute() {
    const room = roomRef.current;
    if (!room) return;
    const next = !muted;
    try {
      await room.localParticipant.setMicrophoneEnabled(!next);
      if (roomRef.current === room) setMuted(next);
    } catch {
      if (roomRef.current === room) setError(t('Mikrofonen kunne ikke ændres.', 'The microphone could not be changed.'));
    }
  }

  const timer = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const isLive = stage === 'live';
  const isConnecting = stage === 'connecting' || stage === 'requesting' || stage === 'waiting_for_agent';
  const status = isLive
    ? t('Live opkald', 'Live call')
    : isConnecting
      ? stage === 'waiting_for_agent'
        ? t('Venter på receptionisten…', 'Waiting for the receptionist…')
        : t('Forbinder…', 'Connecting…')
      : stage === 'ended'
        ? t('Opkaldet er afsluttet', 'Call ended')
        : stage === 'error'
          ? t('Opkaldet kunne ikke gennemføres', 'Call could not connect')
          : t('Klar til prøveopkald', 'Ready to call');

  const dotClass = isLive
    ? 'dot-live'
    : isConnecting
      ? 'dot-thinking'
      : stage === 'error'
        ? 'dot-danger'
        : 'dot-idle';

  const idleButtonText = startLabel ?? t('Start opkald', 'Start call');
  const retryButtonText = retryLabel ?? t('Prøv igen', 'Try again');

  if (showSetup) {
    return (
      <div className="space-y-4 text-sm">
        <p className="text-[var(--text-secondary)]">
          {t(
            'Vi har startet med oplysninger fra din hjemmeside. Lad os tage en hurtig opsætning, før du prøver receptionisten. Du kan tale dansk med mikrofonen og altid rette svarene senere.',
            'We started with information from your website. Let’s do a quick setup before you try your receptionist. You can speak Danish using the microphone and correct your answers any time.',
          )}
        </p>
        <Link href="/portal/chat" className={`${buttonClass('primary')} !min-h-[44px]`}>
          {t('Start opsætning med AI-assistenten', 'Start setup with your AI Assistant')}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <p className="truncate text-[14px] font-medium text-[var(--text)]">{contactName}</p>
          <p className="flex items-center gap-2 text-[12px] text-[var(--muted)]" role="status" aria-live="polite">
            <span className={dotClass} aria-hidden />
            <span>{status}</span>
            {isLive ? <span className="font-mono tabular-nums text-[var(--text)]">· {timer}</span> : null}
          </p>
        </div>

        {isLive ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMute}
              aria-pressed={muted}
              aria-label={muted ? t('Slå mikrofon til', 'Unmute microphone') : t('Slå mikrofon fra', 'Mute microphone')}
              className={`${buttonClass(muted ? 'danger' : 'secondary', 'sm', 'icon-button')} !min-h-[44px] !min-w-[44px]`}
            >
              {muted ? <MicOff size={16} strokeWidth={1.5} /> : <Mic size={16} strokeWidth={1.5} />}
            </button>
            <button type="button" onClick={hangUp} className={`${buttonClass('danger')} !min-h-[44px]`}>
              <PhoneOff size={16} strokeWidth={1.5} aria-hidden />
              {t('Læg på', 'Hang up')}
            </button>
          </div>
        ) : isConnecting ? (
          <div className="flex items-center gap-2">
            <span className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] px-3 text-[13px] text-[var(--text-secondary)]">
              <Spinner className="h-3.5 w-3.5" />
              {stage === 'waiting_for_agent' ? t('Venter…', 'Waiting…') : t('Forbinder…', 'Connecting…')}
            </span>
            <button type="button" onClick={hangUp} className={`${buttonClass('ghost')} !min-h-[44px]`}>
              {t('Annuller', 'Cancel')}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={startCall}
            className={`${buttonClass(stage === 'idle' || !compactEnded ? 'primary' : 'secondary')} !min-h-[44px] w-full px-5 sm:w-auto`}
          >
            {stage === 'idle' ? <Phone size={16} strokeWidth={1.5} aria-hidden /> : <RotateCcw size={16} strokeWidth={1.5} aria-hidden />}
            {stage === 'idle' ? idleButtonText : retryButtonText}
          </button>
        )}
      </div>

      {simulator && !isConnecting && !isLive && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={optIn} onChange={e => setOptIn(e.target.checked)} />
          {t('Gem begge stemmer og en udskrift af testopkaldet til tilbud og intern fejlfinding efter AI-introen, hvis optagelse er aktiveret.',
             'Save both voices and a transcript of this test call for quoting and internal troubleshooting after the AI introduction, if recording is enabled.')}
        </label>
      )}
      {isLive && recordingId && (
        <button type="button" className="text-sm underline" onClick={async () => {
          const room = roomRef.current;
          if (!room) return;
          try {
            await sendChoice(room, '0');
            if (roomRef.current === room) {
              setRecordingId(null);
              setRecordNotice(t('Stopanmodning sendt.', 'Stop request sent.'));
            }
          } catch {
            if (roomRef.current === room) setRecordNotice(t('Kunne ikke stoppe. Afslut opkaldet.', 'Could not stop. End the call.'));
          }
        }}>{t('Træk samtykke tilbage og stop optagelsen', 'Withdraw consent and stop recording')}</button>
      )}
      {recordNotice && <p role="status">{recordNotice}</p>}
      {stage === 'ended' && recordingId && (playback === 'ready'
        ? <audio controls preload="metadata" className="w-full" aria-label={t('Testopkald', 'Test call')} src={`/api/recordings/${recordingId}`} />
        : <p role="status">{playback === 'pending' ? t('Søger efter optagelsen…', 'Checking for recording…')
          : t('Ingen optagelse tilgængelig. Tjek opkaldshistorikken senere.', 'Recording unavailable. Check call history later.')}</p>)}

      {isLive ? (
        <div className="studio-surface rounded-xl px-4 py-4">
          <Waveform active bars={40} className="h-8" levels={bands} tone={agentSpeaking ? 'accent' : 'muted'} />
          <p className="mt-2 text-center text-[12px] text-[var(--text-muted)]" role="status">
            {peak > 0.05 && agentSpeaking ? (
              <span className="text-[var(--text)]">{t('Receptionisten taler', 'Receptionist is speaking')}</span>
            ) : (
              t('Lytter efter dit svar…', 'Listening for your reply…')
            )}
          </p>
        </div>
      ) : null}

      {stage === 'ended' && !compactEnded ? (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4 text-[13px]">
          <p className="font-medium text-[var(--text)]">
            {t('Hvordan lød din AI-receptionist?', 'How did your AI sound?')}
          </p>
          <p className="mt-1 leading-relaxed text-[var(--text-secondary)]">
            {prospectAnswers
              ? t(
                  'Fortsæt i samtalen og fortæl, hvad den skal ramme bedre, før du vil bruge den med rigtige kunder.',
                  'Continue in the chat and tell the assistant what needs to be right before using it with real customers.',
                )
              : t(
                  'Hvis der er noget du vil ændre—priser, åbningstider eller måden den svarer på—så sig det bare til din AI-assistent.',
                  "If there's anything you didn't like—prices, opening hours, or how it answers—just tell your AI Assistant to change it.",
                )}
          </p>
          {!prospectAnswers ? (
            <Link href="/portal/chat" className={`${buttonClass('secondary', 'sm')} mt-3 !min-h-[44px]`}>
              <MessageSquare size={16} strokeWidth={1.5} aria-hidden />
              {t('Bed AI-assistenten ændre noget', 'Tell AI Assistant to adjust')}
            </Link>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div className="notice notice-danger" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
