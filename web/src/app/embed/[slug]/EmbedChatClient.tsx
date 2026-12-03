'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, MessageSquare, Phone, Send, ShieldCheck, Sparkles } from 'lucide-react';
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

type ChannelChoice = 'web_chat' | 'sms' | 'messenger';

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

export function EmbedChatClient({
  slug,
  tenantName,
  isDanish,
}: {
  slug: string;
  tenantName: string;
  isDanish: boolean;
}) {
  const t = (da: string, en: string) => (isDanish ? da : en);
  const [visitorId, setVisitorId] = useState<string>('');
  const [messages, setMessages] = useState<WidgetMessage[]>([
    {
      id: 'welcome-companion',
      role: 'ai',
      content: t(
        `Hej! Jeg er din personlige AI-hjælper for ${tenantName} — jeg er her for at hjælpe dig med at finde præcis det, du har brug for. Hvad kigger du på i dag?`,
        `Hey! I'm your AI companion for ${tenantName} — here to help you find whatever you need. What are you looking for today?`,
      ),
    },
  ]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [handedOver, setHandedOver] = useState(false);
  const [channelChoice, setChannelChoice] = useState<ChannelChoice>('web_chat');
  const [channelChosen, setChannelChosen] = useState(false);
  const [showPhoneBox, setShowPhoneBox] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  const [savedPhone, setSavedPhone] = useState<string | null>(null);
  const [linkedCallMemory, setLinkedCallMemory] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setVisitorId(getOrCreateVisitorId(slug));
  }, [slug]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages, sending, showPhoneBox]);

  const userMessageCount = messages.filter((m) => m.role === 'customer').length;
  const showChannelPrompt = userMessageCount >= 1 && !channelChosen && !handedOver;

  const quickPrompts = isDanish
    ? ['Få en uforpligtende prisindikation', 'Jeg har brug for rådgivning', 'Jeg ringede tidligere']
    : ['Get a guide price', 'Help me find the right service', 'I called earlier'];

  async function sendMessage(
    rawText: string,
    overrides?: { phoneNumber?: string | null; preferredChannel?: ChannelChoice },
  ) {
    const clean = rawText.trim();
    if (!clean || sending || handedOver) return;
    const activeVisitorId = visitorId || getOrCreateVisitorId(slug);
    if (!visitorId) setVisitorId(activeVisitorId);

    setError('');
    setSending(true);
    setText('');
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'customer', content: clean },
    ]);

    try {
      const res = await fetch(`/api/widget/${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorId: activeVisitorId,
          message: clean,
          phoneNumber: overrides?.phoneNumber ?? savedPhone ?? undefined,
          preferredChannel: overrides?.preferredChannel ?? channelChoice,
          language: isDanish ? 'da' : 'en',
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.ok) {
        throw new Error(payload?.error || t('Beskeden kunne ikke sendes.', 'Could not send message.'));
      }
      if (payload.linkedToCallMemory) {
        setLinkedCallMemory(true);
      }
      if (payload.hasPhoneOnFile && (overrides?.phoneNumber || phoneInput.trim())) {
        setSavedPhone(overrides?.phoneNumber ?? phoneInput.trim());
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
        setMessages((prev) => [
          ...prev,
          {
            id: `insp-${Date.now()}`,
            role: 'ai',
            content: t(
              'Din anmodning om besigtigelse er registreret. Kontoret vender tilbage for at bekræfte tiden.',
              'Your inspection request is recorded. The office will follow up to confirm the time.',
            ),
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

  function handleSelectChannel(choice: ChannelChoice) {
    setChannelChoice(choice);
    if (choice === 'web_chat') {
      setChannelChosen(true);
      setShowPhoneBox(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `ch-${Date.now()}`,
          role: 'ai',
          content: t(
            'Helt fint — vi bliver bare her i chatten på hjemmesiden!',
            'Sounds great — we will stay right here in website chat!',
          ),
          notice: true,
        },
      ]);
      return;
    }
    if (choice === 'sms') {
      setShowPhoneBox(true);
      return;
    }
    setChannelChosen(true);
    setShowPhoneBox(false);
    setMessages((prev) => [
      ...prev,
      {
        id: `ch-${Date.now()}`,
        role: 'ai',
        content: t(
          'Noteret! Vi kan fortsætte her nu, og hvis du skriver dit telefonnummer, husker vi også samtalen, hvis du ringer til os.',
          'Noted! We can keep going here now, and if you share your phone number we will also remember everything if you call us.',
        ),
        notice: true,
      },
    ]);
  }

  async function handleConfirmPhone(e: React.FormEvent) {
    e.preventDefault();
    const cleanPhone = phoneInput.trim();
    if (cleanPhone.length < 8) return;
    setSavedPhone(cleanPhone);
    setChannelChoice('sms');
    setChannelChosen(true);
    setShowPhoneBox(false);
    await sendMessage(
      t(
        `I må gerne skrive til mig på SMS på ${cleanPhone}.`,
        `You can message me on SMS at ${cleanPhone}.`,
      ),
      { phoneNumber: cleanPhone, preferredChannel: 'sms' },
    );
  }

  return (
    <div className="flex h-full flex-col bg-[var(--bg)] text-[var(--text)]">
      <header className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-raised)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)]">
            <Sparkles size={15} aria-hidden />
          </div>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold tracking-[-0.01em]">{tenantName}</p>
            <p className="truncate text-[11px] text-[var(--muted)]">
              {linkedCallMemory
                ? t('Forbundet med din telefonhistorik', 'Connected with your call history')
                : t('AI-hjælper · svarer med det samme', 'AI companion · replies instantly')}
            </p>
          </div>
        </div>
        {savedPhone ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-primary)]">
            <Phone size={11} aria-hidden />
            {t('Synkroniseret', 'Synced')}
          </span>
        ) : null}
      </header>

      <div
        ref={scrollRef}
        className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3.5"
        role="log"
        aria-live="polite"
      >
        {messages.map((m) => (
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
                          {isDanish ? mat.tierLabelDa : mat.tierLabelEn}{' '}
                          <span className="font-normal text-[var(--muted)]">
                            · {isDanish ? mat.relativePriceNoteDa : mat.relativePriceNoteEn}
                          </span>
                        </p>
                        <p className="mt-0.5 text-[var(--text-secondary)]">
                          {isDanish ? mat.brandsAndSpecsDa : mat.brandsAndSpecsEn}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}
                <p className="text-[10px] leading-4 text-[var(--text-secondary)]">
                  {m.estimate.disclaimer}
                </p>
              </div>
            ) : null}
          </div>
        ))}

        {showChannelPrompt ? (
          <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-raised)] p-3 space-y-2.5">
            <p className="text-[12px] font-medium text-[var(--text)]">
              {t(
                'Hvor vil du helst fortsætte, hvis du går videre fra siden?',
                'Where would you like to continue if you step away?',
              )}
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => handleSelectChannel('web_chat')}
                className="min-h-[36px] rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-medium hover:border-[var(--accent-primary)]"
              >
                {t('Bliv her på siden', 'Stay on website')}
              </button>
              <button
                type="button"
                onClick={() => handleSelectChannel('sms')}
                className="min-h-[36px] rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--accent-primary)]"
              >
                {t('Send på SMS (synk med opkald)', 'Continue on SMS')}
              </button>
              <button
                type="button"
                onClick={() => handleSelectChannel('messenger')}
                className="min-h-[36px] rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-medium hover:border-[var(--accent-primary)]"
              >
                Messenger
              </button>
            </div>
          </div>
        ) : null}

        {showPhoneBox ? (
          <form
            onSubmit={handleConfirmPhone}
            className="rounded-xl border border-[var(--accent-line)] bg-[var(--bg-raised)] p-3 space-y-2"
          >
            <label htmlFor="widget-phone" className="block text-[12px] font-medium">
              {t(
                'Dit mobilnummer (så husker vi også samtalen, hvis du ringer):',
                'Your mobile number (so calls & chat share memory):',
              )}
            </label>
            <p className="text-[11px] leading-4 text-[var(--muted)]">
              {t(
                `Ved at indtaste dit nummer giver du ${tenantName} lov til at koble denne chat med dine telefonhenvendelser og svare på SMS.`,
                `By sharing your number, you allow ${tenantName} to link this chat with your phone inquiries and reply via SMS.`,
              )}
            </p>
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
          <MessageSquare size={10} className="hidden" aria-hidden />
          {t(
            'AI-hjælper · priser er altid uforpligtende indikationer.',
            'AI companion · price indications are always non-binding.',
          )}
        </p>
      </div>
    </div>
  );
}
