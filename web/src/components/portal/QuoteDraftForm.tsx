'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { buttonClass } from '@/components/ui/form';
import { isRealTraderAddress } from '@/lib/quotes/offer-integrity';
import { parseDkk } from '@/lib/quotes/parse-dkk';

export function QuoteDraftForm({ tenantId, contactId, isDanish, initialScope = '', estimates = [], photoIds: photoIdsProp, onSaved }: {
  tenantId: string;
  contactId: string;
  isDanish: boolean;
  initialScope?: string;
  estimates?: { id: string; project_type: string; scope_details: string }[];
  photoIds?: string[];
  onSaved?: () => void;
}) {
  const router = useRouter();
  const retry = useRef<{ payload: string; key: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [photoInspections, setPhotoInspections] = useState<
    { id: string; fileName: string; summary: string }[]
  >([]);
  const t = (da: string, en: string) => isDanish ? da : en;
  const photoIds = Array.from(new Set([
    ...(photoIdsProp ?? []),
    ...photoInspections.map((item) => item.id),
  ].filter((id) => typeof id === 'string' && id.trim().length > 0))).slice(0, 5);

  // Read the stored photo inspections that can inform this contact's quote.
  // Reuses the existing offers endpoint; nothing new is exposed.
  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ contactId });
    if (tenantId) params.set('tenantId', tenantId);
    fetch(`/api/quotes/offers?${params.toString()}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { photoInspections?: { id: string; fileName: string; summary: string }[] } | null) => {
        if (cancelled || !Array.isArray(data?.photoInspections)) return;
        setPhotoInspections(
          data.photoInspections
            .filter((item) => item && typeof item.fileName === 'string' && typeof item.summary === 'string')
            .slice(0, 5),
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [contactId, tenantId]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const total = parseDkk(String(data.get('amount')));
    const title = String(data.get('title')).trim();
    const scopeSummary = String(data.get('scope')).trim();
    if (!(total > 0) || title.length < 2 || scopeSummary.length < 2) {
      setMessage(t('Angiv titel, beskrivelse og pris, fx 12.500,50.', 'Enter a title, scope and price, e.g. 12,500.50.'));
      return;
    }
    const address = String(data.get('address')).trim();
    const contact = ['email', 'phone', 'address'].map(key => String(data.get(key)).trim()).filter(Boolean);
    if ((address && !isRealTraderAddress(address)) || contact.some(part => part.includes('·')) ||
        (contact.length && contact.length !== 3)) {
      setMessage(t('Udfyld e-mail, telefon og adresse med husnummer og postnummer.', 'Provide email, phone and a street address with house number and postcode.'));
      return;
    }
    const draft = {
      sourceEstimateId: data.get('estimate') || undefined,
      contractorContact: contact.join(' · ') || undefined, cvrNumber: String(data.get('cvr')).trim(),
      tradeCategory: String(data.get('trade')),
      action: 'create', tenantId, contactId, quoteKind: 'formal_offer', title, scopeSummary,
      vatRate: 0.25, baseExVatDkk: Math.round(total * 80) / 100, totalIncVatDkk: total,
      lineItems: [{ title, quantity: 1, unit: 'opgave', unitPriceIncVatDkk: total, lineTotalIncVatDkk: total }],
      ...(photoIds.length > 0 ? { photoIds } : {}),
    };
    setSaving(true);
    setMessage('');
    try {
      const payload = JSON.stringify(draft);
      if (retry.current?.payload !== payload) retry.current = { payload, key: crypto.randomUUID() };
      const post = (body: Record<string, unknown>) => fetch('/api/quotes/offers', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      let response = await post({ ...draft, idempotencyKey: retry.current.key });
      let result = await response.json();
      if (!response.ok && response.status === 400 && photoIds.length > 0 &&
          typeof result?.error === 'string' && result.error.includes('photoIds')) {
        const withoutPhotos: Record<string, unknown> = { ...draft, idempotencyKey: retry.current.key };
        delete withoutPhotos.photoIds;
        response = await post(withoutPhotos);
        result = await response.json();
      }
      if (!response.ok || !result.quote?.id) {
        setMessage(result.error || t('Kunne ikke gemme.', 'Could not save draft.'));
        return;
      }
      retry.current = null;
      form.reset();
      setMessage(t('Kladde gemt. Intet er sendt.', 'Draft saved. Nothing was sent.'));
      if (onSaved) {
        onSaved();
        router.push(`/portal/leads/${contactId}#quote-${result.quote.id}`);
      }
      router.refresh();
    } catch {
      setMessage(t('Gemning ikke bekræftet. Prøv igen.', 'Save unconfirmed. Please retry.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form aria-label={t('Nyt tilbudsudkast', 'New quote draft')} onSubmit={save} className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 text-sm">
      <strong>{t('Nyt tilbudsudkast', 'New quote draft')}</strong>
      {photoInspections.length > 0 && (
        <div className="rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] p-2.5 text-[11.5px]">
          <span className="block text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
            {t('Fotogennemgang brugt i overslaget', 'Photo review used in the estimate')}
          </span>
          <ul className="mt-1.5 space-y-1">
            {photoInspections.map((item) => (
              <li key={item.id} className="flex min-w-0 gap-1.5">
                <span className="shrink-0 font-medium text-[var(--text)]">{item.fileName}</span>
                <span className="truncate text-[var(--text-muted)]" title={item.summary}>· {item.summary}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <fieldset disabled={saving} className="grid gap-3">
        {estimates.length > 0 && (
          <label>{t('Grundlag', 'Based on')}
            <select name="estimate" className="input w-full" onChange={event => {
              const estimate = estimates.find(item => item.id === event.currentTarget.value);
              const form = event.currentTarget.form;
              if (!form) return;
              const title = form.elements.namedItem('title') as HTMLInputElement;
              const scope = form.elements.namedItem('scope') as HTMLTextAreaElement;
              title.value = estimate?.project_type.slice(0, 200) ?? '';
              const amount = form.elements.namedItem('amount') as HTMLInputElement;
              amount.value = '';
              scope.value = (estimate?.scope_details || '').slice(0, 4000);
            }}>
              <option value="">{t('Ny opgave', 'New job')}</option>
              {estimates.map(item => <option key={item.id} value={item.id}>{item.project_type} · {item.scope_details?.slice(0, 55)}</option>)}
            </select>
          </label>
        )}
        <label>{t('Titel', 'Title')}<input className="input w-full" name="title" required minLength={2} maxLength={200} /></label>
        <label>{t('Arbejdsbeskrivelse', 'Scope of work')}<textarea className="input w-full" name="scope" rows={3} required defaultValue={initialScope} minLength={2} maxLength={4000} /></label>
        <label>{t('Pris inkl. 25 % moms (kr.)', 'Total incl. 25% VAT (DKK)')}<input className="input w-full" name="amount" inputMode="decimal" required /></label>
        <label>{t('Fag', 'Trade')}
          <select name="trade" className="input w-full">
            <option value="construction">{t('Byggeri', 'Construction')}</option>
            <option value="technical_installation">{t('Teknisk installation', 'Technical installation')}</option>
          </select>
        </label>
        <details className="space-y-2">
          <summary className="cursor-pointer">{t('Firmaoplysninger til offentliggørelse', 'Business details required for publishing')}</summary>
          <label>CVR<input className="input w-full" name="cvr" pattern="[0-9]{8}" inputMode="numeric" /></label>
          <label>{t('Firmaadresse', 'Business address')}<input className="input w-full" name="address" maxLength={160} /></label>
          <label>Email<input className="input w-full" name="email" type="email" maxLength={100} /></label>
          <label>{t('Telefon', 'Phone')}<input className="input w-full" name="phone" type="tel" maxLength={25} /></label>
        </details>
        <button type="submit" className={buttonClass('primary', 'sm')}>{t('Gem kladde', 'Save draft')}</button>
      </fieldset>
      <p role="status">{message || t('Der sendes ikke noget til kunden.', 'Nothing will be sent to the customer.')}</p>
    </form>
  );
}
