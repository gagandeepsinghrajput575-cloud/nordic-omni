'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Headphones,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Radio,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { Room, RoomEvent, Track, type RemoteTrack } from 'livekit-client';
import { OrbVisualizer } from '@/components/audio/OrbVisualizer';
import { ThemeSwitcher } from '@/components/theme/ThemeSwitcher';
import { LocaleSwitcher } from '@/components/i18n/LocaleSwitcher';
import { useLocale } from '@/lib/i18n/LocaleContext';
import { BrandMark } from '@/components/ui/BrandMark';
import { Badge } from '@/components/ui/core';
import { buttonClass } from '@/components/ui/form';
import { Spinner } from '@/components/ui/SubmitButton';
import { abandonCallAttempt, combineAudioTracks, disposeAudioElement } from '@/lib/livekit/attempt';

interface CallClientViewProps {
  contact: {
    id: string;
    full_name: string | null;
    phone_number: string | null;
    preferred_language: string;
    shared_memory_summary?: string | null;
  };
  tenant: {
    id: string;
    name: string;
    slug: string;
    default_language: string;
    reception_mode?: string;
    flynumber_did?: string | null;
  };
  compact?: boolean;
}

type SinkableAudioElement = HTMLAudioElement & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

type CallStage = 'idle' | 'connecting' | 'waiting_for_agent' | 'active' | 'ended' | 'error';
const AGENT_TIMEOUT_MS = 30_000;
const STORAGE_MIC_KEY = 'nordic_omni_bridge_mic_id';
const STORAGE_SPK_KEY = 'nordic_omni_bridge_spk_id';
const VIRTUAL_AUDIO_PATTERN = /blackhole|loopback|vb-cable|cable output|cable input|soundflower|virtual/i;

function isVirtualDeviceLabel(label: string | undefined): boolean {
  return Boolean(label && VIRTUAL_AUDIO_PATTERN.test(label));
}

export function CallClientView({ contact, tenant, compact = false }: CallClientViewProps) {
  const [stage, setStage] = useState<CallStage>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [duration, setDuration] = useState(0);
  const [agentStream, setAgentStream] = useState<MediaStream | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [starting, setStarting] = useState(false);
  const [copiedMeetLink, setCopiedMeetLink] = useState(false);
  const [showAudioRouter, setShowAudioRouter] = useState(false);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [speakers, setSpeakers] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [selectedSpeakerId, setSelectedSpeakerId] = useState('');
  const [sinkSupported, setSinkSupported] = useState(true);
  const [cleanBridgeAudio, setCleanBridgeAudio] = useState(true);
  const [bridgeNotice, setBridgeNotice] = useState('');
  const [micLevel, setMicLevel] = useState(0);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const roomRef = useRef<Room | null>(null);
  const audioTracksRef = useRef(new Map<RemoteTrack, HTMLAudioElement>());
  const intentionalDisconnectRef = useRef(false);
  const attemptIdRef = useRef<string | null>(null);
  const startInFlightRef = useRef<number | null>(null);
  const reachedAgentRef = useRef(false);
  const disposedRef = useRef(false);
  const runRef = useRef(0);
  const agentTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelAgentWaitRef = useRef<(() => void) | null>(null);
  const muteInFlightRef = useRef(false);
  const selectedSpeakerRef = useRef('');
  const selectedMicRef = useRef('');
  const meterTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const meterContextRef = useRef<AudioContext | null>(null);

  const { locale } = useLocale();
  const isDanish = locale === 'da';
  const t = (da: string, en: string) => (isDanish ? da : en);

  const selectedMicLabel = useMemo(
    () => mics.find((d) => d.deviceId === selectedMicId)?.label ?? '',
    [mics, selectedMicId],
  );
  const selectedSpeakerLabel = useMemo(
    () => speakers.find((d) => d.deviceId === selectedSpeakerId)?.label ?? '',
    [speakers, selectedSpeakerId],
  );
  const usingVirtualMic = isVirtualDeviceLabel(selectedMicLabel);
  const hasFeedbackLoopRisk = useMemo(() => {
    if (!selectedMicLabel || !selectedSpeakerLabel) return false;
    const normMic = selectedMicLabel.toLowerCase().replace(/\s*\(virtual\)\s*/g, '').trim();
    const normSpk = selectedSpeakerLabel.toLowerCase().replace(/\s*\(virtual\)\s*/g, '').trim();
    return Boolean(normMic && normMic === normSpk && VIRTUAL_AUDIO_PATTERN.test(normMic));
  }, [selectedMicLabel, selectedSpeakerLabel]);
  const labelsUnlocked = useMemo(
    () => mics.some((d) => Boolean(d.label)) || speakers.some((d) => Boolean(d.label)),
    [mics, speakers],
  );

  useEffect(() => {
    selectedSpeakerRef.current = selectedSpeakerId;
    try {
      if (selectedSpeakerId) sessionStorage.setItem(STORAGE_SPK_KEY, selectedSpeakerId);
      else sessionStorage.removeItem(STORAGE_SPK_KEY);
    } catch {
      // Storage unavailable.
    }
  }, [selectedSpeakerId]);

  useEffect(() => {
    selectedMicRef.current = selectedMicId;
    try {
      if (selectedMicId) sessionStorage.setItem(STORAGE_MIC_KEY, selectedMicId);
      else sessionStorage.removeItem(STORAGE_MIC_KEY);
    } catch {
      // Storage unavailable.
    }
  }, [selectedMicId]);

  const stopMicMeter = useCallback(() => {
    if (meterTimerRef.current) clearInterval(meterTimerRef.current);
    meterTimerRef.current = null;
    const ctx = meterContextRef.current;
    meterContextRef.current = null;
    if (ctx) void ctx.close().catch(() => undefined);
    setMicLevel(0);
  }, []);

  const startMicMeter = useCallback(
    (track: MediaStreamTrack | undefined) => {
      stopMicMeter();
      if (!track || typeof window === 'undefined') return;
      const AudioCtx = window.AudioContext;
      if (!AudioCtx) return;
      try {
        const ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(new MediaStream([track]));
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        meterContextRef.current = ctx;
        meterTimerRef.current = setInterval(() => {
          analyser.getByteTimeDomainData(data);
          let peak = 0;
          for (let i = 0; i < data.length; i += 1) {
            const delta = Math.abs(data[i] - 128) / 128;
            if (delta > peak) peak = delta;
          }
          setMicLevel(Math.min(100, Math.round(peak * 220)));
        }, 120);
      } catch {
        // Ignore meter initialization failures on restricted browsers.
      }
    },
    [stopMicMeter],
  );

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const inputDevices = list.filter((d) => d.kind === 'audioinput');
      const outputDevices = list.filter((d) => d.kind === 'audiooutput');
      setMics(inputDevices);
      setSpeakers(outputDevices);
      const probe = document.createElement('audio') as SinkableAudioElement;
      setSinkSupported(typeof probe.setSinkId === 'function');

      try {
        const savedMic = sessionStorage.getItem(STORAGE_MIC_KEY);
        const savedSpk = sessionStorage.getItem(STORAGE_SPK_KEY);
        if (savedMic && !selectedMicRef.current && inputDevices.some((d) => d.deviceId === savedMic)) {
          setSelectedMicId(savedMic);
        }
        if (savedSpk && !selectedSpeakerRef.current && outputDevices.some((d) => d.deviceId === savedSpk)) {
          setSelectedSpeakerId(savedSpk);
        }
      } catch {
        // Storage unavailable.
      }
    } catch {
      // Device enumeration unavailable before mic permission.
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) return;
    const onDeviceChange = () => {
      void refreshDevices();
    };
    navigator.mediaDevices.addEventListener('devicechange', onDeviceChange);
    return () => navigator.mediaDevices.removeEventListener('devicechange', onDeviceChange);
  }, [refreshDevices]);

  const applySinkToElement = useCallback(async (el: HTMLAudioElement, sinkId: string) => {
    if (!sinkId) return;
    const sinkable = el as SinkableAudioElement;
    if (typeof sinkable.setSinkId !== 'function') return;
    try {
      await sinkable.setSinkId(sinkId);
    } catch {
      // Ignore unsupported or disconnected sink errors.
    }
  }, []);

  const unlockDeviceLabels = async () => {
    if (typeof navigator === 'undefined') return;
    setBridgeNotice('');
    try {
      const { createLocalAudioTrack } = await import('livekit-client');
      const track = await createLocalAudioTrack();
      track.stop();
      await refreshDevices();
    } catch {
      setBridgeNotice(
        t(
          'Giv browseren adgang til mikrofonen for at se BlackHole-enheder.',
          'Allow microphone access in your browser to reveal BlackHole devices.',
        ),
      );
    }
  };

  const handleMicChange = async (deviceId: string) => {
    setSelectedMicId(deviceId);
    selectedMicRef.current = deviceId;
    const room = roomRef.current;
    if (room && deviceId) {
      try {
        await room.switchActiveDevice('audioinput', deviceId);
        const pub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
        startMicMeter(pub?.track?.mediaStreamTrack);
      } catch {
        // Fallback to applying on next call start.
      }
    }
  };

  const handleSpeakerChange = async (deviceId: string) => {
    setSelectedSpeakerId(deviceId);
    selectedSpeakerRef.current = deviceId;
    const elements = Array.from(audioTracksRef.current.values());
    await Promise.all(elements.map((el) => applySinkToElement(el, deviceId)));
  };

  const autoMapBlackHole = async () => {
    setBridgeNotice('');
    if (!labelsUnlocked) {
      await unlockDeviceLabels();
    }
    const list = await navigator.mediaDevices?.enumerateDevices().catch(() => []);
    const inputList = list.filter((d) => d.kind === 'audioinput');
    const outputList = list.filter((d) => d.kind === 'audiooutput');
    setMics(inputList);
    setSpeakers(outputList);

    const bh2In = inputList.find((d) => /blackhole\s*2ch/i.test(d.label));
    const bh16Out = outputList.find((d) => /blackhole\s*16ch/i.test(d.label));
    const anyBhIn = bh2In ?? inputList.find((d) => /blackhole/i.test(d.label));
    const anyBhOut =
      bh16Out ??
      outputList.find((d) => /blackhole/i.test(d.label) && d.label !== anyBhIn?.label);

    if (!anyBhIn) {
      setBridgeNotice(
        t(
          'Ingen BlackHole-enhed fundet. Installér BlackHole 2ch + 16ch og klik Opdater.',
          'No BlackHole device detected. Install BlackHole 2ch + 16ch and click Refresh.',
        ),
      );
      return;
    }

    await handleMicChange(anyBhIn.deviceId);
    if (anyBhOut && sinkSupported) {
      await handleSpeakerChange(anyBhOut.deviceId);
      setBridgeNotice(
        t(
          `Klar til Google Meet: Ind=${anyBhIn.label}, Ud=${anyBhOut.label}.`,
          `Ready for Google Meet: In=${anyBhIn.label}, Out=${anyBhOut.label}.`,
        ),
      );
    } else {
      setBridgeNotice(
        t(
          `Fandt kun ${anyBhIn.label}. Installér BlackHole 16ch til udgående lyd for at undgå ekko.`,
          `Only ${anyBhIn.label} found. Install BlackHole 16ch for speaker output to prevent an echo loop.`,
        ),
      );
    }
  };

  const copyMeetLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedMeetLink(true);
      setTimeout(() => setCopiedMeetLink(false), 2000);
    } catch {
      // Clipboard unavailable.
    }
  };

  useEffect(() => {
    if (stage === 'active') timerRef.current = setInterval(() => setDuration((value) => value + 1), 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = null;
    };
  }, [stage]);

  const cleanupCall = useCallback(() => {
    runRef.current += 1;
    intentionalDisconnectRef.current = true;
    // A cancelled attempt that never reached the agent must be abandoned, or its
    // call_logs row stays 'ringing' forever. Reaching the agent makes it real.
    const attemptId = attemptIdRef.current;
    const reachedAgent = reachedAgentRef.current;
    attemptIdRef.current = null;
    reachedAgentRef.current = false;
    if (attemptId && !reachedAgent) abandonCallAttempt(attemptId);
    cancelAgentWaitRef.current?.();
    cancelAgentWaitRef.current = null;
    if (agentTimeoutRef.current) clearTimeout(agentTimeoutRef.current);
    agentTimeoutRef.current = null;
    stopMicMeter();

    const room = roomRef.current;
    roomRef.current = null;
    if (room) {
      room.removeAllListeners();
      void room.disconnect().catch(() => undefined);
    }
    audioTracksRef.current.forEach(disposeAudioElement);
    audioTracksRef.current.clear();
    setAgentStream(null);
    setIsMuted(false);
  }, [stopMicMeter]);

  const recoverCurrentAttempt = useCallback(() => {
    const attemptId = attemptIdRef.current;
    attemptIdRef.current = null;
    // Release unreached attempts via /api/livekit/abandon
    abandonCallAttempt(attemptId, reachedAgentRef.current);
  }, []);

  useEffect(() => {
    disposedRef.current = false;
    const onPageHide = () => {
      disposedRef.current = true;
      recoverCurrentAttempt();
      cleanupCall();
    };
    const onPageShow = () => {
      disposedRef.current = false;
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      onPageHide();
    };
  }, [cleanupCall, recoverCurrentAttempt]);

  const handleStartCall = async () => {
    if (
      startInFlightRef.current !== null ||
      starting ||
      stage === 'connecting' ||
      stage === 'waiting_for_agent'
    ) return;

    const runId = ++runRef.current;
    startInFlightRef.current = runId;
    setStarting(true);
    setErrorMessage('');
    setDuration(0);
    intentionalDisconnectRef.current = false;
    reachedAgentRef.current = false;
    attemptIdRef.current = null;
    const isCurrent = () => !disposedRef.current && runRef.current === runId;

    try {
      setStage('connecting');
      const tokenRes = await fetch('/api/livekit/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: tenant.id,
          contactId: contact.id,
          role: 'customer',
        }),
      });
      const tokenData = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok || !tokenData.token || !tokenData.serverUrl) {
        throw new Error(
          tokenData.error ?? t('Kunne ikke starte opkaldet.', 'Could not start the call.'),
        );
      }

      attemptIdRef.current = tokenData.attemptId ?? null;
      if (!isCurrent()) {
        recoverCurrentAttempt();
        return;
      }

      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;
      let signalAgentAudio: () => void = () => undefined;
      const agentAudio = new Promise<void>((resolve) => {
        signalAgentAudio = resolve;
      });
      const cancelled = new Promise<null>((resolve) => {
        cancelAgentWaitRef.current = () => resolve(null);
      });

      const updateAgentStream = () => {
        if (!isCurrent()) return;
        const mediaTracks: MediaStreamTrack[] = [];
        audioTracksRef.current.forEach((_element, track) => {
          if (track.mediaStreamTrack) mediaTracks.push(track.mediaStreamTrack);
        });
        setAgentStream(combineAudioTracks(mediaTracks));
      };

      room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
        if (track.kind !== Track.Kind.Audio) return;
        if (!isCurrent()) {
          track.detach().forEach(disposeAudioElement);
          return;
        }
        const previous = audioTracksRef.current.get(track);
        if (previous) disposeAudioElement(previous);
        const audioElement = track.attach();
        audioElement.autoplay = true;
        audioElement.style.display = 'none';
        document.body.appendChild(audioElement);
        if (selectedSpeakerRef.current) {
          void applySinkToElement(audioElement, selectedSpeakerRef.current);
        }
        audioTracksRef.current.set(track, audioElement);
        updateAgentStream();
        signalAgentAudio();
      });

      room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        track.detach().forEach(disposeAudioElement);
        if (!isCurrent()) return;
        const attached = audioTracksRef.current.get(track);
        if (attached) disposeAudioElement(attached);
        audioTracksRef.current.delete(track);
        updateAgentStream();
      });

      room.on(RoomEvent.Disconnected, () => {
        if (!isCurrent() || intentionalDisconnectRef.current) return;
        recoverCurrentAttempt();
        cleanupCall();
        setStage('ended');
      });

      await room.connect(tokenData.serverUrl, tokenData.token);
      if (!isCurrent()) throw new Error('Call attempt superseded');
      await room.startAudio();
      if (!isCurrent()) throw new Error('Call attempt superseded');

      const bypassBrowserDsp = usingVirtualMic && cleanBridgeAudio;
      const micDeviceId = selectedMicRef.current;
      await room.localParticipant.setMicrophoneEnabled(true, {
        ...(micDeviceId ? { deviceId: { exact: micDeviceId } } : {}),
        echoCancellation: !bypassBrowserDsp,
        noiseSuppression: !bypassBrowserDsp,
        autoGainControl: !bypassBrowserDsp,
      });
      const micPub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
      startMicMeter(micPub?.track?.mediaStreamTrack);
      void refreshDevices();
      if (!isCurrent()) throw new Error('Call attempt superseded');

      setStage('waiting_for_agent');
      const timeout = new Promise<null>((resolve) => {
        agentTimeoutRef.current = setTimeout(() => resolve(null), AGENT_TIMEOUT_MS);
      });
      const ready = await Promise.race([
        agentAudio.then(() => true),
        timeout,
        cancelled,
      ]);
      if (agentTimeoutRef.current) clearTimeout(agentTimeoutRef.current);
      agentTimeoutRef.current = null;
      cancelAgentWaitRef.current = null;
      if (!isCurrent()) throw new Error('Call attempt superseded');
      if (!ready) {
        throw new Error(
          t(
            'Receptionisten svarede ikke. Prøv igen om et øjeblik.',
            'The receptionist did not answer. Please try again shortly.',
          ),
        );
      }

      const audioElements = Array.from(audioTracksRef.current.values());
      if (audioElements.length === 0) throw new Error('Agent audio is no longer available');
      await Promise.all(
        audioElements.map(async (audioElement) => {
          try {
            if (selectedSpeakerRef.current) {
              await applySinkToElement(audioElement, selectedSpeakerRef.current);
            }
            await audioElement.play();
          } catch (error) {
            if (Array.from(audioTracksRef.current.values()).includes(audioElement)) {
              throw error;
            }
          }
        }),
      );
      if (!isCurrent()) throw new Error('Call attempt superseded');
      if (audioTracksRef.current.size === 0) throw new Error('Agent audio is no longer available');
      reachedAgentRef.current = true;
      setStage('active');
    } catch (error) {
      if (!isCurrent()) return;
      recoverCurrentAttempt();
      cleanupCall();
      setErrorMessage(
        error instanceof Error
          ? error.message
          : t('Opkaldet kunne ikke oprettes.', 'The call could not be established.'),
      );
      setStage('error');
    } finally {
      if (startInFlightRef.current === runId) {
        startInFlightRef.current = null;
        setStarting(false);
      }
    }
  };

  const handleEndCall = () => {
    cleanupCall();
    setStage('ended');
  };

  const toggleMute = async () => {
    const room = roomRef.current;
    if (!room || muteInFlightRef.current) return;
    muteInFlightRef.current = true;
    const participant = room.localParticipant;
    try {
      const micPub = participant.getTrackPublication(Track.Source.Microphone);
      if (micPub?.track) {
        // Mute/unmute the existing track directly so BlackHole device binding never resets.
        if (micPub.isMuted) {
          await micPub.unmute();
        } else {
          await micPub.mute();
        }
      } else {
        const bypassBrowserDsp = usingVirtualMic && cleanBridgeAudio;
        const micDeviceId = selectedMicRef.current;
        await participant.setMicrophoneEnabled(!participant.isMicrophoneEnabled, {
          ...(micDeviceId ? { deviceId: { exact: micDeviceId } } : {}),
          echoCancellation: !bypassBrowserDsp,
          noiseSuppression: !bypassBrowserDsp,
          autoGainControl: !bypassBrowserDsp,
        });
      }
    } catch {
      if (roomRef.current === room) {
        setErrorMessage(
          t(
            'Mikrofonen kunne ikke ændres. Kontrollér browserens adgang.',
            'The microphone could not be changed. Check browser permission.',
          ),
        );
      }
    } finally {
      if (roomRef.current === room) {
        setIsMuted(!participant.isMicrophoneEnabled);
      }
      muteInFlightRef.current = false;
    }
  };

  const formatTimer = (seconds: number) =>
    `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const stageLabel = {
    idle: t('Klar', 'Ready'),
    connecting: t('Forbinder', 'Connecting'),
    waiting_for_agent: t('Venter på receptionisten', 'Waiting for the receptionist'),
    active: t('Forbundet', 'Connected'),
    ended: t('Afsluttet', 'Ended'),
    error: t('Fejl', 'Error'),
  }[stage];
  const stageTone =
    stage === 'active'
      ? 'success'
      : stage === 'error'
      ? 'danger'
      : stage === 'connecting' || stage === 'waiting_for_agent'
      ? 'warning'
      : 'neutral';

  const callCard = (
    <section className="glass enter flex flex-col overflow-hidden" aria-label={t('Browseropkald', 'Browser call')}>
      <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-5 py-4">
        <Badge tone={stageTone} dot>{stageLabel}</Badge>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowAudioRouter((v) => !v);
              void refreshDevices();
            }}
            aria-expanded={showAudioRouter}
            title={t('Lydbro til Google Meet / BlackHole', 'Audio bridge for Google Meet / BlackHole')}
            className={buttonClass('ghost', 'sm')}
          >
            <SlidersHorizontal size={13} aria-hidden />
            <span>{t('Lydbro', 'Audio bridge')}</span>
          </button>
          <span className="text-[13px] tabular-nums text-[var(--muted)]">{stage === 'active' ? formatTimer(duration) : '00:00'}</span>
        </div>
      </div>

      {showAudioRouter ? (
        <div className="space-y-3 border-b border-[var(--line)] bg-[var(--surface-raised)] px-5 py-3.5 text-[12px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text)]">
              <Headphones size={13} aria-hidden />
              {t('Google Meet / BlackHole lydrouting', 'Google Meet / BlackHole audio routing')}
            </span>
            <div className="flex items-center gap-2">
              {!labelsUnlocked ? (
                <button type="button" onClick={() => void unlockDeviceLabels()} className="text-[11px] font-medium text-[var(--text)] underline">
                  {t('Lås enheder op', 'Unlock devices')}
                </button>
              ) : null}
              <button type="button" onClick={() => void autoMapBlackHole()} className="text-[11px] font-medium text-[var(--text)] underline">
                {t('Auto-tilslut BlackHole', 'Auto-map BlackHole')}
              </button>
              <button type="button" onClick={() => void refreshDevices()} className="text-[11px] text-[var(--muted)] underline">
                {t('Opdater', 'Refresh')}
              </button>
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--muted)]">{t('Mikrofon-input (f.eks. BlackHole 2ch)', 'Mic input (e.g. BlackHole 2ch)')}</span>
            <select
              className="input min-h-9 py-1.5 text-[12px]"
              value={selectedMicId}
              onChange={(e) => void handleMicChange(e.target.value)}
            >
              <option value="">{t('Standard mikrofon', 'System default microphone')}</option>
              {mics.map((device, index) => (
                <option key={device.deviceId || `mic-${index}`} value={device.deviceId}>
                  {device.label || `Microphone ${index + 1}`}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--muted)]">{t('Højttaler-output (f.eks. BlackHole 16ch)', 'Speaker output (e.g. BlackHole 16ch)')}</span>
            <select
              className="input min-h-9 py-1.5 text-[12px]"
              value={selectedSpeakerId}
              disabled={!sinkSupported}
              onChange={(e) => void handleSpeakerChange(e.target.value)}
            >
              <option value="">{t('Standard højttaler', 'System default speaker')}</option>
              {speakers.map((device, index) => (
                <option key={device.deviceId || `spk-${index}`} value={device.deviceId}>
                  {device.label || `Speaker ${index + 1}`}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={cleanBridgeAudio}
              onChange={(e) => setCleanBridgeAudio(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--text)]"
            />
            <span>
              {t(
                'Ren bro-lyd (slå browser støjfilter fra for BlackHole)',
                'Clean bridge mode (bypass browser AEC/NS on BlackHole)',
              )}
            </span>
          </label>

          {stage === 'active' ? (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <Radio size={11} aria-hidden />
                  {t('Indgående signal til AI', 'Inbound signal to AI')}
                </span>
                <span className="tabular-nums">{isMuted ? t('Slået fra', 'Muted') : `${micLevel}%`}</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--line)]">
                <div
                  className="h-full bg-[var(--text)]"
                  style={{ width: `${isMuted ? 0 : micLevel}%` }}
                />
              </div>
            </div>
          ) : null}

          {hasFeedbackLoopRisk ? (
            <p className="rounded-lg border border-[var(--danger-line)] bg-[var(--danger-soft)] px-2.5 py-2 text-[11px] text-[var(--danger)]" role="alert">
              {t(
                'Advarsel: Samme virtuelle kabel er valgt til både ind og ud. Brug BlackHole 2ch ind og BlackHole 16ch ud for at undgå ekko.',
                'Warning: Same virtual cable selected for both mic and speaker. Use BlackHole 2ch in and BlackHole 16ch out to prevent an echo loop.',
              )}
            </p>
          ) : null}

          {bridgeNotice ? (
            <p className="text-[11px] text-[var(--text-secondary)]">{bridgeNotice}</p>
          ) : null}

          {!sinkSupported ? (
            <p className="text-[11px] text-[var(--muted)]">
              {t('Brug Chrome på Mac for at vælge virtuel højttaler (setSinkId).', 'Use Chrome on Mac to route speaker output to BlackHole (setSinkId).')}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="call-stage flex-1 px-6 py-8">
        {stage === 'idle' ? (
          <>
            <span className="call-btn mb-5" aria-hidden><Phone size={24} /></span>
            <h2 className="text-[19px] font-semibold tracking-[-0.03em]">{t('Klar til at tale sammen', 'Ready to talk')}</h2>
            <p className="mt-2 max-w-[290px] text-[13px] leading-6 text-[var(--muted)]">
              {t('Tryk start, giv mikrofonadgang, og vent på hilsenen.', 'Press start, allow the microphone and wait for the greeting.')}
            </p>
          </>
        ) : null}
        {stage === 'connecting' || stage === 'waiting_for_agent' ? (
          <>
            <OrbVisualizer isActive state="listening" size={132} />
            <p className="mt-4 flex items-center gap-2 text-[13px] font-medium text-[var(--text-secondary)]" role="status">
              <Spinner />
              {stage === 'waiting_for_agent'
                ? t('Forbundet. Venter på receptionisten…', 'Connected. Waiting for the receptionist…')
                : t('Forbinder sikkert…', 'Connecting securely…')}
            </p>
          </>
        ) : null}
        {stage === 'active' ? (
          <>
            <OrbVisualizer isActive state={isMuted ? 'idle' : 'speaking'} audioStream={agentStream} size={150} />
            <p className="mt-3 text-[30px] font-medium tabular-nums tracking-[-0.04em]">{formatTimer(duration)}</p>
            <Badge tone={isMuted ? 'warning' : 'success'} dot>
              {isMuted
                ? t('AI på pause (mikrofon slået fra)', 'AI paused (mic muted)')
                : t('Forbundet med receptionisten', 'Connected to the receptionist')}
            </Badge>
          </>
        ) : null}
        {stage === 'error' ? (
          <>
            <span className="mb-5 flex h-20 w-20 items-center justify-center rounded-full border border-[var(--danger-line)] bg-[var(--danger-soft)] text-[var(--danger)]">
              <AlertTriangle size={28} strokeWidth={1.7} />
            </span>
            <h2 className="text-[19px] font-semibold tracking-[-0.03em]">{t('Opkaldet blev ikke oprettet', 'Call not established')}</h2>
            <p className="mt-2 max-w-[300px] text-[13px] leading-6 text-[var(--muted)]" role="alert">{errorMessage}</p>
          </>
        ) : null}
        {stage === 'ended' ? (
          <>
            <span className="mb-5 flex h-20 w-20 items-center justify-center rounded-full border border-[var(--success-line)] bg-[var(--success-soft)] text-[var(--success)]">
              <CheckCircle2 size={28} strokeWidth={1.7} />
            </span>
            <h2 className="text-[19px] font-semibold tracking-[-0.03em]">{t('Opkaldet er afsluttet', 'Call ended')}</h2>
            <p className="mt-2 max-w-[290px] text-[13px] leading-6 text-[var(--muted)]">
              {t('Tak for samtalen. Din henvendelse er gemt til opfølgning.', 'Thank you for calling. Your request has been recorded for follow-up.')}
            </p>
          </>
        ) : null}
      </div>
      <div className="border-t border-[var(--line)] p-4">
        {tenant.reception_mode === 'human_forward' ? (
          <div className="notice notice-info flex-col">
            <p className="text-[13px]">
              {t('Dette kontor viderestiller opkald til en medarbejder. Ring til hovednummeret.', 'This office forwards calls to a team member. Please call the main number.')}
            </p>
            {tenant.flynumber_did ? (
              <a href={`tel:${tenant.flynumber_did}`} className={buttonClass('primary', 'md', 'min-h-12 w-full')}>
                <Phone size={16} />{tenant.flynumber_did}
              </a>
            ) : (
              <p className="text-[12px]">{t('Telefonnummeret er ikke offentliggjort endnu.', 'The phone number is not published yet.')}</p>
            )}
          </div>
        ) : stage === 'idle' || stage === 'error' ? (
          <button type="button" onClick={handleStartCall} className={buttonClass('primary', 'md', 'min-h-12 w-full')}>
            <Phone size={16} />{stage === 'error' ? t('Prøv igen', 'Try again') : t('Start opkald', 'Start call')}
          </button>
        ) : null}
        {stage === 'active' ? (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleMute}
              aria-pressed={isMuted}
              aria-label={isMuted ? t('Slå mikrofon til', 'Unmute microphone') : t('Slå mikrofon fra', 'Mute microphone')}
              className={buttonClass(isMuted ? 'danger' : 'secondary', 'md', 'icon-button h-12 w-12')}
            >
              {isMuted ? <MicOff size={18} /> : <Mic size={18} />}
            </button>
            <button type="button" onClick={handleEndCall} className={buttonClass('danger', 'md', 'min-h-12 flex-1')}>
              <PhoneOff size={16} />{t('Afslut opkald', 'End call')}
            </button>
          </div>
        ) : null}
        {stage === 'ended' ? (
          <button
            type="button"
            onClick={() => {
              setStage('idle');
              setDuration(0);
              setErrorMessage('');
            }}
            className={buttonClass('secondary', 'md', 'min-h-12 w-full')}
          >
            {t('Ring igen', 'Call again')}
          </button>
        ) : null}
        {stage === 'connecting' || stage === 'waiting_for_agent' ? (
          <button type="button" onClick={handleEndCall} className={buttonClass('ghost', 'md', 'min-h-12 w-full')}>
            {t('Annuller', 'Cancel')}
          </button>
        ) : null}
      </div>
    </section>
  );

  if (compact) {
    return (
      <div className="mx-auto w-full max-w-[420px] space-y-4">
        <div className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2 text-[13px] font-semibold">
            <BrandMark size={20} />
            <span className="truncate">{tenant.name}</span>
          </span>
          <ThemeSwitcher />
        </div>
        {callCard}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1120px]">
      <header className="public-header enter">
        <Link href={`/chat/${contact.id}`} className="flex min-w-0 items-center gap-2.5 text-[var(--text)]">
          <BrandMark size={28} />
          <span className="truncate text-[14px] font-semibold tracking-[-0.02em]">{tenant.name}</span>
        </Link>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void copyMeetLink()} className={buttonClass('secondary', 'sm')}>
            {copiedMeetLink ? <Check size={13} /> : <Copy size={13} />}
            <span className="hidden sm:inline">{copiedMeetLink ? t('Link kopieret', 'Link copied') : t('Del i Google Meet', 'Share in Google Meet')}</span>
          </button>
          <Link href={`/chat/${contact.id}`} className={buttonClass('ghost', 'sm')} aria-label={t('Chat i stedet', 'Chat instead')}>
            <MessageSquare size={14} />
            <span className="hidden sm:inline">{t('Chat i stedet', 'Chat instead')}</span>
          </Link>
          <LocaleSwitcher />
          <ThemeSwitcher />
        </div>
      </header>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(360px,420px)] lg:gap-12">
        <section className="enter enter-delay order-last py-4 lg:order-first lg:py-10">
          <Badge tone="accent">{t('AI-reception', 'AI reception')}</Badge>
          <h1 className="mt-5 text-[clamp(32px,5vw,52px)] font-semibold leading-[1.06] tracking-[-0.05em]">
            {t('Tal med', 'Talk to')} <span className="text-[var(--accent-primary)]">{tenant.name}.</span>
          </h1>
          <p className="mt-5 max-w-[520px] text-[16px] leading-7 text-[var(--text-secondary)]">
            {t(
              'Ring direkte i browseren. Receptionisten kan svare på spørgsmål, tage en besked og hjælpe med det næste skridt.',
              'Call directly in your browser. The receptionist can answer questions, take a message and help with the next step.',
            )}
          </p>
          <dl className="mt-9 grid gap-6 sm:grid-cols-3">
            {[
              [t('Fortæl os behovet', 'Tell us what you need'), t('Beskriv kort, hvad du søger hjælp til.', 'Briefly describe what you need help with.')],
              [t('Få et klart svar', 'Get a clear answer'), t('Receptionisten bruger virksomhedens godkendte oplysninger.', 'The receptionist uses the business’s approved details.')],
              [t('Vi følger op', 'We follow up'), t('En person tager over, når sagen kræver det.', 'A person takes over when the case needs it.')],
            ].map(([title, body]) => (
              <div key={title}>
                <dt className="text-[13px] font-semibold">{title}</dt>
                <dd className="mt-1.5 text-[13px] leading-6 text-[var(--muted)]">{body}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-9 flex max-w-[520px] items-start gap-2 text-[12px] leading-6 text-[var(--muted)]">
            <ShieldCheck size={14} className="mt-1 shrink-0" aria-hidden />
            {t('Opkaldet kan blive optaget, så virksomheden kan følge op på din henvendelse.', 'The call may be recorded so the business can follow up on your request.')}
          </p>
        </section>
        <div className="enter enter-delay-2 order-first lg:order-last">{callCard}</div>
      </div>
    </div>
  );
}
