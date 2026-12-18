'use client';

import { formatDateTime } from '@/lib/i18n/format';
import React, { use, useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { Badge, Card, CardHeader } from '@/components/ui/core';
import { FormAlert, buttonClass } from '@/components/ui/form';

interface ComplaintBody {
  name: string;
  url: string;
  feeDkk: number;
  scopeSummaryDa: string;
  scopeSummaryEn: string;
}

interface OfferLineItem {
  title?: string;
  label?: string;
  quantity?: number;
  unit?: string;
  unitPriceIncVatDkk?: number;
  lineTotalIncVatDkk?: number;
}

interface PublicOfferData {
  id: string;
  tenant_id: string;
  contact_id: string;
  version_number: number;
  quote_kind: 'reviewed_estimate' | 'formal_offer';
  status: 'draft' | 'published' | 'accepted' | 'withdrawn' | 'superseded' | 'expired';
  trade_category: 'construction' | 'technical_installation';
  title: string;
  scope_summary: string;
  contractor_name: string;
  cvr_number: string;
  contractor_contact: string;
  payment_terms: string;
  personalized_pricing_disclosed: boolean;
  base_ex_vat_dkk: number;
  vat_rate: number;
  total_inc_vat_dkk: number;
  line_items_json: OfferLineItem[];
  published_at: string | null;
  expires_at: string | null;
  accepted_at: string | null;
  accepted_cta_label: string | null;
  early_start_requested: boolean;
  early_start_acknowledged: boolean;
  withdrawal_status: 'none' | 'active' | 'withdrawn' | 'lost_on_completion';
  withdrawn_at: string | null;
  completed_at: string | null;
  accepted_artifact_sha256: string | null;
  receipt_acknowledged_at: string | null;
  contact_name: string | null;
}

interface OfferResponse {
  ok: boolean;
  offer: PublicOfferData;
  isExpired?: boolean;
  trader?: {
    address: string | null;
    email: string;
    phone: string;
  };
  acceptCtaLabel: string;
  complaintBodies: ComplaintBody[];
  withdrawal: {
    noticeDa: string;
    modelFormDa: string;
  };
}

const dkk = (value: number) =>
  value.toLocaleString('da-DK', { maximumFractionDigits: 2 });

export default function PublicFormalOfferPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<OfferResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [earlyStartRequested, setEarlyStartRequested] = useState(false);
  const [earlyStartAcknowledged, setEarlyStartAcknowledged] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    null,
  );

  const loadOffer = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/quotes/offers/${token}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Ugyldigt eller udløbet tilbudslink');
      }
      setData(json as OfferResponse);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Kunne ikke hente tilbud');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadOffer();
  }, [loadOffer]);

  async function acknowledgeReceipt(sha256: string) {
    setSubmitting(true);
    try {
      const response = await fetch(`/api/quotes/offers/${token}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'acknowledge_receipt', sha256 }),
      });
      if (!response.ok) throw new Error();
      await loadOffer();
    } catch {
      setActionMsg({ tone: 'error', text: 'Modtagelsen kunne ikke registreres. Prøv igen.' });
    } finally {
      setSubmitting(false);
    }
  }

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    if (earlyStartRequested && !earlyStartAcknowledged) {
      setActionMsg({
        tone: 'error',
        text: 'Hvis du ønsker straks-opstart inden 14-dages fristen, skal du også bekræfte vilkåret om forholdsmæssig betaling og bortfald ved fuld udførelse.',
      });
      return;
    }

    setSubmitting(true);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/quotes/offers/${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'accept',
          ctaLabel: data.acceptCtaLabel,
          expectedVersionNumber: data.offer.version_number,
          expectedTotalIncVatDkk: data.offer.total_inc_vat_dkk,
          earlyStartRequested,
          earlyStartAcknowledged,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Kunne ikke godkende tilbud');
      }
      setActionMsg({
        tone: 'success',
        text: 'Tilbuddet er nu godkendt. Din varige aftalebekræftelse er klar til download nedenfor.',
      });
      if (typeof json.receiptUrl === 'string' && json.receiptUrl.startsWith('/offer/')) {
        window.location.replace(json.receiptUrl);
        return;
      }
      await loadOffer();
    } catch (err: unknown) {
      setActionMsg({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Fejl ved godkendelse',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async () => {
    setSubmitting(true);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/quotes/offers/${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'withdraw' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Kunne ikke registrere fortrydelse');
      }
      setActionMsg({
        tone: 'success',
        text: 'Din rettidige fortrydelse er registreret i henhold til forbrugeraftaleloven.',
      });
      await loadOffer();
    } catch (err: unknown) {
      setActionMsg({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Fejl ved fortrydelse',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <main className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-[var(--muted)]">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Henter formelt tilbud…</span>
        </div>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-6">
        <Card className="max-w-md w-full p-6 text-center space-y-3">
          <AlertCircle className="h-10 w-10 mx-auto text-[var(--muted)]" />
          <h1 className="text-lg font-semibold">Tilbuddet er ikke tilgængeligt</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {error || 'Linket er ugyldigt eller udløbet. Kontakt venligst håndværkeren.'}
          </p>
        </Card>
      </main>
    );
  }

  const { offer, acceptCtaLabel, complaintBodies, withdrawal } = data;
  const isAccepted = offer.status === 'accepted';
  const isWithdrawn = offer.status === 'withdrawn' || offer.withdrawal_status === 'withdrawn';
  const isExpired =
    data.isExpired === true ||
    offer.status === 'expired' ||
    Boolean(offer.expires_at && Date.parse(offer.expires_at) <= Date.now());
  const displayStatus = isExpired && offer.status === 'published' ? 'expired' : offer.status;
  const canAccept = offer.status === 'published' && !isExpired;

  return (
    <main className="min-h-screen bg-[var(--bg)] text-[var(--text)] py-8 px-4 sm:px-6">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge tone="neutral">
              Formelt tilbud · Version {offer.version_number}
            </Badge>
            <Badge
              tone={
                isAccepted
                  ? 'success'
                  : isWithdrawn
                    ? 'warning'
                    : displayStatus === 'published'
                      ? 'accent'
                      : 'neutral'
              }
              dot
            >
              {{ published: 'Offentliggjort', draft: 'Kladde', accepted: 'Accepteret', withdrawn: 'Trukket tilbage', expired: 'Udløbet', superseded: 'Erstattet' }[displayStatus]}
            </Badge>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            {offer.title}
          </h1>
          {offer.contact_name ? (
            <p className="text-sm text-[var(--text-secondary)]">
              Til: {offer.contact_name}
            </p>
          ) : null}
        </header>

        {actionMsg ? <FormAlert tone={actionMsg.tone}>{actionMsg.text}</FormAlert> : null}

        {isExpired && !isAccepted ? (
          <FormAlert tone="error">
            Tilbuddet er udløbet og kan ikke længere godkendes. Kontakt venligst håndværkeren for
            at få et opdateret tilbud.
          </FormAlert>
        ) : null}

        {/* § 8 Trader Identity */}
        <Card>
          <CardHeader
            title="Håndværkervirksomhed (Forbrugeraftaleloven § 8)"
            hint="Lovpligtige kontaktoplysninger og CVR-registrering"
            action={<ShieldCheck className="h-4 w-4 text-[var(--muted)]" aria-hidden />}
          />
          <div className="p-5 grid gap-3 sm:grid-cols-2 text-sm">
            <div>
              <span className="block text-xs text-[var(--muted)]">Virksomhed</span>
              <span className="font-medium">{offer.contractor_name}</span>
            </div>
            <div>
              <span className="block text-xs text-[var(--muted)]">CVR-nummer</span>
              <span className="font-medium tabular-nums">
                {offer.cvr_number || 'Ikke oplyst'}
              </span>
            </div>
            <div className="sm:col-span-2">
              <span className="block text-xs text-[var(--muted)]">Fysisk adresse</span>
              <span className="font-medium">
                {data.trader?.address || 'Adresse ikke oplyst'}
              </span>
            </div>
            <div>
              <span className="block text-xs text-[var(--muted)]">E-mail</span>
              <span className="font-medium">{data.trader?.email || 'Ikke oplyst'}</span>
            </div>
            <div>
              <span className="block text-xs text-[var(--muted)]">Telefon</span>
              <span className="font-medium">{data.trader?.phone || 'Ikke oplyst'}</span>
            </div>
          </div>
        </Card>

        {/* Scope & Price */}
        <Card>
          <CardHeader
            title="Opgaveomfang & samlet pris inkl. 25 % moms"
            hint={`Betalingsbetingelser: ${offer.payment_terms}`}
          />
          <div className="p-5 space-y-4">
            <p className="text-sm leading-relaxed text-[var(--text-secondary)] whitespace-pre-wrap">
              {offer.scope_summary}
            </p>

            {Array.isArray(offer.line_items_json) && offer.line_items_json.length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-[var(--line)]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--surface-raised)] text-[var(--muted)]">
                    <tr>
                      <th className="px-3 py-2 font-medium">Post</th>
                      <th className="px-3 py-2 font-medium">Mængde</th>
                      <th className="px-3 py-2 font-medium text-right">Pris inkl. moms</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {offer.line_items_json.map((item, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-2 font-medium">
                          {item.title || item.label || `Linje ${idx + 1}`}
                        </td>
                        <td className="px-3 py-2 tabular-nums text-[var(--text-secondary)]">
                          {item.quantity ?? 1} {item.unit ?? 'stk'}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {typeof item.lineTotalIncVatDkk === 'number'
                            ? `${dkk(item.lineTotalIncVatDkk)} kr.`
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            <div className="surface-raised rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 border border-[var(--line)]">
              <div>
                <span className="block text-xs text-[var(--muted)]">
                  Samlet pris inkl. {Math.round(offer.vat_rate * 100)} % moms
                </span>
                <span className="text-2xl font-semibold tabular-nums">
                  {dkk(offer.total_inc_vat_dkk)} kr.
                </span>
              </div>
              <div className="text-right text-xs text-[var(--text-secondary)]">
                <div>Ekskl. moms: {dkk(offer.base_ex_vat_dkk)} kr.</div>
                <div>Betaling: {offer.payment_terms}</div>
              </div>
            </div>
          </div>
        </Card>

        {/* Durable Confirmation when Accepted or Withdrawn */}
        {(isAccepted || isWithdrawn) && (
          <Card>
            <CardHeader
              title="Varig aftalebekræftelse (frosset version)"
              hint={
                offer.accepted_artifact_sha256
                  ? `SHA-256: ${offer.accepted_artifact_sha256.slice(0, 16)}…`
                  : undefined
              }
              action={<CheckCircle2 className="h-5 w-5 text-[var(--text)]" aria-hidden />}
            />
            <div className="p-5 space-y-4">
              <p className="text-sm text-[var(--text-secondary)]">
                Godkendt den {offer.accepted_at ? formatDateTime(offer.accepted_at, 'da') : '—'} via knappen{' '}
                <strong>{offer.accepted_cta_label || acceptCtaLabel}</strong>.
              </p>
              <div className="flex flex-wrap gap-3">
                <a
                  href={`/api/quotes/offers/${token}?format=pdf`}
                  className={buttonClass('primary', 'md', 'min-h-[44px]')}
                >
                  <Download className="h-4 w-4" />
                  <span>Download bekræftelse (PDF)</span>
                </a>
                <a
                  href={`/api/quotes/offers/${token}?format=html`}
                  className={buttonClass('secondary', 'md', 'min-h-[44px]')}
                >
                  <FileText className="h-4 w-4" />
                  <span>Download bekræftelse (HTML)</span>
                </a>
                {offer.receipt_acknowledged_at ? (
                  <p>Modtagelse bekræftet {formatDateTime(offer.receipt_acknowledged_at, 'da')}</p>
                ) : isAccepted && offer.accepted_artifact_sha256 ? (
                  <button type="button" className={buttonClass('secondary', 'md', 'min-h-[44px]')}
                    disabled={submitting} onClick={() => void acknowledgeReceipt(offer.accepted_artifact_sha256!)}>
                    Jeg har modtaget og gemt aftalebekræftelsen
                  </button>
                ) : null}
                {isAccepted && offer.withdrawal_status === 'active' ? (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleWithdraw()}
                    className={buttonClass('ghost', 'md', 'min-h-[44px]')}
                  >
                    Fortryd aftale
                  </button>
                ) : null}
              </div>
            </div>
          </Card>
        )}

        {/* 14-day Withdrawal Notice & Early Start Election + Acceptance CTA */}
        <Card>
          <CardHeader
            title="Fortrydelsesret (14 dage) & godkendelse"
            hint="Forbrugeraftaleloven §§ 8, 12, 18–19 og bilag 3"
          />
          <div className="p-5 space-y-5">
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {withdrawal.noticeDa}
            </p>

            <details className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4">
              <summary className="cursor-pointer text-xs font-medium text-[var(--text)]">
                Vis standardfortrydelsesformular (Forbrugeraftaleloven bilag 3)
              </summary>
              <pre className="mt-3 whitespace-pre-wrap text-[11px] leading-relaxed text-[var(--text-secondary)] font-mono">
                {withdrawal.modelFormDa}
              </pre>
            </details>

            {canAccept ? (
              <form onSubmit={handleAccept} className="space-y-4 border-t border-[var(--line)] pt-5">
                <div className="space-y-3">
                  <label className="flex items-start gap-3 rounded-xl border border-[var(--border-control)] p-3.5 cursor-pointer min-h-[44px]">
                    <input
                      type="checkbox"
                      checked={earlyStartRequested}
                      onChange={(e) => setEarlyStartRequested(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0"
                    />
                    <span className="text-xs leading-5 text-[var(--text-secondary)]">
                      <strong className="block text-[var(--text)]">
                        Valgfrit: Anmodning om tidlig opstart inden fortrydelsesfristens udløb
                      </strong>
                      Jeg anmoder udtrykkeligt om, at arbejdet påbegyndes inden udløbet af 14-dages fortrydelsesfristen.
                    </span>
                  </label>

                  <label className="flex items-start gap-3 rounded-xl border border-[var(--border-control)] p-3.5 cursor-pointer min-h-[44px]">
                    <input
                      type="checkbox"
                      checked={earlyStartAcknowledged}
                      onChange={(e) => setEarlyStartAcknowledged(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0"
                    />
                    <span className="text-xs leading-5 text-[var(--text-secondary)]">
                      <strong className="block text-[var(--text)]">
                        Anerkendelse ved tidlig opstart
                      </strong>
                      Jeg anerkender, at fortrydelsesretten bortfalder ved fuld udførelse af opgaven, og at jeg ved fortrydelse efter påbegyndelse skal betale et forholdsmæssigt beløb for allerede udført arbejde.
                    </span>
                  </label>
                </div>

                {/* § 8 disclosures adjacent to CTA */}
                <div className="rounded-xl bg-[var(--surface-raised)] border border-[var(--line)] p-4 text-xs space-y-1.5 text-[var(--text-secondary)]">
                  <div>
                    <strong className="text-[var(--text)]">Samlet beløb med betalingspligt:</strong>{' '}
                    {dkk(offer.total_inc_vat_dkk)} kr. inkl. 25 % moms
                  </div>
                  <div>
                    <strong className="text-[var(--text)]">Betalingsbetingelser:</strong>{' '}
                    {offer.payment_terms}
                  </div>
                  <div>
                    <strong className="text-[var(--text)]">Udbyder:</strong>{' '}
                    {offer.contractor_name} (CVR {offer.cvr_number || '—'})
                  </div>
                  {offer.personalized_pricing_disclosed ? (
                    <div>
                      <strong className="text-[var(--text)]">Personligt tilpasset pris (§ 8):</strong>{' '}
                      Den samlede pris er tilpasset konkret til din opgave på baggrund af automatiseret databehandling og efterfølgende håndværkergennemgang.
                    </div>
                  ) : null}
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className={buttonClass('primary', 'md', 'w-full min-h-[48px] text-sm font-semibold')}
                >
                  {submitting ? 'Registrerer godkendelse…' : acceptCtaLabel}
                </button>
              </form>
            ) : null}
          </div>
        </Card>

        {/* Complaint Boards */}
        <Card>
          <CardHeader
            title="Klageadgang (gældende brancheankenævn)"
            hint="Aktive klageinstanser jf. dansk forbrugerret"
          />
          <ul className="divide-y divide-[var(--line)]">
            {complaintBodies.map((body) => (
              <li key={body.name} className="p-5 flex flex-wrap items-start justify-between gap-3 text-xs">
                <div className="space-y-1 max-w-xl">
                  <p className="font-semibold text-[var(--text)]">{body.name}</p>
                  <p className="text-[var(--text-secondary)] leading-relaxed">{body.scopeSummaryDa}</p>
                </div>
                <a
                  href={body.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonClass('secondary', 'sm', 'min-h-[44px]')}
                >
                  <span>Besøg</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </main>
  );
}
