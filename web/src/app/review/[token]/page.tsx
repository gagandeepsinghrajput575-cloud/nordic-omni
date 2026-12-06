'use client';

import React, { useState, useEffect, use } from 'react';
import {
  Star,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Send,
  Loader2,
  ShieldCheck,
  Info,
  BellOff,
  Copy,
  Check,
} from 'lucide-react';

interface ReviewDisclosures {
  contractorName: string;
  sender: string;
  purpose: string;
  publicationLocation: string;
  publicCustomerDetails: string;
  verificationDistinction: string;
  incentivePolicy: string;
}

interface TenantReviewInfo {
  businessName: string;
  ownerName: string;
  customerName: string;
  jobId: string;
  jobTitle: string;
  completedAt: string | null;
  googleReviewUrl: string | null;
  disclosures: ReviewDisclosures;
}

interface NeutralSubmitResult {
  status: 'submitted_neutral';
  message: string;
  googleUrl: string | null;
  verification?: {
    isVerifiedExperience: boolean;
    verificationMethod: string;
    googleReviewIndependent: boolean;
  };
}

export default function NeutralReviewPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);

  const [loading, setLoading] = useState(true);
  const [info, setInfo] = useState<TenantReviewInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [feedback, setFeedback] = useState<string>('');
  const [projectUpdatesOptIn, setProjectUpdatesOptIn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<NeutralSubmitResult | null>(null);
  const [optingOut, setOptingOut] = useState(false);
  const [optedOutDone, setOptedOutDone] = useState(false);
  const [copiedForGoogle, setCopiedForGoogle] = useState(false);

  useEffect(() => {
    async function fetchInfo() {
      try {
        const res = await fetch(`/api/review/${token}`);
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || 'Ugyldigt eller udløbet anmeldelseslink');
        }
        setInfo(data);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Kunne ikke hente information');
      } finally {
        setLoading(false);
      }
    }
    fetchInfo();
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rating < 1 || rating > 5) return;

    setSubmitting(true);
    try {
      const res = await fetch(`/api/review/${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rating,
          feedbackText: projectUpdatesOptIn
            ? `${feedback.trim()}${feedback.trim() ? '\n\n' : ''}[Valgfrit samtykke: Kunden ønsker lejlighedsvise opdateringer med nye færdige projekter til inspiration.]`
            : feedback,
          platform: 'web',
        }),
      });

      const data = (await res.json()) as NeutralSubmitResult;
      if (!res.ok) throw new Error((data as unknown as { error?: string }).error || 'Fejl ved indsendelse');

      if (feedback.trim()) {
        try {
          await navigator.clipboard.writeText(feedback.trim());
          setCopiedForGoogle(true);
        } catch {
          setCopiedForGoogle(false);
        }
      }

      setResult(data);

      if (data.googleUrl) {
        window.open(data.googleUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Kunne ikke indsende anmeldelse');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOptOut = async () => {
    setOptingOut(true);
    try {
      const res = await fetch('/api/consent/opt-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          purpose: 'review_invite',
          channel: 'web',
          reason: 'customer_review_opt_out',
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || 'Kunne ikke registrere framelding');
      }
      setOptedOutDone(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Kunne ikke registrere framelding');
    } finally {
      setOptingOut(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 text-slate-400">
        <Loader2 className="w-8 h-8 animate-spin text-slate-300" />
      </div>
    );
  }

  if (optedOutDone) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center">
          <BellOff className="w-12 h-12 text-slate-300 mx-auto mb-4" />
          <h1 className="text-xl font-semibold mb-2">Du er frameldt anmeldelsesinvitationer</h1>
          <p className="text-sm text-slate-400">
            Vi har registreret din framelding for denne virksomhed, og du vil ikke modtage flere anmeldelsesinvitationer herfra.
          </p>
        </div>
      </div>
    );
  }

  if (error || !info) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center">
          <AlertCircle className="w-12 h-12 text-amber-400 mx-auto mb-4" />
          <h1 className="text-xl font-semibold mb-2">Anmeldelseslink kan ikke bruges</h1>
          <p className="text-sm text-slate-400">
            {error || 'Linket er ikke længere gyldigt. Kontakt venligst virksomheden.'}
          </p>
        </div>
      </div>
    );
  }

  if (result) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-lg w-full bg-slate-900 border border-slate-800 rounded-3xl p-8 text-center shadow-2xl space-y-5">
          <CheckCircle2 className="w-14 h-14 text-emerald-400 mx-auto" />
          <div>
            <h1 className="text-2xl font-bold mb-2">
              {result.googleUrl ? 'Tak! Sender dig videre til Google…' : 'Tak for din ærlige anmeldelse'}
            </h1>
            <p className="text-slate-300 text-sm leading-relaxed">
              {result.googleUrl && copiedForGoogle
                ? 'Din tekst er allerede kopieret! På Google skal du bare vælge stjerner og trykke Indsæt.'
                : result.message}
            </p>
          </div>

          <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 text-left text-xs text-slate-400 space-y-2">
            <div className="flex items-center gap-2 text-slate-200 font-medium">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Verificeret kundeoplevelse (afsluttet opgave)</span>
            </div>
            <p>{info.disclosures.verificationDistinction}</p>
            <p>{info.disclosures.incentivePolicy}</p>
          </div>

          {result.googleUrl ? (
            <div className="pt-2 space-y-3">
              <p className="text-xs text-slate-400">
                Ønsker du også at dele din oplevelse offentligt på Google? Det er helt frivilligt og åbner i en ny fane.
              </p>
              {feedback.trim() ? (
                <div className="space-y-3">
                  <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-left text-xs text-slate-300 line-clamp-3">
                    {feedback.trim()}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(feedback.trim());
                        setCopiedForGoogle(true);
                      } catch {
                        setCopiedForGoogle(false);
                      }
                      if (result.googleUrl) {
                        window.open(result.googleUrl, '_blank', 'noopener,noreferrer');
                      }
                    }}
                    className="inline-flex items-center justify-center gap-2 w-full min-h-[48px] py-3.5 px-4 rounded-xl bg-slate-100 hover:bg-white text-slate-950 font-medium text-sm transition-all"
                  >
                    {copiedForGoogle ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span>Tekst kopieret — åbn Google igen</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4 shrink-0" />
                        <span>Kopiér din tekst &amp; åbn Google Anmeldelser</span>
                      </>
                    )}
                    <ExternalLink className="w-4 h-4 shrink-0" />
                  </button>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {copiedForGoogle
                      ? 'Din tekst er kopieret! Vælg blot stjerner på Google, tryk i tekstfeltet og vælg Indsæt.'
                      : '1. Klik på knappen — din tekst kopieres automatisk. 2. På Google skal du blot trykke Indsæt i tekstfeltet.'}
                  </p>
                </div>
              ) : (
                <a
                  href={result.googleUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 w-full min-h-[48px] py-3.5 px-4 rounded-xl bg-slate-100 hover:bg-white text-slate-950 font-medium text-sm transition-all"
                >
                  <span>Gå til Google Anmeldelser (valgfrit)</span>
                  <ExternalLink className="w-4 h-4" />
                </a>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-400 pt-2">
              Virksomheden har ikke konfigureret et eksternt Google-anmeldelseslink. Din vurdering er gemt direkte hos {info.businessName}.
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 py-10 px-4 flex items-center justify-center">
      <div className="max-w-lg w-full bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="text-center">
          <div className="inline-flex p-3 rounded-2xl bg-slate-800 text-amber-400 mb-3 border border-slate-700">
            <Star className="w-7 h-7 fill-amber-400" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">
            Hvordan var vores arbejde &amp; kommunikation?
          </h1>
          <p className="text-sm text-slate-300 mt-2 leading-relaxed">
            {info.customerName ? `Hej ${info.customerName} — ` : ''}tusind tak fordi du valgte {info.businessName} til {info.jobTitle}. Vi vil sætte kæmpe pris på en ærlig anmeldelse: var arbejdet i orden, og var vores kommunikation på plads?
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="flex flex-col items-center justify-center py-2">
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => {
                const filled = (hoverRating || rating) >= star;
                return (
                  <button
                    key={star}
                    type="button"
                    onMouseEnter={() => setHoverRating(star)}
                    onMouseLeave={() => setHoverRating(0)}
                    onClick={() => setRating(star)}
                    className="p-1.5 focus:outline-none transition-transform hover:scale-110"
                    aria-label={`${star} stjerner`}
                  >
                    <Star
                      className={`w-9 h-9 ${
                        filled ? 'text-amber-400 fill-amber-400' : 'text-slate-700'
                      } transition-colors`}
                    />
                  </button>
                );
              })}
            </div>
            <span className="text-xs font-medium text-slate-400 mt-2">
              {rating} ud af 5 stjerner
            </span>
          </div>

          <div>
            <label
              htmlFor="review-feedback"
              className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-2"
            >
              Skriv et par ord om din oplevelse (valgfrit)
            </label>
            <textarea
              id="review-feedback"
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              placeholder="Beskriv kort din oplevelse med arbejdets kvalitet, kommunikation og tidsplan..."
              className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3.5 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-slate-500 resize-none h-28"
            />
          </div>

          <label className="flex items-start gap-3 rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 text-left cursor-pointer hover:border-slate-700 transition-colors">
            <input
              type="checkbox"
              checked={projectUpdatesOptIn}
              onChange={(e) => setProjectUpdatesOptIn(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-slate-900"
            />
            <span className="text-xs leading-relaxed text-slate-300">
              <span className="font-medium text-slate-200">Helt frivilligt:</span> Når vi lægger nye færdige projekter og billeder op på vores hjemmeside, må vi så lejlighedsvis sende dig et par eksempler til inspiration? Du kan altid framelde dig igen.
            </span>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 px-4 rounded-xl font-medium text-sm flex items-center justify-center gap-2 bg-slate-100 hover:bg-white text-slate-950 transition-all disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Indsender...</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>Indsend tilbagemelding</span>
              </>
            )}
          </button>

          {info.googleReviewUrl ? (
            <div className="text-center">
              <a
                href={info.googleReviewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 text-xs text-slate-300 hover:text-slate-100 underline underline-offset-4"
              >
                <span>Gå direkte til Google Anmeldelser (valgfrit)</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          ) : null}
        </form>

        {/* VAL-REVIEW-003: Mandatory transparency & verification disclosures */}
        <div className="rounded-2xl bg-slate-950 border border-slate-800 p-4 text-xs text-slate-400 space-y-2 leading-relaxed">
          <div className="flex items-center gap-2 text-slate-200 font-semibold">
            <Info className="w-4 h-4 text-slate-300 shrink-0" />
            <span>Oplysninger om denne anmeldelsesinvitation</span>
          </div>
          <p>
            <strong className="text-slate-200">Håndværker &amp; afsender:</strong> {info.disclosures.contractorName} — sendt af {info.disclosures.sender}.
          </p>
          <p>
            <strong className="text-slate-200">Formål:</strong> {info.disclosures.purpose}.
          </p>
          <p>
            <strong className="text-slate-200">Hvor vises feedback &amp; kundeoplysninger:</strong> {info.disclosures.publicationLocation} {info.disclosures.publicCustomerDetails}
          </p>
          <p>
            <strong className="text-slate-200">Verificering:</strong> {info.disclosures.verificationDistinction}
          </p>
          <p>
            <strong className="text-slate-200">Ingen incitamenter:</strong> {info.disclosures.incentivePolicy}
          </p>
        </div>

        {/* VAL-REVIEW-004: Immediate purpose-specific review opt-out */}
        <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
          <span>Ønsker du ikke flere anmeldelsesinvitationer?</span>
          <button
            type="button"
            disabled={optingOut}
            onClick={handleOptOut}
            className="text-slate-300 hover:text-slate-100 underline underline-offset-4 disabled:opacity-50"
          >
            {optingOut ? 'Framelder...' : 'Frameld invitationer'}
          </button>
        </div>
      </div>
    </div>
  );
}
