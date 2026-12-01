import Link from 'next/link';
import { ArrowLeft, Router } from 'lucide-react';
import { requireAgency } from '@/lib/auth/guard';
import { SoundTuner } from '@/components/agency/SoundTuner';
import { getPortalWorkspace } from '@/lib/data';
import { DEFAULT_SOUND_PROFILE, getTenantSoundProfileDb } from '@/lib/db/telephony';
import type { PersonaVoiceModel } from '@/lib/types';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Persona sound tuner',
};

const VOICE_MODELS: { key: PersonaVoiceModel; label: string; model: string; engine: string; latencyMs: number }[] = [
  { key: 'google-leda', label: 'Google Leda (Chirp 3 HD · DA)', model: 'da-DK-Chirp3-HD-Leda', engine: 'Google Cloud TTS', latencyMs: 148 },
  { key: 'google-orus', label: 'Google Orus (Chirp 3 HD · DA)', model: 'da-DK-Chirp3-HD-Orus', engine: 'Google Cloud TTS', latencyMs: 152 },
  { key: 'google-aoede', label: 'Google Aoede (Chirp 3 HD · EN)', model: 'en-US-Chirp3-HD-Aoede', engine: 'Google Cloud TTS', latencyMs: 145 },
  { key: 'azure-christel', label: 'Azure Christel (Legacy)', model: 'da-DK-ChristelNeural', engine: 'Azure Neural', latencyMs: 168 },
  { key: 'azure-jeppe', label: 'Azure Jeppe (Legacy)', model: 'da-DK-JeppeNeural', engine: 'Azure Neural', latencyMs: 172 },
  { key: 'elevenlabs-turbo-da', label: 'ElevenLabs Turbo v2.5 DA', model: 'eleven_turbo_v2_5', engine: 'ElevenLabs', latencyMs: 214 },
  { key: 'azure-sofie', label: 'Azure Sofie (Legacy)', model: 'da-DK-SofieNeural', engine: 'Azure Neural', latencyMs: 165 },
];

const EQ_PROFILES = [
  { key: 'warm-mid', lowShelf: '+2.5dB @ 120Hz', mid: '+1.2dB @ 1.2kHz', highShelf: '-4.5dB above 6kHz', notes: 'Warm Danish mid-range — tames tinny mobile speakers on iPhone and Android.' },
  { key: 'flat', lowShelf: '0dB', mid: '0dB', highShelf: '0dB', notes: 'Neutral reference profile for wired desk phones and SIP conference hardware.' },
  { key: 'presence', lowShelf: '-1.0dB @ 120Hz', mid: '+2.4dB @ 2.4kHz', highShelf: '0dB above 6kHz', notes: 'Adds intelligibility for callers on car Bluetooth or windy streets.' },
];

export default async function SoundTunerPage() {
  const session = await requireAgency();
  const workspace = await getPortalWorkspace();
  const profile = await getTenantSoundProfileDb(session.userId, workspace.id).catch(
    () => DEFAULT_SOUND_PROFILE,
  );

  return (
    <div className="space-y-4">
      <Link href="/agency/telephony" className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.1em] text-[var(--text-muted)] hover:text-[var(--text-primary)]">
        <ArrowLeft className="h-3 w-3" /> Telephony hub
      </Link>
      <SoundTuner
        workspaceSlug={workspace.slug}
        workspaceName={workspace.name}
        agentName={workspace.agentName}
        greetingDa={workspace.greetingDa}
        greetingEn={workspace.greetingEn}
        initialProfile={profile}
        voiceModels={VOICE_MODELS}
        eqProfiles={EQ_PROFILES}
      />
      <div className="glass flex flex-wrap items-center justify-between gap-2 p-3">
        <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
          Profile changes are persisted to PostgreSQL (`tenant_agent_config.sound_profile` &amp; `voice_id`) and picked up on the next call attempt.
        </p>
        <Link href="/agency/telephony" className="btn btn-ghost btn-sm">
          <Router className="h-3.5 w-3.5" /> DID routing
        </Link>
      </div>
    </div>
  );
}
