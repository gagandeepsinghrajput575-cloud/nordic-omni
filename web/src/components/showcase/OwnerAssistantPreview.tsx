'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { portalKnowledgeHref, receptionistQuestions } from '@/lib/receptionist-onboarding';
import { Mic } from 'lucide-react';
import { Card } from '@/components/ui/core';
import { TypingDots } from '@/components/ui/TypingDots';
import { DanishCostComparisonCards } from '@/components/showcase/DanishCostComparisonCards';
import { DownsellFeatureCards } from '@/components/showcase/DownsellFeatureCards';
import { buttonClass, Textarea } from '@/components/ui/form';
import { getSpeechRecognition, type SpeechRecognitionLike } from '@/lib/speech';

type Turn = { role: 'owner' | 'assistant'; text: string };

export function OwnerAssistantPreview({ slug, language, onboarding = false, savedAnswers = [] }: { slug: string; language: 'da' | 'en'; onboarding?: boolean; savedAnswers?: string[] }) {
  const t = (da: string, en: string) => language === 'da' ? da : en;
  const [answers, setAnswers] = useState(() => savedAnswers.every(Boolean) ? savedAnswers : []);
  const [complete, setComplete] = useState(() => savedAnswers.length === receptionistQuestions.length && savedAnswers.every(Boolean));
  const [dictationLanguage, setDictationLanguage] = useState('da-DK');
  const question = receptionistQuestions[answers.length]?.[language === 'da' ? 0 : 1];
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState<string[]>([]);
  const [options, setOptions] = useState<string[]>([]);
  const [showDownsellCards, setShowDownsellCards] = useState(false);
  const [showCostComparisonCards, setShowCostComparisonCards] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const mic = useRef<SpeechRecognitionLike | null>(null);
  const conversation = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setVoiceSupported(Boolean(getSpeechRecognition()));
    return () => mic.current?.abort();
  }, []);

  useEffect(() => {
    if (conversation.current) conversation.current.scrollTop = conversation.current.scrollHeight;
  }, [turns, busy]);

  function toggleMic() {
    if (mic.current) {
      mic.current.stop();
      return;
    }
    const Recognition = getSpeechRecognition();
    if (!Recognition) return;
    const recognition = new Recognition();
    recognition.lang = onboarding ? dictationLanguage : language === 'da' ? 'da-DK' : 'en-GB';
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = event.results[event.resultIndex]?.[0]?.transcript;
      if (transcript) setText((current) => [current.trim(), transcript.trim()].filter(Boolean).join(' ').slice(0, 1600));
    };
    const finish = () => {
      mic.current = null;
      setListening(false);
    };
    const fail = () => {
      finish();
      setError(t('Kunne ikke bruge mikrofonen. Du kan skrive dit svar.', 'Could not use the microphone. You can type your reply.'));
    };
    recognition.onend = finish;
    recognition.onerror = fail;
    setError('');
    try {
      mic.current = recognition;
      recognition.start();
      setListening(true);
    } catch {
      fail();
    }
  }

  async function sendMessage(value: string) {
    const message = value.trim();
    if (!message || busy || listening) return;
    if (onboarding) {
      setAnswers([...answers, message.slice(0, 400)]);
      setText('');
      return;
    }
    const nextTurns: Turn[] = [...turns, { role: 'owner', text: message }];
    setTurns(nextTurns);
    setShowDownsellCards(false);
    setShowCostComparisonCards(false);
    setOptions([]);
    setText('');
    setError('');
    setBusy(true);
    try {
      const response = await fetch('/api/showcases/owner-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, language, turns: nextTurns.slice(-32), draft }),
      });
      if (!response.ok) throw new Error('Preview request failed');
      const result: { reply: string; draft: string[]; options: string[]; showDownsellCards?: boolean; showCostComparisonCards?: boolean } = await response.json();
      setTurns([...nextTurns, { role: 'assistant', text: result.reply }]);
      if (result.draft.length > 0) setDraft(result.draft);
      setOptions(result.options);
      setShowDownsellCards(Boolean(result.showDownsellCards));
      setShowCostComparisonCards(Boolean(result.showCostComparisonCards));
    } catch {
      setTurns(turns);
      setText(message);
      setError(t('Assistenten kunne ikke svare lige nu. Prøv igen.', 'The assistant couldn’t reply right now. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(text);
  }

  async function confirmSetup() {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/portal/receptionist-setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(answers),
      });
      if (!response.ok) throw new Error('Setup save failed');
      setComplete(true);
    } catch {
      setError(t('Opsætningen kunne ikke gemmes. Prøv igen.', 'Could not save your setup. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className="space-y-4 p-4 sm:p-5">
        {onboarding && (
          <div className="space-y-3 text-sm">
            <p className="font-medium" aria-live="polite">
              {complete
                ? t('Opsætningen er færdig', 'Setup complete')
                : question
                  ? t(`Spørgsmål ${answers.length + 1} af ${receptionistQuestions.length}`, `Question ${answers.length + 1} of ${receptionistQuestions.length}`)
                  : t('Gennemgå og bekræft dine svar', 'Review and confirm your answers')}
            </p>
            {!complete && <p>{t('Vi har startet med oplysninger fra din hjemmeside. Lad os tage en hurtig opsætning, så receptionisten ved, hvordan du vil have opkald håndteret.', 'We started with information from your website. Let’s do a quick setup so your receptionist knows how you want calls handled.') }</p>}
            {!complete && <p>{t('Afsæt 5–10 minutter. Du kan skrive eller bruge mikrofonen og tale dansk. Skriv »Ikke afklaret endnu«, hvis du er usikker.', 'Allow 5–10 minutes. Type or use the microphone and speak Danish. If you’re unsure about something, you can say “Not decided yet”.')}</p>}
            {answers.map((answer, index) => (
              <div key={index} className="rounded-xl border border-[var(--line)] p-3">
                <p className="font-medium">{receptionistQuestions[index][language === 'da' ? 0 : 1]}</p>
                {complete ? <p>{answer}</p> : (
                  <Textarea aria-label={receptionistQuestions[index][language === 'da' ? 0 : 1]} maxLength={400} value={answer}
                    onChange={(event) => setAnswers(answers.map((value, i) => i === index ? event.target.value : value))} />
                )}
              </div>
            ))}
            {question && <p className="rounded-xl bg-[var(--surface-raised)] p-3 font-medium">{question}</p>}
            {!question && !complete && (
              <button type="button" className={buttonClass('primary')} disabled={busy || answers.some((answer) => !answer.trim())}
                onClick={confirmSetup}>
                {busy ? t('Gemmer…', 'Saving…') : t('Bekræft opsætning', 'Confirm setup')}
              </button>
            )}
            {onboarding && error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
            {complete && (
              <div className="space-y-3">
                <p>{t('Opsætningen er færdig for nu. Fortæl mig i chatten, hvad du vil rette. Du kan se det, jeg har gemt, i Indstillinger under Vidensbase.', 'Onboarding is done for now. Tell me in chat what you’d like to change. You can see what I saved in Settings under Knowledge Base.')}</p>
                <div className="flex flex-wrap gap-2">
                <Link href={portalKnowledgeHref} className={buttonClass('secondary')}>{t('Se vidensbase', 'View Knowledge Base')}</Link>
                <Link href="/portal/chat?view=chat" className={buttonClass('primary')}>{t('Åbn chat', 'Open chat')}</Link>
                <Link href="/portal/simulator" className={buttonClass('secondary')}>{t('Prøv din receptionist', 'Test your receptionist')}</Link>
                <button type="button" className={buttonClass('secondary')} onClick={() => setComplete(false)}>{t('Ret opsætningen', 'Correct setup')}</button>
                </div>
              </div>
            )}
          </div>
        )}
        {!onboarding && <div ref={conversation} role="log" aria-label={t('Samtale', 'Conversation')} className="max-h-80 space-y-3 overflow-y-auto">
          <p className="rounded-xl bg-[var(--surface-raised)] p-3 text-sm">
            {t('Hvilke opgaver vil du gerne have flere af? Du kan også spørge mig om opkald eller tilbud.', 'What kind of jobs would you like more of? You can also ask me about calls or quotes.')}
          </p>
          {turns.map((turn, index) => (
            <p key={index} className={`whitespace-pre-wrap break-words rounded-xl p-3 text-sm ${turn.role === 'owner' ? 'ml-6 border border-[var(--line)]' : 'bg-[var(--surface-raised)]'}`}>
              <span className="sr-only">{turn.role === 'owner' ? t('Dig. ', 'You. ') : t('Assistent. ', 'Assistant. ')}</span>
              {turn.text}
            </p>
          ))}
          {busy && <TypingDots label={t('Assistenten svarer…', 'The assistant is replying…')} />}
        </div>}
        {!onboarding && options.length > 0 && (
          <div role="group" aria-label={t('Forslag til svar', 'Suggested replies')} className="flex flex-wrap gap-2">
            {options.map((option) => (
              <button key={option} type="button" className={`${buttonClass('secondary')} min-h-11 max-w-full whitespace-normal text-left`}
                disabled={busy || listening || Boolean(text.trim())} onClick={() => void sendMessage(option)}>
                {option}
              </button>
            ))}
          </div>
        )}
        {!onboarding && showDownsellCards && (
          <DownsellFeatureCards
            language={language}
            disabled={busy || listening}
            onSelect={(msg) => {
              setShowDownsellCards(false);
              void sendMessage(msg);
            }}
            onDismiss={() => setShowDownsellCards(false)}
          />
        )}
        {!onboarding && showCostComparisonCards && (
          <DanishCostComparisonCards
            language={language}
            onDismiss={() => setShowCostComparisonCards(false)}
          />
        )}
        {draft.length > 0 && (
          <section aria-label={t('Udkast til opsætning', 'Setup draft')} className="rounded-xl border border-[var(--line)] p-3 text-sm">
            <h2 className="font-medium">{t('Udkast til opsætning', 'Setup draft')}</h2>
            <ul className="mt-2 list-disc space-y-1 break-words pl-5">{draft.map((rule, index) => <li key={index}>{rule}</li>)}</ul>
          </section>
        )}
        {(!onboarding || question) && <form onSubmit={send} className="space-y-2">
          <Textarea aria-label={t('Din besked', 'Your message')} aria-describedby="owner-preview-data" disabled={busy} maxLength={onboarding ? 400 : 1600} rows={2} value={text} onChange={(event) => setText(event.target.value)} />
          <div className="flex flex-wrap gap-2">
            {onboarding && voiceSupported && (
              <select aria-label={t('Sprog til diktering', 'Dictation language')} className="input w-auto" value={dictationLanguage} disabled={listening} onChange={(event) => setDictationLanguage(event.target.value)}>
                <option value="da-DK">Dansk</option><option value="en-GB">English</option>
              </select>
            )}
            {voiceSupported && (
              <button type="button" className={buttonClass('secondary')} disabled={busy} onClick={toggleMic} aria-pressed={listening}>
                <Mic size={16} aria-hidden /> {listening ? t('Stop optagelse', 'Stop dictation') : t('Indtal svar', 'Dictate reply')}
              </button>
            )}
            <button className={buttonClass('primary')} disabled={!text.trim() || busy || listening}>{t('Send', 'Send')}</button>
          </div>
          <p id="owner-preview-data" className="text-xs text-[var(--text-secondary)]">
            {onboarding ? t('Dine svar gemmes i din vidensbase, når du bekræfter.', 'Your answers are saved to your Knowledge Base when you confirm.') : t('Brug eksempeldata. Teksten behandles af en AI-tjeneste. Udkastet gælder kun denne samtale.', 'Use sample information. An AI service processes the text. The draft is for this conversation only.')}
          </p>
          {!onboarding && error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
        </form>}
      </div>
    </Card>
  );
}
