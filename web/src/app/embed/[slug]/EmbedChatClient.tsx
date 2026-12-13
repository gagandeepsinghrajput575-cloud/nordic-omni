'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, MessageSquare, Phone, Send, ShieldCheck, Upload } from 'lucide-react';
import { Spinner } from '@/components/ui/SubmitButton';

interface MaterialOption {
  tier: 'budget' | 'standard' | 'premium';
  tierLabelDa: string;
  tierLabelEn: string;
  recommended?: boolean;
  brandsAndSpecsDa: string;
  brandsAndSpecsEn: string;
  relativePriceNoteDa: string;
  relativePriceNoteEn: string;
}

interface EstimateView {
  minimum: number;
  maximum: number;
  service: string;
  disclaimer: string;
  materialRecommendations?: MaterialOption[];
}

interface WidgetMessage {
  id: string;
  role: 'customer' | 'ai';
  content: string;
  notice?: boolean;
  estimate?: EstimateView;
}

function getOrCreateVisitorId(slug: string): string {
  const storageKey = `omni_widget_visitor_${slug}`;
  try {
    const existing = window.localStorage.getItem(storageKey);
    if (existing && existing.length >= 8) return existing;
    const created = `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(storageKey, created);
    return created;
  } catch {
    return `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

const CLIENT_EN_SIGNAL_RE =
  /\b(?:hello|hi|thanks|thank|please|bathroom|kitchen|roof|quote|estimate|visit|inspection|budget|tiles|postcode|measured|sure|would|rather|move|sink|island|footprint|gutters|sheets|unknown|grey|gray|want|need|keep|reuse|plumbing|area|square|meters|metres|can|could|the|this|that|with|from|what|when|where|have|not|yes|no)\b/gi;
const CLIENT_DA_SIGNAL_RE =
  /[æøåÆØÅ]|\b(?:hej|tak|gerne|badeværelse|køkken|besigtigelse|tilbud|pris|overslag|lejlighed|hus|postnummer|fliser|tag|jeg|vi|kan|vil|skal|ikke|hvad|hvor|med|for|på|om|til|fra|er|har|det|den|der)\b/gi;

function inferWidgetLanguage(text: string, current: 'da' | 'en'): 'da' | 'en' {
  const trimmed = text.trim();
  if (!trimmed) return current;
  const enCount = trimmed.match(CLIENT_EN_SIGNAL_RE)?.length ?? 0;
  const daCount = trimmed.match(CLIENT_DA_SIGNAL_RE)?.length ?? 0;
  const hasDaChars = /[æøåÆØÅ]/.test(trimmed);
  if (enCount >= 2 && enCount > daCount && !hasDaChars) return 'en';
  if (daCount >= 2 && daCount > enCount) return 'da';
  if (hasDaChars && daCount >= enCount) return 'da';
  if (enCount > 0 && daCount === 0) return 'en';
  return current;
}

export function EmbedChatClient({
  slug,
  tenantName,
  isDanish,
  initialVerifyToken = null,
  verifiedLinkInvalid = false,
}: {
  slug: string;
  tenantName: string;
  isDanish: boolean;
  initialVerifyToken?: string | null;
  verifiedLinkInvalid?: boolean;
}) {
  const [activeLang, setActiveLang] = useState<'da' | 'en'>(isDanish ? 'da' : 'en');
  const isActiveDanish = activeLang === 'da';
  const t = (da: string, en: string) => (isActiveDanish ? da : en);
  const [visitorId, setVisitorId] = useState<string>('');
  const [messages, setMessages] = useState<WidgetMessage[]>([
    {
      id: 'welcome-companion',
      role: 'ai',
      content: t(
        `Hej! Jeg er AI-assistenten for ${tenantName} — skriv kort, hvad du har brug for hjælp til, så finder vi næste skridt.`,
        `Hi! I'm the AI assistant for ${tenantName} — tell me briefly what you need help with and we'll find the right next step.`,
      ),
    },
  ]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [handedOver, setHandedOver] = useState(false);
  const [showPhoneBox, setShowPhoneBox] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  const [savedPhone, setSavedPhone] = useState<string | null>(null);
  const [separateMatchNotice, setSeparateMatchNotice] = useState(false);
  const [linkedCallMemory, setLinkedCallMemory] = useState(false);
  const [activeVerifyToken, setActiveVerifyToken] = useState<string | null>(initialVerifyToken);
  const [verifiedReconnected, setVerifiedReconnected] = useState(false);
  const [uploadToken, setUploadToken] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setVisitorId(getOrCreateVisitorId(slug));
  }, [slug]);

  useEffect(() => {
    if (!initialVerifyToken && !verifiedLinkInvalid) return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('verify')) {
        url.searchParams.delete('verify');
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {}
  }, [initialVerifyToken, verifiedLinkInvalid]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages, sending, showPhoneBox, separateMatchNotice]);

  const userMessageCount = messages.filter((m) => m.role === 'customer').length;

  const quickPrompts = isActiveDanish
    ? ['Beskriv mit projekt', 'Book gratis besigtigelse', 'Jeg ringede tidligere']
    : ['Describe my project', 'Book a free site visit', 'I called earlier'];

  const estimateExitActions = [
    t('Det passer. Jeg vil gerne bede om en besigtigelse.', 'That fits. I’d like to request a site visit.'),
    t('Kan vi tilpasse omfanget?', 'Can we adjust the scope?'),
    t('Jeg er usikker og vil gerne tale med en person.', 'I’m unsure and would like to speak to someone.'),
  ];

  async function sendMessage(
    rawText: string,
    overrides?: { phoneNumber?: string | null },
  ) {
    const clean = rawText.trim();
    if (!clean || sending || handedOver) return;
    const activeVisitorId = visitorId || getOrCreateVisitorId(slug);
    if (!visitorId) setVisitorId(activeVisitorId);
    const turnLanguage = inferWidgetLanguage(clean, activeLang);
    if (turnLanguage !== activeLang) {
      setActiveLang(turnLanguage);
    }

    setError('');
    setSending(true);
    setText('');
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'customer', content: clean },
    ]);

    const phoneToSend = overrides?.phoneNumber ?? savedPhone ?? undefined;

    try {
      const res = await fetch(`/api/widget/${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorId: activeVisitorId,
          message: clean,
          phoneNumber: phoneToSend,
          projectId: projectId ?? undefined,
          verifyToken: activeVerifyToken ?? undefined,
          preferredChannel: 'web_chat',
          language: turnLanguage,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.ok) {
        throw new Error(payload?.error || t('Beskeden kunne ikke sendes.', 'Could not send message.'));
      }
      if (payload.language === 'da' || payload.language === 'en') {
        setActiveLang(payload.language);
      }
      if (payload.uploadToken && typeof payload.uploadToken === 'string') {
        setUploadToken(payload.uploadToken);
      }
      if (payload.projectId && typeof payload.projectId === 'string') {
        setProjectId(payload.projectId);
      }
      if (payload.ambiguousPhoneMatch) {
        // Never merge unverified public visitors into an existing phone contact.
        setSeparateMatchNotice(true);
        setSavedPhone(null);
      } else {
        setSeparateMatchNotice(false);
        if (payload.linkedToCallMemory || payload.mergedAnonymousLead) {
          setLinkedCallMemory(true);
          if (activeVerifyToken) {
            setVerifiedReconnected(true);
            setActiveVerifyToken(null);
          }
        }
        if (payload.hasPhoneOnFile && (phoneToSend || phoneInput.trim())) {
          setSavedPhone(phoneToSend ?? phoneInput.trim());
        }
      }
      if (payload.handedOver) {
        setHandedOver(true);
        setMessages((prev) => [
          ...prev,
          { id: `n-${Date.now()}`, role: 'ai', content: payload.notice, notice: true },
        ]);
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: payload.message?.id || `a-${Date.now()}`,
          role: 'ai',
          content: payload.reply,
          estimate: payload.estimate || undefined,
        },
      ]);
      if (payload.inspection?.recorded) {
        const noticeIsDanish = (payload.language ?? turnLanguage) === 'da';
        setMessages((prev) => [
          ...prev,
          {
            id: `insp-${Date.now()}`,
            role: 'ai',
            content: noticeIsDanish
              ? 'Din anmodning om besigtigelse er registreret. Kontoret vender tilbage for at bekræfte tiden.'
              : 'Your inspection request is recorded. The office will follow up to confirm the time.',
            notice: true,
          },
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Noget gik galt.', 'Something went wrong.'));
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  }

  async function handleSubmitPhone(e: React.FormEvent) {
    e.preventDefault();
    const cleanPhone = phoneInput.trim();
    if (cleanPhone.length < 8) return;
    setShowPhoneBox(false);
    await sendMessage(
      t(
        `Mit telefonnummer er ${cleanPhone}, så kontoret kan ringe mig op om denne sag.`,
        `My phone number is ${cleanPhone} so the office can reach me about this inquiry.`,
      ),
      { phoneNumber: cleanPhone },
    );
  }

  return (
    <div className="flex h-full flex-col bg-[var(--bg)] text-[var(--text)]">
      <header className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-raised)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)]">
            <MessageSquare size={15} aria-hidden />
          </div>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold tracking-[-0.01em]">{tenantName}</p>
            <p className="truncate text-[11px] text-[var(--muted)]">
              {linkedCallMemory
                ? t('Forbundet med din telefonhistorik', 'Connected with your call history')
                : t('AI-assistent · svarer her i chatten', 'AI assistant · replies here in chat')}
            </p>
          </div>
        </div>
        {savedPhone ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-primary)]">
            <Phone size={11} aria-hidden />
            {t('Koblet', 'Linked')}
          </span>
        ) : !handedOver ? (
          <button
            type="button"
            onClick={() => setShowPhoneBox((prev) => !prev)}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)] hover:border-[var(--accent-primary)]"
          >
            <Phone size={11} aria-hidden />
            {t('Ringede tidligere?', 'Called earlier?')}
          </button>
        ) : null}
      </header>

      <div
        ref={scrollRef}
        className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3.5"
        role="log"
        aria-live="polite"
      >
        {messages.map((m, index) => (
          <div key={m.id} className="space-y-2">
            <div className={`flex ${m.role === 'customer' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`chat-bubble text-[13px] leading-5 ${
                  m.role === 'customer'
                    ? 'chat-bubble-customer'
                    : m.notice
                      ? 'chat-bubble-notice'
                      : 'chat-bubble-ai'
                }`}
              >
                <p className="whitespace-pre-wrap">{m.content}</p>
              </div>
            </div>
            {m.estimate ? (
              <div className="space-y-2">
                <div className="ml-1 max-w-[92%] rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] p-3 text-[12px] space-y-2">
                  <div>
                    <p className="font-semibold text-[var(--accent-primary)]">{m.estimate.service}</p>
                    <p className="mt-0.5 text-[15px] font-semibold tabular-nums">
                      {Math.round(m.estimate.minimum).toLocaleString('da-DK')} –{' '}
                      {Math.round(m.estimate.maximum).toLocaleString('da-DK')} DKK
                    </p>
                  </div>
                  {m.estimate.materialRecommendations && m.estimate.materialRecommendations.length > 0 ? (
                    <div className="space-y-1.5 border-t border-[var(--line)] pt-2">
                      <p className="text-[11px] font-semibold text-[var(--text)]">
                        {t('Anbefalede materialepakker:', 'Recommended material options:')}
                      </p>
                      {m.estimate.materialRecommendations.map((mat) => (
                        <div key={mat.tier} className="rounded-lg border border-[var(--line)] bg-[var(--bg)] p-2 text-[11px] leading-4">
                          <p className="font-semibold text-[var(--text)]">
                            {isActiveDanish ? mat.tierLabelDa : mat.tierLabelEn}{' '}
                            <span className="font-normal text-[var(--muted)]">
                              · {isActiveDanish ? mat.relativePriceNoteDa : mat.relativePriceNoteEn}
                            </span>
                          </p>
                          <p className="mt-0.5 text-[var(--text-secondary)]">
                            {isActiveDanish ? mat.brandsAndSpecsDa : mat.brandsAndSpecsEn}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <p className="text-[10px] leading-4 text-[var(--text-secondary)]">
                    {m.estimate.disclaimer}
                  </p>
                </div>
                {index === messages.length - 1 && !handedOver ? (
                  <div className="ml-1 flex flex-wrap gap-1.5">
                    {estimateExitActions.map((option) => (
                      <button
                        key={option}
                        type="button"
                        disabled={sending}
                        onClick={() => void sendMessage(option)}
                        className="quick-action text-[11px]"
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ))}

        {activeVerifyToken && !linkedCallMemory && !verifiedLinkInvalid ? (
          <div className="rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] p-3">
            <p className="text-[12px] leading-5 text-[var(--text)]">
              {t(
                'Bekræftet link fra kontoret er aktivt. Send en besked for at genforbinde din tidligere samtale.',
                'Your verified link from the office is active. Send a message to reconnect your previous conversation.',
              )}
            </p>
          </div>
        ) : null}

        {verifiedReconnected ? (
          <div className="rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] p-3">
            <p className="text-[12px] leading-5 text-[var(--text)]">
              {t(
                'Din samtale er nu forbundet med din tidligere sag hos kontoret.',
                'Your conversation is now reconnected with your existing inquiry at the office.',
              )}
            </p>
          </div>
        ) : null}

        {verifiedLinkInvalid ? (
          <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-raised)] p-3">
            <p className="text-[12px] leading-5 text-[var(--text-secondary)]">
              {t(
                'Dette bekræftelseslink er udløbet eller ugyldigt. Du kan stadig skrive her, eller bede kontoret om et nyt link.',
                'This verification link is expired or invalid. You can still message here, or ask the office for a fresh link.',
              )}
            </p>
          </div>
        ) : null}

        {separateMatchNotice ? (
          <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-raised)] p-3">
            <p className="text-[12px] leading-5 text-[var(--text-secondary)]">
              {t(
                'Der findes allerede en sag på dette telefonnummer. For at beskytte dine oplysninger holder vi denne chat som en separat henvendelse, indtil kontoret har bekræftet, at det er dig.',
                'An inquiry already exists on this phone number. To protect your privacy, we are keeping this chat separate until the office verifies your identity.',
              )}
            </p>
          </div>
        ) : null}

        {showPhoneBox ? (
          <form
            onSubmit={handleSubmitPhone}
            className="rounded-xl border border-[var(--accent-line)] bg-[var(--bg-raised)] p-3 space-y-2"
          >
            <label htmlFor="widget-phone" className="block text-[12px] font-medium">
              {t(
                'Dit telefonnummer (valgfrit — så vi kan genkende din sag, hvis du ringer):',
                'Your phone number (optional — so we recognize your project if you call):',
              )}
            </label>
            <div className="flex gap-2">
              <input
                id="widget-phone"
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+45 20 12 34 56"
                className="input min-h-[40px] flex-1 px-3 py-1.5 text-[13px]"
              />
              <button
                type="submit"
                disabled={phoneInput.trim().length < 8}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-[var(--accent-primary)] px-3 text-[12px] font-semibold text-[var(--bg)] disabled:opacity-50"
              >
                <Check size={14} />
                {t('Gem', 'Save')}
              </button>
            </div>
          </form>
        ) : null}

        {sending ? (
          <div className="flex items-center gap-2 px-1 text-[12px] text-[var(--muted)]">
            <Spinner className="h-3.5 w-3.5" />
            {t('Skriver…', 'Typing…')}
          </div>
        ) : null}
        {error ? (
          <p className="notice notice-danger text-[12px]" role="alert">
            {error}
          </p>
        ) : null}
      </div>

      <div className="border-t border-[var(--line)] bg-[var(--bg-raised)] p-3">
        {userMessageCount === 0 && !handedOver ? (
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {quickPrompts.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={sending}
                onClick={() => void sendMessage(prompt)}
                className="quick-action text-[11px]"
              >
                {prompt}
              </button>
            ))}
          </div>
        ) : null}
        {uploadToken && !handedOver ? (
          <Link
            href={`/media/upload?token=${encodeURIComponent(uploadToken)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              const note = [...messages].reverse().find((m) => m.role === 'customer')?.content;
              if (note) {
                try {
                  sessionStorage.setItem(`estimate-context:${uploadToken}`, note);
                } catch {}
                try {
                  localStorage.setItem(
                    `estimate-context-handoff:${uploadToken}`,
                    JSON.stringify({ note, expiresAt: Date.now() + 30 * 60 * 1000 }),
                  );
                } catch {}
              }
            }}
            className="mb-2 inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-[12px] font-medium text-[var(--text)] hover:border-[var(--accent-primary)]"
          >
            <Upload size={13} aria-hidden />
            {t('Tilføj private billeder eller video', 'Add private photos or video')}
          </Link>
        ) : null}
        <div className="flex items-end gap-2">
          <label htmlFor="embed-chat-input" className="sr-only">
            {t('Skriv en besked', 'Write a message')}
          </label>
          <textarea
            ref={inputRef}
            id="embed-chat-input"
            rows={1}
            maxLength={700}
            value={text}
            disabled={handedOver}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(text);
              }
            }}
            placeholder={
              handedOver
                ? t('Kontoret har overtaget samtalen', 'The office has taken over')
                : t('Skriv hvad du leder efter…', 'Ask me anything…')
            }
            className="input max-h-24 min-h-[44px] flex-1 resize-none py-2.5 text-[13px]"
          />
          <button
            type="button"
            disabled={!text.trim() || sending || handedOver}
            onClick={() => void sendMessage(text)}
            aria-label={t('Send besked', 'Send message')}
            className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl bg-[var(--accent-primary)] text-[var(--bg)] transition-opacity disabled:opacity-40"
          >
            <Send size={16} />
          </button>
        </div>
        <p className="mt-2 flex items-center justify-center gap-1 text-[10px] text-[var(--muted)]">
          <ShieldCheck size={11} aria-hidden />
          {t(
            'AI-assistent · priser er altid uforpligtende indikationer.',
            'AI assistant · price indications are always non-binding.',
          )}
        </p>
      </div>
    </div>
  );
}
