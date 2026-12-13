'use client';

import React, { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardList,
  Image as ImageIcon,
  Loader2,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { Badge, Card } from '@/components/ui/core';
import { FormAlert, buttonClass } from '@/components/ui/form';

interface RecaptureChecklistItem {
  code?: string;
  labelDa: string;
  durationHint?: string;
  requiredOcrHoldSeconds?: number;
}

interface SafetyGateWarning {
  code: string;
  status: string;
  messageDa: string;
  requiredActionDa?: string;
  blocksAutomatedQuoteExecution?: boolean;
  blocksManualStairHaul?: boolean;
}

const DEFAULT_PASS2_GUIDE_BY_FLAG: Record<string, RecaptureChecklistItem> = {
  add_wetroom: {
    code: 'wetroom_drain',
    labelDa: 'Vådrum: Film 15–30 sek. tæt på gulvafløb, dørtrin og samlinger ved væg/gulv.',
    durationHint: '15–30 sek.',
  },
  hidden_moisture_rot: {
    code: 'attic_underside',
    labelDa: 'Tag/loft: Film 15–30 sek. af loftets underside, spær og eventuelle fugtskjolder.',
    durationHint: '15–30 sek.',
  },
  damaged_rafters: {
    code: 'attic_underside',
    labelDa: 'Tagkonstruktion: Film 15–30 sek. langs spær og tagfod.',
    durationHint: '15–30 sek.',
  },
  legacy_wiring: {
    code: 'electrical_panel_ocr',
    labelDa: 'Eltavle: Film 15–30 sek. og hold kameraet helt stille i mindst 3 sekunder på mærkepladen (OCR).',
    durationHint: '15–30 sek. (3 sek. stille OCR)',
    requiredOcrHoldSeconds: 3,
  },
  move_installations: {
    code: 'stairs_to_curb',
    labelDa: 'Adgangsvej: Film 15–30 sek. fra trappe/opgang og ud til fortovskant for adgangsvurdering.',
    durationHint: '15–30 sek.',
  },
};

function UploadContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';

  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<Array<{ url: string; isVideo: boolean; name: string }>>([]);
  const [description, setDescription] = useState('');
  const [uploading, setUploading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [inspectionSummary, setInspectionSummary] = useState<string | null>(null);
  const [recaptureItems, setRecaptureItems] = useState<RecaptureChecklistItem[]>([]);
  const [safetyWarnings, setSafetyWarnings] = useState<SafetyGateWarning[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [priorNote, setPriorNote] = useState('');
  const [projectSize, setProjectSize] = useState('');
  const [finish, setFinish] = useState('');

  useEffect(() => {
    if (!token) return;
    try {
      const fromSession = sessionStorage.getItem(`estimate-context:${token}`);
      if (fromSession) {
        setPriorNote(fromSession);
        return;
      }
    } catch {}
    try {
      const handoffKey = `estimate-context-handoff:${token}`;
      const raw = localStorage.getItem(handoffKey);
      if (raw) {
        localStorage.removeItem(handoffKey);
        const parsed = JSON.parse(raw) as { note?: string; expiresAt?: number };
        if (
          typeof parsed.note === 'string' &&
          parsed.note.trim() &&
          (typeof parsed.expiresAt !== 'number' || parsed.expiresAt > Date.now())
        ) {
          setPriorNote(parsed.note);
          try {
            sessionStorage.setItem(`estimate-context:${token}`, parsed.note);
          } catch {}
        }
      }
    } catch {}
  }, [token]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const selected = Array.from(e.target.files);
    setFiles((prev) => [...prev, ...selected]);

    const newPreviews = selected.map((file) => ({
      url: URL.createObjectURL(file),
      isVideo: file.type.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(file.name),
      name: file.name,
    }));
    setPreviews((prev) => [...prev, ...newPreviews]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      setError('Ugyldigt eller manglende upload-link. Kontakt venligst virksomheden.');
      return;
    }
    if (files.length === 0) {
      setError('Vælg venligst mindst ét billede eller en kort video af projektet.');
      return;
    }

    setUploading(true);
    setError(null);

    try {
      const collectedRecapture: RecaptureChecklistItem[] = [];
      const collectedWarnings: SafetyGateWarning[] = [];

      const trimmedDesc = description.trim();
      const trimmedPrior = priorNote.trim();
      const submittedDescription = trimmedDesc
        ? trimmedPrior && !trimmedDesc.includes(trimmedPrior)
          ? `${trimmedDesc}\n\nFra chat: ${trimmedPrior}`
          : trimmedDesc
        : trimmedPrior;

      for (const file of files) {
        const formData = new FormData();
        formData.append('token', token);
        formData.append('file', file);
        formData.append('description', submittedDescription);
        formData.append('projectSize', projectSize);
        formData.append('finish', finish);

        const res = await fetch('/api/media/upload', {
          method: 'POST',
          body: formData,
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Kunne ikke uploade medie');
        }
        if (data.inspection?.analyzed && data.inspection.inspection?.danish_customer_summary) {
          setInspectionSummary(data.inspection.inspection.danish_customer_summary);
        }

        const apiChecklist =
          data.recaptureChecklist ||
          data.inspection?.recaptureChecklist ||
          data.inspection?.pass2RecaptureChecklist;
        if (Array.isArray(apiChecklist)) {
          for (const item of apiChecklist) {
            if (typeof item === 'string') {
              collectedRecapture.push({ labelDa: item, durationHint: '15–30 sek.' });
            } else if (item && typeof item === 'object' && typeof item.labelDa === 'string') {
              collectedRecapture.push(item as RecaptureChecklistItem);
            }
          }
        } else if (Array.isArray(data.inspection?.inspection?.occluded_risk_flags)) {
          for (const flag of data.inspection.inspection.occluded_risk_flags as string[]) {
            const mapped = DEFAULT_PASS2_GUIDE_BY_FLAG[flag];
            if (mapped) collectedRecapture.push(mapped);
          }
        }

        const apiGates =
          data.safetyGates ||
          data.inspection?.safetyGates ||
          data.inspection?.preliminaryQuote?.safetyGates;
        if (Array.isArray(apiGates)) {
          for (const gate of apiGates as SafetyGateWarning[]) {
            if (gate && gate.messageDa) {
              collectedWarnings.push(gate);
            }
          }
        }
      }

      setRecaptureItems(collectedRecapture);
      setSafetyWarnings(collectedWarnings);
      setSubmitted(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Der opstod en fejl under upload');
    } finally {
      setUploading(false);
    }
  };

  if (!token) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-4">
        <Card className="max-w-md w-full p-6 text-center space-y-3">
          <AlertCircle className="w-10 h-10 text-[var(--muted)] mx-auto" />
          <h1 className="text-xl font-semibold">Ugyldigt upload-link</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Dette upload-link mangler en gyldig adgangsnøgle. Tjek SMS-beskeden fra håndværkeren eller anmod om et nyt link.
          </p>
        </Card>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-4">
        <Card className="max-w-lg w-full p-6 sm:p-8 space-y-5">
          <div className="text-center space-y-2">
            <CheckCircle2 className="w-12 h-12 text-[var(--text)] mx-auto" />
            <h1 className="text-2xl font-bold">Optagelserne er modtaget!</h1>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Mange tak! Vi har modtaget dine billeder/videoer. Vores koordinator og beregner gennemgår materialet og udarbejder et realistisk vejledende overslag inkl. forventet tidsforbrug og forbehold.
            </p>
          </div>

          {inspectionSummary ? (
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4 text-xs text-[var(--text-secondary)]">
              <span className="mb-1 block font-semibold text-[var(--text)]">
                Foreløbig AI-gennemgang:
              </span>
              {inspectionSummary}
            </div>
          ) : null}

          {safetyWarnings.length > 0 ? (
            <div className="rounded-xl border border-[var(--border-control)] bg-[var(--surface-raised)] p-4 space-y-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-[var(--text)]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Sikkerheds- og lovkravsbemærkninger</span>
              </div>
              <ul className="space-y-1.5 text-[var(--text-secondary)]">
                {safetyWarnings.map((w, idx) => (
                  <li key={`${w.code}-${idx}`} className="leading-relaxed">
                    <strong className="text-[var(--text)]">{w.messageDa}</strong>
                    {w.requiredActionDa ? ` — ${w.requiredActionDa}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {recaptureItems.length > 0 ? (
            <div className="rounded-xl border border-[var(--border-control)] bg-[var(--surface-raised)] p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-semibold text-[var(--text)]">
                  <ClipboardList className="h-4 w-4 shrink-0" />
                  <span>Pass 2: Guidet opfølgende optagelse (15–30 sek.)</span>
                </span>
                <Badge tone="warning">Anbefalet</Badge>
              </div>
              <ul className="space-y-2 text-[var(--text-secondary)]">
                {recaptureItems.map((item, idx) => (
                  <li key={`${item.code || idx}`} className="flex items-start gap-2">
                    <span className="font-mono text-[var(--muted)]">{idx + 1}.</span>
                    <span>{item.labelDa}</span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => {
                  setSubmitted(false);
                  setFiles([]);
                  setPreviews([]);
                }}
                className={buttonClass('secondary', 'sm', 'mt-2 w-full min-h-[44px]')}
              >
                Upload opfølgende klip (Pass 2)
              </button>
            </div>
          ) : null}

          <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4 text-xs text-[var(--text-secondary)]">
            <span className="font-semibold text-[var(--text)] block mb-1">Næste skridt:</span>
            Du hører fra os inden for kort tid med et vejledende prisoverslag og forslag til eventuel fysisk besigtigelse.
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] py-8 px-4 flex items-center justify-center">
      <Card className="max-w-lg w-full p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex p-3 rounded-2xl bg-[var(--surface-raised)] text-[var(--text)] border border-[var(--line)]">
            <Camera className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Upload billeder eller video</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Send billeder eller en kort gennemgangsvideo af opgaven, så vi kan vurdere omfang, tidsforbrug og eventuelle skjulte forhold.
          </p>
        </div>

        {priorNote && <section className="rounded-xl border border-[var(--line)] p-4 text-sm">
          <p className="font-semibold">Din seneste chatbesked</p>
          <p className="mt-1 whitespace-pre-wrap break-words">{priorNote}</p>
        </section>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">Cirka størrelse
            <select className="input mt-1 w-full" value={projectSize} onChange={(event) => setProjectSize(event.target.value)}>
              <option value="">Ved ikke endnu</option><option value="small">Lille</option><option value="medium">Mellem</option><option value="large">Stor</option>
            </select>
          </label>
          <label className="text-sm font-medium">Ønsket finish
            <select className="input mt-1 w-full" value={finish} onChange={(event) => setFinish(event.target.value)}>
              <option value="">Ved ikke endnu</option><option value="standard">Standard</option><option value="mid">Mellem</option><option value="premium">Premium</option>
            </select>
          </label>
        </div>
        <p className="text-sm leading-relaxed">Vælg 3–4 billeder eller film 30–45 sekunder. Fortæl, mens du peger: vis rummet fra døren, vis arbejdsområdet tæt på, og vis adgangsvejen, hvis det er relevant.</p>

        {/* Prominent Pre-Upload Privacy & AI Disclosure Banner BEFORE file selection */}
        <section
          aria-label="Privatliv og AI-oplysning før upload"
          className="rounded-2xl border border-[var(--border-control)] bg-[var(--surface-raised)] p-4 space-y-2 text-xs"
        >
          <div className="flex items-center gap-2 font-semibold text-[var(--text)]">
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden />
            <span>Privat til vurdering af opgaven</span>
          </div>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            Billeder og video bruges til at vurdere din opgave og er ikke godkendt til markedsføring. <strong className="text-[var(--text)]">Undlad at filme eller fotografere:</strong>{' '}
            personer, børn, medicin/recepter, ID-kort, kørekort eller personlige papirer og dokumenter.
          </p>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            <strong className="text-[var(--text)]">AI-gennemgang:</strong>{' '}
            Uploadede billeder og videoer analyseres automatisk af en AI-assistent for at vurdere omfang og synlige risikoforhold.
          </p>
        </section>

        {error ? <FormAlert tone="error">{error}</FormAlert> : null}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label
              htmlFor="file-upload"
              className="border-2 border-dashed border-[var(--border-control)] hover:border-[var(--text)] rounded-2xl p-6 flex flex-col items-center justify-center cursor-pointer transition-colors bg-[var(--surface-raised)] min-h-[120px]"
            >
              <Upload className="w-7 h-7 text-[var(--muted)] mb-2" />
              <span className="text-sm font-medium text-[var(--text)] text-center">
                Tryk her for at vælge fotos eller gennemgangsvideo
              </span>
              <span className="text-xs text-[var(--muted)] mt-1 text-center">
                Foto (JPEG, PNG, WebP, HEIC op til 10 MB) eller Video (MP4, MOV, WebM op til 50 MB)
              </span>
              <input
                id="file-upload"
                type="file"
                multiple
                accept="image/*,video/mp4,video/quicktime,video/webm"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>

          {previews.length > 0 && (
            <div>
              <span className="text-xs font-semibold text-[var(--muted)] uppercase tracking-wider block mb-2">
                Valgte filer ({previews.length})
              </span>
              <div className="grid grid-cols-3 gap-3">
                {previews.map((item, i) => (
                  <div
                    key={i}
                    className="relative aspect-square rounded-xl overflow-hidden border border-[var(--line)] bg-[var(--panel)]"
                  >
                    {item.isVideo ? (
                      <video src={item.url} controls muted playsInline className="w-full h-full object-cover" />
                    ) : (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={item.url} alt={`Preview ${i + 1}`} className="w-full h-full object-cover" />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="text-xs font-semibold text-[var(--muted)] uppercase tracking-wider block mb-2">
              Kort kommentar til opgaven (valgfrit)
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="F.eks. Ca. 8 m2 badeværelse, ønsker nye fliser og væghængt toilet..."
              className="input w-full h-24 resize-none text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={uploading || files.length === 0}
            className={buttonClass('primary', 'md', 'w-full min-h-[48px] text-sm font-medium')}
          >
            {uploading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Uploader billeder...</span>
              </>
            ) : (
              <>
                <ImageIcon className="w-4 h-4" />
                <span>Indsend {files.length > 0 ? `${files.length} filer` : 'filer'}</span>
              </>
            )}
          </button>
        </form>
      </Card>
    </div>
  );
}

export default function MediaUploadPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center text-[var(--muted)]">
          Indlæser…
        </div>
      }
    >
      <UploadContent />
    </Suspense>
  );
}
