'use client';

import { parseDkk } from '@/lib/quotes/parse-dkk';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Pencil, X } from 'lucide-react';
import { buttonClass } from '@/components/ui/form';

interface QuoteInlineEditorProps {
  tenantId: string;
  quoteId: string;
  cvr: string;
  contact: string;
  scope: string;
  terms: string;
  sourceEstimateId: string | null;
  expiresAt: string | null;
  revision: string;
  reviewed: boolean;
  title: string;
  currentTotalIncVatDkk: number;
  vatRate: number;
  isDanish: boolean;
}

/**
 * Lets the contractor manually adjust a draft quote price inline and records
 * the delta into `quote_pricing_lessons` so future AI quotes learn from it.
 */
export function QuoteInlineEditor({
  tenantId,
  quoteId,
  cvr, contact, scope, terms, expiresAt,
  sourceEstimateId,
  revision,
  reviewed,
  title,
  currentTotalIncVatDkk,
  vatRate,
  isDanish,
}: QuoteInlineEditorProps) {
  const router = useRouter();
  const t = (da: string, en: string) => (isDanish ? da : en);
  const [editingRevision, setEditingRevision] = useState(revision);
  const [editing, setEditing] = useState(false);
  const [priceInput, setPriceInput] = useState(Number.isFinite(currentTotalIncVatDkk) && currentTotalIncVatDkk > 0 ? String(currentTotalIncVatDkk).replace('.', isDanish ? ',' : '.') : '');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const nextTotal = parseDkk(priceInput);
    if (!Number.isFinite(nextTotal) || nextTotal <= 0) {
      setFeedback(t('Angiv en gyldig pris, fx 12.500,50', 'Enter a valid price, e.g. 12,500.50'));
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const safeVat = vatRate >= 0 && vatRate <= 0.5 ? vatRate : 0.25;
      const nextBaseExVat = Math.round((nextTotal / (1 + safeVat)) * 100) / 100;

      const updateRes = await fetch('/api/quotes/offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update',
          title: String(fields.get('title')).trim(),
          scopeSummary: String(fields.get('scope')).trim(),
          cvrNumber: String(fields.get('cvr')).trim(),
          contractorContact: String(fields.get('contact')).trim(),
          paymentTerms: String(fields.get('terms')).trim(),
          ...(fields.get('clearExpiry') ? { expiresAt: null } : {}),
          expectedUpdatedAt: editingRevision,
          tenantId,
          quoteId,
          baseExVatDkk: nextBaseExVat,
          totalIncVatDkk: Math.round(nextTotal * 100) / 100,
        }),
      });
      if (!updateRes.ok) {
        const err = (await updateRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || t('Kunne ikke opdatere prisen', 'Could not update price'));
      }

      const result = await updateRes.json();
      if (result.quote?.id !== quoteId || Math.round(Number(result.quote.total_inc_vat_dkk) * 100) !== Math.round(nextTotal * 100)) {
        throw new Error(t('Prisen blev ikke bekræftet. Genindlæs tilbuddet.', 'Price update unconfirmed. Reload this quote.'));
      }
      let learned = false;
      const deltaIncVat = nextTotal - currentTotalIncVatDkk;
      if (sourceEstimateId && Math.abs(deltaIncVat) >= 0.01) {
        const deltaExVat = Math.round(deltaIncVat * 100 / (1 + safeVat)) / 100;
        const cleanReason = reason.trim();
        const lesson = await fetch(`/api/tenants/${tenantId}/quote-lessons`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mistakeSummary: !isDanish ? `Manual price correction for "${title}" (${currentTotalIncVatDkk} → ${nextTotal} DKK incl. VAT)` : `Manuel prisrettelse på "${title}" (${currentTotalIncVatDkk.toLocaleString('da-DK')} → ${nextTotal.toLocaleString('da-DK')} kr. inkl. moms)`,
            correctionRule: !isDanish
              ? `Owner adjustment for "${title}" was ${deltaExVat} DKK excl. VAT.${cleanReason ? ' Reason: ' + cleanReason : ''}`
              : cleanReason
              ? `Justér lignende tilbud ud fra ejerens rettelse: ${cleanReason} (${deltaExVat >= 0 ? '+' : ''}${deltaExVat} kr. ex moms)`
              : `Ejer justerede "${title}" med ${deltaExVat >= 0 ? '+' : ''}${deltaExVat} kr. ex moms`,
            sourceEstimateId,
            adjustmentPct: 0,
            fixedAdderExVatDkk: deltaExVat,
          }),
        }).catch(() => null);
        learned = Boolean(lesson?.ok);
      }

      setReason('');
      setEditing(false);
      setFeedback(learned ? t('Pris og prisregel gemt', 'Price and pricing rule saved') : t('Pris gemt uden ny prisregel', 'Price saved without a new pricing rule'));
      router.refresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : t('Fejl ved gem', 'Save error'));
    } finally {
      setSaving(false);
    }
  }

  async function transition(action: 'review' | 'publish') {
    if (saving) return;
    setSaving(true);
    try {
      const response = await fetch('/api/quotes/offers', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, tenantId, quoteId, expectedUpdatedAt: revision }),
      });
      if (!response.ok) {
        const result = await response.json();
        setFeedback(result.error || t('Handlingen mislykkedes', 'Action failed'));
        return;
      }
      setFeedback(null);
      router.refresh();
    } catch {
      setFeedback(t('Genindlæs og gennemgå tilbuddet igen.', 'Refresh and review the draft again.'));
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => {
            setReason('');
            setEditingRevision(revision);
            setPriceInput(Number.isFinite(currentTotalIncVatDkk) && currentTotalIncVatDkk > 0 ? String(currentTotalIncVatDkk).replace('.', isDanish ? ',' : '.') : '');
            setFeedback(null);
            setEditing(true);
          }}
          className={buttonClass('ghost', 'sm')}
        >
          <Pencil size={11} aria-hidden />
          {t('Ret pris og oplysninger', 'Edit price and details')}
        </button>
        {reviewed ? (
          <button type="button" disabled={saving} className={buttonClass('primary', 'sm')} onClick={() => void transition('publish')}>
            {t('Offentliggør uden at sende', 'Publish without sending')}
          </button>
        ) : (
          <button type="button" disabled={saving} className={buttonClass('secondary', 'sm')} onClick={() => void transition('review')}>
            {t('Markér som gennemgået', 'Mark as reviewed')}
          </button>
        )}
        {feedback ? (
          <span role="status" className="text-[11px] font-medium text-[var(--text-secondary)]">{feedback}</span>
        ) : null}
      </div>
    );
  }

  return (
    <form aria-label={t('Rediger tilbud', 'Edit quote') + ' · ' + title} data-quote-id={quoteId} onSubmit={(e) => void save(e)} className="mt-2 space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--panel)] p-3">
      <strong>{t('Rediger tilbud', 'Edit quote')} · {title}</strong>
      {expiresAt && new Date(expiresAt).getTime() <= Date.now() && (
        <label className="flex gap-2"><input type="checkbox" name="clearExpiry" />
          {t('Fjern udløbet frist og brug 30 dage fra offentliggørelse', 'Reset expired deadline to 30 days from publication')}
        </label>
      )}
      <label>{t('Titel', 'Title')}<input name="title" className="input w-full" defaultValue={title} required minLength={2} maxLength={200} /></label>
      <label>{t('Beskrivelse', 'Scope')}<textarea name="scope" className="input w-full" defaultValue={scope} required minLength={2} maxLength={4000} /></label>
      <label>CVR<input name="cvr" className="input w-full" defaultValue={cvr} maxLength={32} /></label>
      <label>{t('Firmaets e-mail · telefon · adresse', 'Business email · phone · address')}<input name="contact" className="input w-full" defaultValue={contact} maxLength={300} /></label>
      <label>{t('Betalingsvilkår', 'Payment terms')}<input name="terms" className="input w-full" defaultValue={terms} maxLength={400} /></label>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="space-y-1 text-[11px] text-[var(--text-secondary)]">
          <span>{t('Ny pris inkl. moms (kr.)', 'New total incl. VAT (DKK)')}</span>
          <input
            type="text"
            inputMode="decimal"
            required
            name="editedTotalIncVat"
            value={priceInput}
            onChange={(e) => setPriceInput(e.target.value)}
            className="input !min-h-[36px] text-xs"
          />
        </label>
        {sourceEstimateId && <label className="space-y-1 text-[11px] text-[var(--text-secondary)]">
          <span>{t('Note til AI (valgfrit)', 'Note for AI learning (optional)')}</span>
          <input
            type="text"
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('F.eks. ekstra stillads / materialetillæg', 'e.g. extra scaffolding / materials')}
            className="input !min-h-[36px] text-xs"
          />
        </label>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={saving} className={buttonClass('primary', 'sm')}>
          <Check size={11} aria-hidden />
          {saving ? t('Gemmer…', 'Saving…') : t('Gem ændringer', 'Save changes')}
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          className={buttonClass('ghost', 'sm')}
        >
          <X size={11} aria-hidden />
          {t('Annuller', 'Cancel')}
        </button>
      </div>
      {feedback ? <p role="alert" className="text-[11px] text-[var(--danger)]">{feedback}</p> : null}
    </form>
  );
}
