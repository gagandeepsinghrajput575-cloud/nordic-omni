'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { CallPanel } from '@/components/call/CallPanel';
import { Card } from '@/components/ui/core';
import { buttonClass, Textarea } from '@/components/ui/form';
import { prospectSetupQuestions } from '@/lib/showcase/prospect-setup';

export function ProspectReceptionistPreview({ slug, language }: { slug: string; language: 'da' | 'en' }) {
  const isDanish = language === 'da';
  const t = (da: string, en: string) => isDanish ? da : en;
  const [answers, setAnswers] = useState<string[]>([]);
  const [value, setValue] = useState('');
  const [started, setStarted] = useState(false);
  const key = `showcase-receptionist:${slug}`;
  const question = prospectSetupQuestions[answers.length];

  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null');
      if (Array.isArray(saved) && saved.length > 0 && saved.length <= prospectSetupQuestions.length &&
          saved.every((answer) => typeof answer === 'string' && answer.trim() && answer.length <= 400)) {
        setAnswers(saved);
        setStarted(true);
      }
    } catch {
      // The rehearsal works without browser storage.
    }
  }, [key]);

  function save(next: string[]) {
    setAnswers(next);
    try { sessionStorage.setItem(key, JSON.stringify(next)); } catch { /* Optional storage. */ }
  }

  function next(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!question || !value.trim()) return;
    save([...answers, value.trim()]);
    setValue('');
  }

  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div>
        <h2 className="font-semibold">{t('Prøv din AI-receptionist', 'Try your AI receptionist')}</h2>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          {t('Svar på tre spørgsmål, og prøv derefter et opkald. Brug eksempeloplysninger.', 'Answer three questions, then try a call. Use sample information.')}
        </p>
      </div>
      {!started ? (
        <button className={`${buttonClass('primary')} min-h-11`} onClick={() => setStarted(true)}>
          {t('Start hurtig opsætning', 'Start quick setup')}
        </button>
      ) : question ? (
        <form className="space-y-3" onSubmit={next}>
          <label htmlFor="prospect-test-answer" className="block text-sm font-medium">
            {question[isDanish ? 0 : 1]}
          </label>
          <Textarea id="prospect-test-answer" maxLength={400} value={value} onChange={(event) => setValue(event.target.value)} />
          <button className={`${buttonClass('primary')} min-h-11`} disabled={!value.trim()}>
            {t('Fortsæt', 'Continue')}
          </button>
        </form>
      ) : (
        <>
          <CallPanel tenantSlug={slug} contactName={t('Testopkald', 'Test call')} isDanish={isDanish} prospectAnswers={answers} />
          <button className={`${buttonClass('secondary')} min-h-11`} onClick={() => save([])}>
            {t('Ret svar', 'Edit answers')}
          </button>
        </>
      )}
    </Card>
  );
}
