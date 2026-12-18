'use client';

import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { buttonClass } from '@/components/ui/form';

type Setup = { slug: string; companyName: string; language: 'da' | 'en'; answers: string[]; token: string | null };
type Turn = { role: 'user' | 'assistant'; text: string; portfolioUrl?: string };

export function ReceptionistMessageTest({ slug, companyName, language, answers, token }: Setup) {
  const t = (da: string, en: string) => language === 'da' ? da : en;
  const [open, setOpen] = useState(false);
  const [leadId, setLeadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [open, messages]);
  useEffect(() => { if (open) closeButton.current?.focus(); }, [open]);

  async function exchange(message?: string) {
    if (request.current || !token) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch('/api/showcases/receptionist-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-prospect-token': token },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]),
        body: JSON.stringify({ slug, language, answers, ...(message ? { leadId, message } : {}) }),
      });
      if (!response.ok) throw new Error('Message test request failed');
      if (message) {
        const { reply, portfolioUrl, reset } = await response.json() as { reply: string; portfolioUrl?: string; reset?: boolean };
        setMessages(current => [...(reset ? [] : current), { role: 'user', text: message }, { role: 'assistant', text: reply, portfolioUrl }]);
        setDraft('');
      } else {
        const data = await response.json() as { leadId: string; history: Turn[] };
        setLeadId(data.leadId);
        setMessages(data.history);
      }
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      request.current = null;
      setBusy(false);
    }
  }

  function close() {
    setOpen(false);
    launcher.current?.focus();
  }

  return <>
    <button ref={launcher} type="button" disabled={!token} aria-expanded={open}
      className={buttonClass('secondary', 'sm', 'min-h-11')} onClick={() => {
        setOpen(true);
        if (!leadId) void exchange();
      }}>
      <MessageSquare size={15} aria-hidden />{t('Test på skrift', 'Test by message')}
    </button>
    {open && createPortal(
      <section role="dialog" aria-label={t('Receptionisttest', 'Receptionist message test')}
        onKeyDown={event => { if (event.key === 'Escape') close(); }}
        className="fixed inset-x-3 bottom-3 z-[90] flex h-[min(36rem,85dvh)] flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--panel)] text-[var(--text)] shadow-2xl sm:left-auto sm:right-6 sm:bottom-6 sm:w-[25rem]">
        <header className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
          <h2 className="font-semibold">{t('Receptionisttest', 'Receptionist message test')}</h2>
          <button ref={closeButton} type="button" onClick={close} aria-label={t('Luk chat', 'Close chat')}
            className={buttonClass('ghost', 'sm')}><X size={18} aria-hidden /></button>
        </header>
        <div ref={log} role="log" className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm">
          <div className="chat-bubble chat-bubble-ai">
            <p>{t(
              `Hej, og velkommen til ${companyName}! Hvad kan vi hjælpe dig med i dag?`,
              `Hi, welcome to ${companyName}! How can we help you today?`,
            )}</p>
            <p className="mt-2 text-xs text-[var(--text-secondary)]">
              {t('Du chatter med vores AI-assistent.', 'You’re chatting with our AI assistant.')}
            </p>
          </div>
          {messages.map(({ role, text, portfolioUrl }, index) => (
            <div key={index} className={`chat-bubble whitespace-pre-wrap ${role === 'user' ? 'chat-bubble-customer ml-auto' : 'chat-bubble-ai'}`}>
              {text}
              {portfolioUrl?.startsWith('https://') && (
                <a href={portfolioUrl} target="_blank" rel="noreferrer" className="mt-2 block font-medium underline">
                  {t('Se projektbilleder', 'View project photos')}
                </a>
              )}
            </div>
          ))}
        </div>
        <footer className="space-y-2 border-t border-[var(--line)] p-3">
          {busy && <p role="status" className="text-sm">{leadId ? t('Receptionisten svarer…', 'Receptionist is replying…') : t('Starter testen…', 'Starting the test…')}</p>}
          {failed && <p role="alert" className="text-sm">{leadId ? t('Intet svar endnu. Prøv at sende igen.', 'No reply yet. Try sending again.') : t('Testen kunne ikke starte.', 'The test could not start.')}</p>}
          {failed && !leadId && <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void exchange()}>{t('Prøv igen', 'Retry')}</button>}
          <form className="flex gap-2" onSubmit={event => {
            event.preventDefault();
            if (leadId && draft.trim()) void exchange(draft.trim());
          }}>
            <input className="input min-h-11 min-w-0 flex-1" maxLength={1000} value={draft} disabled={busy}
              onChange={event => setDraft(event.target.value)} aria-label={t('Testbesked', 'Test message')}
              placeholder={t('Skriv som en kunde…', 'Type as a customer…')} />
            <button type="submit" disabled={!leadId || !draft.trim() || busy} className={buttonClass('primary', 'sm', 'min-h-11')}>
              <Send size={15} aria-hidden />{t('Send', 'Send')}
            </button>
          </form>
        </footer>
      </section>, document.body)}
  </>;
}
