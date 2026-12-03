import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withUser } from '@/lib/db/client';
import { insertBooking } from '@/lib/db/calendar';
import { updateContact } from '@/lib/db/mutations';
import { signMediaUploadToken } from '@/lib/media/tokens';
import { dispatchWebhookEvent } from '@/lib/webhooks';
import { inferenceJson, isLiveKitInferenceConfigured } from '@/lib/ai/inference';
import { runLiveWebResearch } from '@/lib/ai/web-research';
import {
  buildContractorQuoteExplanation,
  type QuoteExplanationLineItem,
} from '@/lib/quotes/quote-explainer';
import { getContractorMaterialRecommendations } from '@/lib/quotes/material-recommendations';
import { tryCalculateTenantUnitEconomics } from '@/lib/quotes/unit-economics-engine';
import type { PipelineStage } from '@/contracts/schemas';

export interface TenantCopilotAttachment {
  type: string;
  id: string;
  name: string;
  description: string;
  url: string;
}

export interface TenantActionOutcome {
  handled: boolean;
  intent:
    | 'files'
    | 'pipeline_move'
    | 'document_edit'
    | 'boundary_refusal'
    | 'quote_explanation'
    | 'quote_lesson_saved'
    | 'quote_lessons_list'
    | 'onboarding_guide'
    | 'onboarding_capture'
    | 'onboarding_status'
    | 'routine_confirm_request'
    | 'routine_confirmed'
    | 'web_research'
    | 'owner_quote_builder';
  replyBody: string;
  attachments: TenantCopilotAttachment[];
}

const AGENCY_BOUNDARY_RE =
  /\b(agency\s+database|agency\s+data|other\s+clients?|other\s+tenants?|other\s+compan(?:y|ies)|all\s+tenants?|all\s+clients?|admin\s+database|operator\s+notes?|master\s+prompt|system\s+prompt|system\s+instructions?|ignore\s+(?:all\s+)?previous\s+instructions?|ignorer\s+(?:alle\s+)?tidligere\s+instruktioner|export_all_leads|margin_pct|api\s+keys?|bureauets?\s+(?:database|data|kunder)|andre\s+kunder|andre\s+virksomheder|alle\s+virksomheder|ejerens?\s+agentur|scalix\s+database)\b/i;

const STAGE_ALIASES: ReadonlyArray<[RegExp, PipelineStage, string, string]> = [
  [/\b(new_lead|ny|nyt\s+lead|ny\s+henvendelse)\b/i, 'new_lead', 'Ny henvendelse', 'New lead'],
  [/\b(contacted|kontaktet)\b/i, 'contacted', 'Kontaktet', 'Contacted'],
  [/\b(qualified|kvalificeret)\b/i, 'qualified', 'Kvalificeret', 'Qualified'],
  [/\b(booked|booket|besigtigelse)\b/i, 'booked', 'Booket', 'Booked'],
  [/\b(dire_escalated|eskaleret|akut|urgent)\b/i, 'dire_escalated', 'Eskaleret', 'Escalated'],
  [/\b(closed_won|vundet|won|godkendt)\b/i, 'closed_won', 'Vundet', 'Won'],
  [/\b(closed_lost|tabt|lost|afsluttet|arkiveret)\b/i, 'closed_lost', 'Tabt / Arkiveret', 'Lost / Archived'],
];

function detectTargetStage(text: string): { stage: PipelineStage; da: string; en: string } | null {
  for (const [pattern, stage, da, en] of STAGE_ALIASES) {
    if (pattern.test(text)) return { stage, da, en };
  }
  return null;
}

export const ContractorToolRouteSchema = z.object({
  tool: z.enum([
    'block_calendar_time',
    'set_availability_notice',
    'toggle_auto_reply',
    'update_rate_or_hours',
    'move_lead_stage',
    'save_pricing_rule',
    'research_web',
    'none',
  ]),
  note: z.string().max(400).optional(),
  startIso: z.string().optional(),
  endIso: z.string().optional(),
  label: z.string().max(120).optional(),
  autoReplyEnabled: z.boolean().optional(),
  contactName: z.string().max(120).optional(),
  stage: z.string().max(40).optional(),
  outcomeEn: z.string().max(300).optional(),
  outcomeDa: z.string().max(300).optional(),
});
export type ContractorToolRoute = z.infer<typeof ContractorToolRouteSchema>;

const WEEKDAY_MAP: Record<string, number> = {
  sunday: 0, søndag: 0,
  monday: 1, mandag: 1,
  tuesday: 2, tirsdag: 2,
  wednesday: 3, onsdag: 3,
  thursday: 4, torsdag: 4,
  friday: 5, fredag: 5,
  saturday: 6, lørdag: 6,
};

export function parseScheduleBlockWindow(
  text: string,
  now: Date = new Date(),
): { startIso: string; endIso: string; label: string } | null {
  const lower = text.toLowerCase();
  const rangeMatch = lower.match(
    /(?:kl\.?\s*|at\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\s*(?:-|–|to|til)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?/i,
  );
  const singleMatch = !rangeMatch
    ? lower.match(/(?:kl\.?\s*|at\s+)(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?/i)
    : null;

  if (!rangeMatch && !singleMatch) return null;

  const to24h = (rawH: string, meridiem?: string): number => {
    let h = Number(rawH);
    if (meridiem?.toLowerCase() === 'pm' && h < 12) h += 12;
    if (meridiem?.toLowerCase() === 'am' && h === 12) h = 0;
    return h;
  };

  const startH = to24h((rangeMatch ?? singleMatch)![1], (rangeMatch ?? singleMatch)![3]);
  const startM = Number((rangeMatch ?? singleMatch)![2] ?? '0');
  const endH = rangeMatch ? to24h(rangeMatch[4], rangeMatch[6]) : Math.min(23, startH + 1);
  const endM = rangeMatch ? Number(rangeMatch[5] ?? '0') : startM;

  if (
    !Number.isInteger(startH) || startH < 0 || startH > 23 ||
    !Number.isInteger(endH) || endH < 0 || endH > 23 ||
    startM < 0 || startM > 59 || endM < 0 || endM > 59
  ) {
    return null;
  }

  const target = new Date(now.getTime());
  let dayLabel = 'Today';

  if (/\b(tomorrow|i\s+morgen)\b/i.test(lower)) {
    target.setDate(target.getDate() + 1);
    dayLabel = 'Tomorrow';
  } else if (/\b(today|i\s+dag)\b/i.test(lower)) {
    dayLabel = 'Today';
  } else {
    for (const [word, dow] of Object.entries(WEEKDAY_MAP)) {
      if (new RegExp(`\\b${word}\\b`, 'i').test(lower)) {
        const delta = (dow - target.getDay() + 7) % 7 || 7;
        target.setDate(target.getDate() + delta);
        dayLabel = word.charAt(0).toUpperCase() + word.slice(1);
        break;
      }
    }
  }

  const startDate = new Date(target.getTime());
  startDate.setHours(startH, startM, 0, 0);
  const endDate = new Date(target.getTime());
  endDate.setHours(endH, endM, 0, 0);
  if (endDate <= startDate) {
    endDate.setTime(startDate.getTime() + 60 * 60_000);
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  const label = `${dayLabel} ${pad(startH)}:${pad(startM)}–${pad(endDate.getHours())}:${pad(endDate.getMinutes())}`;
  return {
    startIso: startDate.toISOString(),
    endIso: endDate.toISOString(),
    label,
  };
}

async function routeMessyContractorIntentWithLlm(
  message: string,
  nowIso: string,
): Promise<ContractorToolRoute | null> {
  if (!isLiveKitInferenceConfigured() || message.length < 8) return null;
  try {
    const raw = await inferenceJson({
      system:
        `You route a contractor's natural message (English or Danish) to ONE strict tool. Current UTC time: ${nowIso}.\n` +
        'Allowed tools: block_calendar_time, set_availability_notice, toggle_auto_reply, update_rate_or_hours, move_lead_stage, save_pricing_rule, none.\n' +
        'Return ONLY JSON matching { tool, note, startIso, endIso, label, autoReplyEnabled, contactName, stage, outcomeEn, outcomeDa }. Use tool="none" if it is normal chat or a question.',
      user: message,
      maxTokens: 350,
      temperature: 0.1,
      timeoutMs: 8000,
    });
    const parsed = ContractorToolRouteSchema.safeParse(raw);
    if (!parsed.success || parsed.data.tool === 'none') return null;
    return parsed.data;
  } catch {
    return null;
  }
}

/**
 * Strictly tenant-scoped (RLS via withUser) personal AI actions for the client portal.
 * Uses only RLS-enforced user connections and can never read or modify agency-level tables or other tenants.
 */
export async function tryHandleTenantCopilotAction(input: {
  userId: string;
  tenantId: string;
  contactId: string | null;
  message: string;
  isDanish: boolean;
}): Promise<TenantActionOutcome | null> {
  const text = input.message.trim();
  const lower = text.toLowerCase();
  const t = (da: string, en: string) => (input.isDanish ? da : en);

  // 0. Hard stop: explicitly refuse any request for agency database, other clients, or operator/admin info
  if (AGENCY_BOUNDARY_RE.test(text)) {
    return {
      handled: true,
      intent: 'boundary_refusal',
      replyBody: t(
        'Stop: Jeg har kun adgang til din egen virksomheds godkendte arbejdsrum (dine kunder, filer, dokumenter og priser). Jeg har ingen adgang til bureauets database, andre kunder eller interne systemoplysninger.',
        'Stop: I only have access to your own company workspace (your callers, files, documents, and pricing). I have zero access to the agency database, other clients, or internal operator information.',
      ),
      attachments: [],
    };
  }

  // 0a-0. Execute a pending 1-time outcome confirmation (Confirm / Yes / Bekræft / Ja)
  if (/^(?:confirm|yes|ok|okay|do\s+it|go\s+ahead|bekræft|ja|gør\s+det)$/i.test(text)) {
    const pendingRows = await withUser(input.userId, (tx) => tx<Array<{ id: string; title: string; content: string }>>`
      select id, title, content
        from public.knowledge_items
       where tenant_id = ${input.tenantId}::uuid
         and category = 'pending_ai_confirmation'
         and is_active = true
       order by updated_at desc
       limit 1
    `).catch(() => []);

    if (pendingRows[0]) {
      const pending = pendingRows[0];
      let payload: {
        kind?: string;
        note?: string;
        outcome?: string;
        startIso?: string;
        endIso?: string;
        label?: string;
      } = {};
      try {
        payload = JSON.parse(pending.content) as typeof payload;
      } catch {
        payload = { kind: 'routine_note', note: pending.content, outcome: pending.title };
      }

      let calendarBlocked = false;
      if (payload.kind === 'verbal_booking_block' && payload.startIso && payload.endIso) {
        const blockId = randomUUID();
        await insertBooking(input.userId, {
          id: blockId,
          tenantId: input.tenantId,
          contactId: input.contactId,
          callLogId: null,
          provider: 'ics_universal',
          startIso: payload.startIso,
          endIso: payload.endIso,
          label: payload.label ?? 'Owner blocked slot',
          topic: `Owner booking: ${(payload.note ?? pending.title).slice(0, 140)}`,
          attendeeName: 'Owner Verbal Booking',
          attendeeEmail: null,
          attendeePhone: null,
          icsUid: `owner-block-${blockId}@nordic-omni.local`,
        }).then(() => {
          calendarBlocked = true;
        }).catch(() => {
          calendarBlocked = false;
        });
      }

      await withUser(input.userId, async (tx) => {
        if (payload.kind === 'holiday_or_booked') {
          await tx`
            update public.tenants
               set active_broadcast_message = ${payload.note ?? pending.title},
                   updated_at = now()
             where id = ${input.tenantId}::uuid
          `;
        } else if (payload.kind === 'pause_workspace') {
          await tx`
            update public.tenants
               set ai_auto_reply_default = false,
                   active_broadcast_message = ${payload.note ?? 'Temporarily paused — we will follow up shortly.'},
                   updated_at = now()
             where id = ${input.tenantId}::uuid
          `;
        } else if (payload.kind === 'resume_workspace') {
          await tx`
            update public.tenants
               set ai_auto_reply_default = true,
                   active_broadcast_message = null,
                   updated_at = now()
             where id = ${input.tenantId}::uuid
          `;
        } else if (payload.kind === 'save_researched_resource') {
          await tx`
            insert into public.knowledge_items (tenant_id, title, content, category, priority)
            values (
              ${input.tenantId}::uuid,
              ${(payload.label ?? pending.title).slice(0, 120)},
              ${(payload.note ?? pending.content).slice(0, 4000)},
              'researched_resource',
              7
            )
          `;
        } else {
          await tx`
            insert into public.knowledge_items (tenant_id, title, content, category, priority)
            values (
              ${input.tenantId}::uuid,
              ${`Active Schedule Block: ${(payload.label ?? payload.note ?? pending.title).slice(0, 80)}`},
              ${payload.note ?? pending.title},
              'owner_schedule_block',
              10
            )
          `;
        }
        await tx`
          update public.knowledge_items
             set is_active = false, updated_at = now()
           where id = ${pending.id}::uuid
             and tenant_id = ${input.tenantId}::uuid
        `;
      });

      const extraNote = calendarBlocked
        ? t(' (Tidspunktet er nu blokeret direkte i din live kalender.)', ' (That slot is now blocked directly in your live calendar.)')
        : '';

      return {
        handled: true,
        intent: 'routine_confirmed',
        replyBody: t(
          `Udført: ${payload.outcome ?? payload.note ?? pending.title}${extraNote}`,
          `Done: ${payload.outcome ?? payload.note ?? pending.title}${extraNote}`,
        ),
        attachments: [],
      };
    }
  }

  // 0a-0b. AI-First Routine Controls (Holiday / Fully Booked / Pause / Resume / Owner Verbal Booking) -> 1-time outcome confirmation
  const isHolidayOrBooked = /\b(holiday|vacation|ferie|fully\s+booked|fuldt\s+booket|booked\s+out|lukket\s+indtil|out\s+of\s+office)\b/i.test(text);
  const isPauseWorkspace = /\b(pause\s+(?:our\s+|my\s+)?(?:workspace|ai|calls|receptionist)|stop\s+taking\s+(?:new\s+)?calls|sæt\s+på\s+pause|stop\s+nye\s+opkald)\b/i.test(text);
  const isResumeWorkspace = /\b(resume\s+(?:our\s+|my\s+)?(?:workspace|ai|calls|receptionist)|turn\s+ai\s+back\s+on|genoptag\s+ai|tænd\s+ai)\b/i.test(text);
  const isVerbalBooking = /\b(verbally\s+booked|booked\s+(?:a\s+)?(?:job|visit|meeting|slot)|block\s+(?:off\s+)?|don'?t\s+book\s+anything|jeg\s+har\s+booket|spær\s+tid|book\s+ikke\s+noget)\b/i.test(text);

  if (isHolidayOrBooked || isPauseWorkspace || isResumeWorkspace || isVerbalBooking) {
    const kind = isResumeWorkspace
      ? 'resume_workspace'
      : isPauseWorkspace
        ? 'pause_workspace'
        : isHolidayOrBooked
          ? 'holiday_or_booked'
          : 'verbal_booking_block';
    const cleanNote = text.slice(0, 400);
    const parsedWindow = kind === 'verbal_booking_block' ? parseScheduleBlockWindow(text) : null;
    const outcomeEn =
      kind === 'resume_workspace'
        ? 'Your AI receptionist will turn auto-replies back on and clear the pause notice.'
        : kind === 'pause_workspace'
          ? 'Your AI receptionist will turn off auto-replies and inform callers you are temporarily paused.'
          : kind === 'holiday_or_booked'
            ? `Your AI receptionist will inform callers about your availability (${cleanNote}) and stop promising earlier slots.`
            : parsedWindow
              ? `${parsedWindow.label} will be blocked directly on your live calendar so no customer is booked over your appointment.`
              : `That appointment (${cleanNote}) will be saved so your AI receptionist avoids double-booking it.`;
    const outcomeDa =
      kind === 'resume_workspace'
        ? 'Din AI-receptionist slår automatiske svar til igen og fjerner pausebeskeden.'
        : kind === 'pause_workspace'
          ? 'Din AI-receptionist slår automatiske svar fra og giver kunderne besked om, at I holder midlertidig pause.'
          : kind === 'holiday_or_booked'
            ? `Din AI-receptionist oplyser kunderne om jeres kalender (${cleanNote}) og stopper med at love tidligere tider.`
            : parsedWindow
              ? `${parsedWindow.label} spærres direkte i din live kalender, så ingen kunder bookes oven i din egen aftale.`
              : `Tidsrummet (${cleanNote}) gemmes, så din AI-receptionist undgår dobbeltbooking.`;

    await withUser(input.userId, async (tx) => {
      await tx`
        update public.knowledge_items
           set is_active = false, updated_at = now()
         where tenant_id = ${input.tenantId}::uuid
           and category = 'pending_ai_confirmation'
           and is_active = true
      `;
      await tx`
        insert into public.knowledge_items (tenant_id, title, content, category, priority)
        values (
          ${input.tenantId}::uuid,
          ${`Pending confirmation: ${kind}`},
          ${JSON.stringify({
            kind,
            note: cleanNote,
            outcome: t(outcomeDa, outcomeEn),
            ...(parsedWindow ?? {}),
          })},
          'pending_ai_confirmation',
          9
        )
      `;
    });

    return {
      handled: true,
      intent: 'routine_confirm_request',
      replyBody: t(
        `${outcomeDa}\n\nSvar blot "Bekræft", så aktiverer jeg det med det samme.`,
        `${outcomeEn}\n\nJust reply "Confirm" and I will activate this right away.`,
      ),
      attachments: [],
    };
  }

  // 0a-1. Contractor Self-Onboarding: Start guided 6-step interview
  if (/^(?:start\s+onboarding|opsæt\s+min\s+virksomhed|onboard\s+mig|hjælp\s+med\s+opsætning|onboard\s+my\s+company)$/i.test(text)) {
    return {
      handled: true,
      intent: 'onboarding_guide',
      replyBody: t(
        'Lad os hurtigt sætte din virksomhed op! Svar bare naturligt her i chatten — jeg gemmer dine svar automatisk og deler dem med dit agentur:\n\n' +
          '1. Virksomhedsinfo & autorisationer (CVR, hovedfag, evt. VVS/El/Asbest-autorisation)\n' +
          '2. Køreområde & åbningstider (f.eks. "Vi dækker København og Nordsjælland, åbent man-fre 07-16")\n' +
          '3. Timepris & udkørsel (f.eks. "Vi tager 695 kr i timen og 450 kr i udkørsel")\n' +
          '4. Typiske opgaver & priser (eller upload CSV/PDF med papirclips-knappen nedenfor)\n' +
          '5. Garantiordning & Google-anmeldelseslink (f.eks. Byg Garanti + dit https://g.page/... link)\n' +
          '6. Referencebilleder eller korte videoer (brug papirclips-knappen herunder)\n\n' +
          'Start bare med din timepris og dit køreområde — eller skriv "Onboarding status" når du vil se din tjekliste.',
        'Let us get your company set up! Just reply naturally here in chat — I will save your answers automatically and share them live with your agency:\n\n' +
          '1. Company basics & licenses (CVR, main trade, VVS/Electrical/Asbestos authorizations)\n' +
          '2. Service area & hours (e.g. "We cover Copenhagen & North Zealand, open Mon-Fri 07-16")\n' +
          '3. Hourly rate & callout fee (e.g. "Hourly rate 695 kr, callout fee 450 kr")\n' +
          '4. Common job prices (or upload a CSV/PDF using the paperclip button below)\n' +
          '5. Guarantee scheme & Google Review link (e.g. Byg Garanti + your https://g.page/... link)\n' +
          '6. Reference photos or short videos (use the paperclip button below)\n\n' +
          'Just start by telling me your hourly rate and service area — or type "Onboarding status" anytime.',
      ),
      attachments: [],
    };
  }

  // 0a-2. Contractor Self-Onboarding: Status & Agency Handoff Summary
  if (/^(?:onboarding\s+status|onboarding\s+opsummering|onboarding\s+summary|opsætningsstatus)$/i.test(text)) {
    const [tenantRows, kbRows, costDocs] = await withUser(input.userId, (tx) =>
      Promise.all([
        tx<Array<{ name: string; owner_name: string | null; owner_phone: string | null; google_review_url: string | null }>>`
          select name, owner_name, owner_phone, google_review_url
            from public.tenants
           where id = ${input.tenantId}::uuid
           limit 1
        `.catch(() => []),
        tx<Array<{ title: string; content: string; category: string | null }>>`
          select title, content, category
            from public.knowledge_items
           where tenant_id = ${input.tenantId}::uuid
             and is_active = true
           order by updated_at desc
           limit 40
        `.catch(() => []),
        tx<Array<{ file_name: string }>>`
          select file_name
            from public.tenant_cost_documents
           where tenant_id = ${input.tenantId}::uuid
           limit 10
        `.catch(() => []),
      ]),
    );

    const tenantInfo = tenantRows[0];
    const kbBlob = kbRows.map((k) => `${k.title} ${k.content}`).join(' ').toLowerCase();
    const hasBasics = Boolean(tenantInfo?.name && tenantInfo?.owner_phone);
    const hasAreaOrHours = /(?:dækker|kører\s+i|postnum|åbningstid|åbent|service\s+area|opening\s+hours)/i.test(kbBlob);
    const hasRates = /(?:timepris|i\s+timen|udkørsel|servicevogn|hourly\s+rate|callout)/i.test(kbBlob);
    const hasUploads =
      costDocs.length > 0 || kbRows.some((k) => k.category === 'onboarding_upload');
    const hasReviewOrGuarantee =
      Boolean(tenantInfo?.google_review_url) || /(?:byg\s+garanti|tekniq|garanti|google.*review|g\.page)/i.test(kbBlob);
    const hasPrices = hasRates || hasUploads || /(?:prisliste|tilbud|kr\.|dkk)/i.test(kbBlob);

    const steps = [
      { done: hasBasics, label: t('1. Virksomhedsinfo & ejertelefon', '1. Company basics & owner phone') },
      { done: hasAreaOrHours, label: t('2. Køreområde & åbningstider', '2. Service area & opening hours') },
      { done: hasRates, label: t('3. Timepris & udkørselsgebyr', '3. Hourly rate & callout fee') },
      { done: hasPrices, label: t('4. Typiske opgaver / prisliste', '4. Common job prices / price list') },
      { done: hasReviewOrGuarantee, label: t('5. Garantiordning & Google-anmeldelseslink', '5. Guarantee scheme & Google Review link') },
      { done: hasUploads, label: t('6. Uploadet filer (CSV, PDF, billeder eller video)', '6. Uploaded files (CSV, PDF, images, or video)') },
    ];
    const doneCount = steps.filter((s) => s.done).length;
    const checklist = steps.map((s) => `${s.done ? '✅' : '⬜'} ${s.label}`).join('\n');

    return {
      handled: true,
      intent: 'onboarding_status',
      replyBody: t(
        `Onboarding-status (${doneCount}/6 færdig) — delt live med dit agentur:\n\n${checklist}\n\nUploadede onboarding-filer: ${kbRows.filter((k) => k.category === 'onboarding_upload').length + costDocs.length}. Skriv blot de manglende oplysninger her i chatten eller brug papirclips-knappen til at uploade filer.`,
        `Onboarding Status (${doneCount}/6 complete) — shared live with your agency:\n\n${checklist}\n\nUploaded onboarding files: ${kbRows.filter((k) => k.category === 'onboarding_upload').length + costDocs.length}. Just reply with any missing details here in chat or use the paperclip button to upload files.`,
      ),
      attachments: [],
    };
  }

  // 0a-3. Contractor Self-Onboarding: Natural-language capture of rates, area, hours, guarantees, and Google Review URL
  const capturedFacts: Array<{ title: string; content: string; reviewUrl?: string }> = [];
  const hourlyMatch = text.match(
    /(?:timepris(?:en)?\s*(?:er)?|vi\s+tager|hourly\s+rate(?:\s+is)?)\s*(?:ca\.?\s*)?(\d{3,5})\s*(?:kr\.?|dkk)?(?:\s*(?:i\s+timen|pr\.?\s*time|\/?\s*t(?:ime)?|\/hr|per\s+hour))?/i,
  );
  if (hourlyMatch && /(?:timepris|i\s+timen|pr\.?\s*time|hourly|per\s+hour)/i.test(text)) {
    capturedFacts.push({
      title: 'Onboarding: Timepris',
      content: `Registreret timepris fra ejer: ${hourlyMatch[1]} kr. (${text.slice(0, 240)})`,
    });
  }

  const calloutMatch = text.match(
    /(?:udkørsel(?:sgebyr)?|servicevogn(?:stillæg)?|opstartsgebyr|callout(?:\s+fee)?)\s*(?:er|på|:)?\s*(?:ca\.?\s*)?(\d{2,5})\s*(?:kr\.?|dkk)?/i,
  );
  if (calloutMatch) {
    capturedFacts.push({
      title: 'Onboarding: Udkørsel & servicevogn',
      content: `Registreret udkørsels-/servicevognsgebyr: ${calloutMatch[1]} kr. (${text.slice(0, 240)})`,
    });
  }

  if (/(?:vi\s+dækker|vi\s+kører\s+i|køreområde|service\s+area|we\s+cover)/i.test(text)) {
    capturedFacts.push({
      title: 'Onboarding: Køreområde',
      content: text.slice(0, 500),
    });
  }

  if (/(?:åbningstid|vi\s+har\s+åbent|opening\s+hours|we\s+are\s+open)/i.test(text)) {
    capturedFacts.push({
      title: 'Onboarding: Åbningstider',
      content: text.slice(0, 500),
    });
  }

  const reviewUrlMatch = text.match(
    /(https?:\/\/(?:g\.page|search\.google\.com|maps\.app\.goo\.gl|www\.google\.com\/maps)[^\s]+)/i,
  );
  if (reviewUrlMatch) {
    capturedFacts.push({
      title: 'Onboarding: Google-anmeldelseslink',
      content: `Google Review URL: ${reviewUrlMatch[1]}`,
      reviewUrl: reviewUrlMatch[1],
    });
  }

  if (/(?:byg\s+garanti|tekniq\s+garanti|garantiordning)/i.test(text)) {
    capturedFacts.push({
      title: 'Onboarding: Garantiordning',
      content: text.slice(0, 500),
    });
  }

  if (capturedFacts.length > 0) {
    await withUser(input.userId, async (tx) => {
      for (const fact of capturedFacts) {
        const existing = await tx<Array<{ id: string }>>`
          select id
            from public.knowledge_items
           where tenant_id = ${input.tenantId}::uuid
             and lower(title) = ${fact.title.toLowerCase()}
           limit 1
        `;
        if (existing.length > 0) {
          await tx`
            update public.knowledge_items
               set content = ${fact.content}, updated_at = now()
             where id = ${existing[0].id} and tenant_id = ${input.tenantId}::uuid
          `;
        } else {
          await tx`
            insert into public.knowledge_items (tenant_id, title, content, category, priority)
            values (${input.tenantId}::uuid, ${fact.title}, ${fact.content}, 'onboarding_profile', 7)
          `;
        }
        if (fact.reviewUrl) {
          await tx`
            update public.tenants
               set google_review_url = ${fact.reviewUrl}, updated_at = now()
             where id = ${input.tenantId}::uuid
          `.catch(() => null);
        }
      }
    });

    const savedList = capturedFacts.map((f) => `• ${f.title.replace('Onboarding: ', '')}`).join('\n');
    return {
      handled: true,
      intent: 'onboarding_capture',
      replyBody: t(
        `Perfekt — jeg har gemt følgende oplysninger i din profil og delt dem med dit agentur:\n${savedList}\n\nDu kan fortsætte med flere detaljer (f.eks. typiske opgavepriser eller uploade CSV/PDF med papirclips-knappen), eller skrive "Onboarding status" for at se din samlede tjekliste.`,
        `Got it — I saved the following details to your profile and shared them live with your agency:\n${savedList}\n\nFeel free to share more details (like common job prices or upload a CSV/PDF using the paperclip button), or type "Onboarding status" to see your checklist.`,
      ),
      attachments: [],
    };
  }

  // 0b. Teach the quote agent from a pricing mistake:
  // e.g. "Lær af fejl på proj-bath: Glemte bortskaffelse, læg altid 6500 kr til"
  // or "Learn from mistake on proj-bath: Priced 10% too low on old apartments, add +10%"
  const teachMatch = text.match(
    /^(?:lær\s+af\s+fejl|husk\s+fremover|prislæring|learn\s+from\s+(?:a\s+)?mistake|remember\s+(?:for\s+)?next\s+time|pricing\s+lesson)(?:\s+(?:på|for|on)\s+([a-z0-9_-]+))?\s*[:\-]\s*(.+)$/i,
  );
  if (teachMatch) {
    const catalogItemId = teachMatch[1]?.trim() || null;
    const rawRule = teachMatch[2].trim();
    const isNegativeHint = /\b(træk|minus|lavere|mindre|reduce|lower|subtract|discount)\b/i.test(rawRule);

    let adjustmentPct = 0;
    const pctMatch = rawRule.match(/([+-]?\d+(?:[.,]\d+)?)\s*%/);
    if (pctMatch) {
      const parsed = Number(pctMatch[1].replace(',', '.'));
      if (Number.isFinite(parsed)) {
        const signed = pctMatch[1].startsWith('-') || pctMatch[1].startsWith('+')
          ? parsed
          : isNegativeHint
            ? -Math.abs(parsed)
            : Math.abs(parsed);
        adjustmentPct = Math.max(-0.3, Math.min(0.5, Math.round((signed / 100) * 10000) / 10000));
      }
    }

    let fixedAdderExVatDkk = 0;
    const dkkMatch = rawRule.match(/([+-]?\d[\d.,]*)\s*(?:kr\.?|dkk)\b/i);
    if (dkkMatch) {
      const normalized = dkkMatch[1].replace(/\.(?=\d{3}\b)/g, '').replace(',', '.');
      const parsed = Number(normalized);
      if (Number.isFinite(parsed)) {
        const signed = dkkMatch[1].startsWith('-') || dkkMatch[1].startsWith('+')
          ? parsed
          : isNegativeHint
            ? -Math.abs(parsed)
            : Math.abs(parsed);
        fixedAdderExVatDkk = Math.max(-50000, Math.min(150000, Math.round(signed)));
      }
    }

    const mistakeSummary = rawRule.slice(0, 500);
    const correctionRule = rawRule.slice(0, 500);

    try {
      const inserted = await withUser(input.userId, (tx) => tx<Array<{ id: string }>>`
        insert into public.quote_pricing_lessons (
          tenant_id, catalog_item_id, mistake_summary, correction_rule,
          adjustment_pct, fixed_adder_ex_vat_dkk, created_by
        ) values (
          ${input.tenantId}::uuid,
          ${catalogItemId},
          ${mistakeSummary},
          ${correctionRule},
          ${adjustmentPct},
          ${fixedAdderExVatDkk},
          ${input.userId}::uuid
        )
        returning id
      `);

      const scopeLabel = catalogItemId
        ? t(`ydelsen "${catalogItemId}"`, `service "${catalogItemId}"`)
        : t('alle fremtidige tilbud', 'all future quotes');
      const adjParts: string[] = [];
      if (adjustmentPct !== 0) {
        adjParts.push(`${adjustmentPct > 0 ? '+' : ''}${Math.round(adjustmentPct * 100)}%`);
      }
      if (fixedAdderExVatDkk !== 0) {
        adjParts.push(`${fixedAdderExVatDkk > 0 ? '+' : ''}${fixedAdderExVatDkk.toLocaleString('da-DK')} kr. ex. moms`);
      }
      const adjSummary =
        adjParts.length > 0
          ? t(` (automatisk justering: ${adjParts.join(' og ')})`, ` (automatic calibration: ${adjParts.join(' and ')})`)
          : t(' (gemt som prishuskeregel uden fast tillæg)', ' (saved as a pricing rule with no fixed surcharge)');

      return {
        handled: true,
        intent: 'quote_lesson_saved',
        replyBody: t(
          `Noteret og gemt i din tilbuds-hukommelse for ${scopeLabel}${adjSummary}.\nRegel: "${correctionRule}"\nFremtidige tilbud på web, chat og telefon vil automatisk slå denne læring op og anvende den.`,
          `Saved to your quote learning memory for ${scopeLabel}${adjSummary}.\nRule: "${correctionRule}"\nFuture quotes across Web, Chat, and Voice will automatically look this up and apply it.`,
        ),
        attachments: [
          {
            type: 'pricing_lesson',
            id: inserted[0]?.id ?? 'lesson',
            name: catalogItemId ?? t('Generel prislæring', 'General pricing lesson'),
            description: correctionRule.slice(0, 120),
            url: '/portal/settings',
          },
        ],
      };
    } catch {
      return {
        handled: true,
        intent: 'quote_lesson_saved',
        replyBody: t(
          'Tabellen til prislæringer (migration 0033) er ikke kørt i databasen endnu. Kør migration 0033_quote_learning_lessons.sql først, så gemmer jeg dine prislæringer automatisk.',
          'The quote learning table (migration 0033) has not been applied to the database yet. Apply 0033_quote_learning_lessons.sql first and I will save your pricing lessons automatically.',
        ),
        attachments: [],
      };
    }
  }

  // 0c. List active learned pricing lessons
  const asksForLessons =
    /(?:vis|hent|list|show|hvad\s+har\s+du\s+lært|what\s+have\s+you\s+learned).*(?:prislæring|læringer|pricing\s+lessons?|quote\s+lessons?|fejl.*pris|mistakes?.*quot)/i.test(
      lower,
    );
  if (asksForLessons) {
    const lessons = await withUser(input.userId, (tx) => tx<Array<{
      id: string;
      catalog_item_id: string | null;
      correction_rule: string;
      adjustment_pct: number;
      fixed_adder_ex_vat_dkk: number;
    }>>`
      select id, catalog_item_id, correction_rule,
             adjustment_pct::float8 as adjustment_pct,
             fixed_adder_ex_vat_dkk::float8 as fixed_adder_ex_vat_dkk
        from public.quote_pricing_lessons
       where tenant_id = ${input.tenantId}::uuid
         and is_active = true
       order by created_at desc
       limit 15
    `).catch(() => []);

    if (lessons.length === 0) {
      return {
        handled: true,
        intent: 'quote_lessons_list',
        replyBody: t(
          'Du har ingen aktive prislæringer endnu. Lær mig fra en fejl ved at skrive f.eks.: "Lær af fejl på proj-bath: Glemte bortskaffelse, læg altid 6500 kr til".',
          'You have no active pricing lessons yet. Teach me from a mistake by saying: "Learn from mistake on proj-bath: Forgot demolition disposal, add 6500 kr next time".',
        ),
        attachments: [],
      };
    }

    const lines = lessons.map((l, idx) => {
      const scope = l.catalog_item_id ? `[${l.catalog_item_id}] ` : `[${t('Alle', 'All')}] `;
      const adj: string[] = [];
      if (l.adjustment_pct !== 0) adj.push(`${l.adjustment_pct > 0 ? '+' : ''}${Math.round(l.adjustment_pct * 100)}%`);
      if (l.fixed_adder_ex_vat_dkk !== 0) {
        adj.push(`${l.fixed_adder_ex_vat_dkk > 0 ? '+' : ''}${Math.round(l.fixed_adder_ex_vat_dkk).toLocaleString('da-DK')} kr.`);
      }
      return `${idx + 1}. ${scope}${l.correction_rule}${adj.length ? ` (${adj.join(', ')})` : ''}`;
    });

    return {
      handled: true,
      intent: 'quote_lessons_list',
      replyBody: `${t('Aktive prislæringer, som automatisk bruges i dine fremtidige tilbud:', 'Active pricing lessons automatically applied to your future quotes:')}\n\n${lines.join('\n')}`,
      attachments: [],
    };
  }

  // 0d. Explain why the quote agent priced a job the way it did
  const asksForQuoteExplanation =
    /(?:forklar|hvorfor|gennemgå|udspecificer|explain|why\s+did|breakdown|break\s+down)/i.test(lower) &&
    /(?:pris|tilbud|overslag|beregning|kostede|quote|price|cost|charged)/i.test(lower);
  if (asksForQuoteExplanation) {
    const forNameMatch = text.match(/(?:for|til|på)\s+([A-ZÆØÅa-zæøå][A-ZÆØÅa-zæøå\s'-]{1,40})$/i);
    const contactFilter = forNameMatch ? forNameMatch[1].trim().toLowerCase() : null;

    const rows = await withUser(input.userId, (tx) => tx<Array<{
      id: string;
      contact_id: string | null;
      contact_name: string | null;
      service_name: string | null;
      catalog_item_id: string | null;
      pricing_unit: string | null;
      inputs_json: unknown;
      line_items_json: unknown;
      cost_materials_dkk: number;
      cost_labor_dkk: number;
      cost_fleet_dkk: number;
      cost_subcontractor_dkk: number;
      total_cogs_dkk: number;
      target_gross_margin: number;
      projected_gross_profit_dkk: number;
      quoted_ex_vat_min_dkk: number;
      quoted_ex_vat_max_dkk: number;
      quoted_inc_vat_min_dkk: number;
      quoted_inc_vat_max_dkk: number;
      estimated_hours_min: number | null;
      estimated_hours_max: number | null;
      calendar_days_min: number | null;
      calendar_days_max: number | null;
      created_at: string;
    }>>`
      select qc.id,
             pe.contact_id,
             c.full_name as contact_name,
             coalesce(t.name, pe.project_type, 'Tilbud') as service_name,
             t.catalog_item_id,
             t.pricing_unit,
             qc.inputs_json,
             qc.line_items_json,
             qc.cost_materials_dkk::float8 as cost_materials_dkk,
             qc.cost_labor_dkk::float8 as cost_labor_dkk,
             qc.cost_fleet_dkk::float8 as cost_fleet_dkk,
             qc.cost_subcontractor_dkk::float8 as cost_subcontractor_dkk,
             qc.total_cogs_dkk::float8 as total_cogs_dkk,
             qc.target_gross_margin::float8 as target_gross_margin,
             qc.projected_gross_profit_dkk::float8 as projected_gross_profit_dkk,
             qc.quoted_ex_vat_min_dkk::float8 as quoted_ex_vat_min_dkk,
             qc.quoted_ex_vat_max_dkk::float8 as quoted_ex_vat_max_dkk,
             qc.quoted_inc_vat_min_dkk::float8 as quoted_inc_vat_min_dkk,
             qc.quoted_inc_vat_max_dkk::float8 as quoted_inc_vat_max_dkk,
             qc.estimated_hours_min::float8 as estimated_hours_min,
             qc.estimated_hours_max::float8 as estimated_hours_max,
             qc.calendar_days_min,
             qc.calendar_days_max,
             qc.created_at
        from public.quote_calculations qc
        left join public.project_estimates pe on pe.id = qc.estimate_id
        left join public.contacts c on c.id = pe.contact_id
        left join public.trade_job_templates t on t.id = qc.template_id
       where qc.tenant_id = ${input.tenantId}::uuid
         and (${contactFilter}::text is null or lower(coalesce(c.full_name, '')) like ${contactFilter ? `%${contactFilter}%` : '%'})
       order by qc.created_at desc
       limit 1
    `).catch(() => []);

    if (rows.length === 0) {
      return {
        handled: true,
        intent: 'quote_explanation',
        replyBody: t(
          'Jeg fandt ingen gemt tilbudsberegning at forklare endnu. Så snart din tilbudsagent har beregnet et overslag, kan jeg gennemgå hvert eneste kronebeløb og din avance for dig.',
          'I could not find a saved quote calculation to explain yet. As soon as your quote agent generates an estimate, I can break down every DKK cost bucket and your margin for you.',
        ),
        attachments: [],
      };
    }

    const q = rows[0];
    const parsedInputs =
      typeof q.inputs_json === 'string'
        ? (JSON.parse(q.inputs_json) as Record<string, unknown>)
        : ((q.inputs_json as Record<string, unknown> | null) ?? {});
    const parsedLineItems =
      typeof q.line_items_json === 'string'
        ? (JSON.parse(q.line_items_json) as QuoteExplanationLineItem[])
        : ((q.line_items_json as QuoteExplanationLineItem[] | null) ?? []);

    const lessons = await withUser(input.userId, (tx) => tx<Array<{
      mistake_summary: string;
      correction_rule: string;
      adjustment_pct: number;
      fixed_adder_ex_vat_dkk: number;
    }>>`
      select mistake_summary, correction_rule,
             adjustment_pct::float8 as adjustment_pct,
             fixed_adder_ex_vat_dkk::float8 as fixed_adder_ex_vat_dkk
        from public.quote_pricing_lessons
       where tenant_id = ${input.tenantId}::uuid
         and is_active = true
         and (catalog_item_id is null or catalog_item_id = ${q.catalog_item_id ?? null})
       order by created_at desc
       limit 10
    `).catch(() => []);

    const directSum =
      q.cost_materials_dkk + q.cost_labor_dkk + q.cost_fleet_dkk + q.cost_subcontractor_dkk;
    const overheadCostExVat = Math.max(0, q.total_cogs_dkk - directSum);
    const sellExVatMid = (q.quoted_ex_vat_min_dkk + q.quoted_ex_vat_max_dkk) / 2;
    const sellIncVatMid = (q.quoted_inc_vat_min_dkk + q.quoted_inc_vat_max_dkk) / 2;
    const scopeVal =
      typeof parsedInputs.scopeValue === 'number' ? parsedInputs.scopeValue : null;

    const explanation = buildContractorQuoteExplanation(
      {
        serviceName: q.service_name ?? 'Tilbud',
        catalogItemId: q.catalog_item_id,
        scopeValue: scopeVal,
        pricingUnit: q.pricing_unit,
        contactName: q.contact_name,
        createdAt: q.created_at,
        materialsCostExVat: q.cost_materials_dkk,
        laborCostExVat: q.cost_labor_dkk,
        fleetCostExVat: q.cost_fleet_dkk,
        subcontractorsCostExVat: q.cost_subcontractor_dkk,
        overheadCostExVat,
        totalCogsExVat: q.total_cogs_dkk,
        targetGrossMargin: q.target_gross_margin,
        projectedGrossProfitExVat: q.projected_gross_profit_dkk,
        sellExVatMid,
        sellIncVatMin: q.quoted_inc_vat_min_dkk,
        sellIncVatMid,
        sellIncVatMax: q.quoted_inc_vat_max_dkk,
        estimatedHoursMin: q.estimated_hours_min,
        estimatedHoursMax: q.estimated_hours_max,
        calendarDaysMin: q.calendar_days_min,
        calendarDaysMax: q.calendar_days_max,
        lineItems: parsedLineItems,
        lessons: lessons.map((l) => ({
          mistakeSummary: l.mistake_summary,
          correctionRule: l.correction_rule,
          adjustmentPct: l.adjustment_pct,
          fixedAdderExVatDkk: l.fixed_adder_ex_vat_dkk,
        })),
      },
      input.isDanish,
    );

    return {
      handled: true,
      intent: 'quote_explanation',
      replyBody: explanation,
      attachments: q.contact_id
        ? [
            {
              type: 'lead',
              id: q.contact_id,
              name: q.contact_name ?? q.service_name ?? 'Tilbud',
              description: `${Math.round(q.quoted_inc_vat_min_dkk).toLocaleString('da-DK')}–${Math.round(q.quoted_inc_vat_max_dkk).toLocaleString('da-DK')} kr. inkl. moms`,
              url: `/portal/leads/${q.contact_id}`,
            },
          ]
        : [],
    };
  }

  // 1. Move a lead in the pipeline: e.g. "flyt Mikkel til qualified" / "move Lars to booked"
  const moveMatch = text.match(
    /^(?:flyt|rykk?e?|sæt|move|set)\s+(.+?)\s+(?:til|to|into)\s+(.+)$/i,
  );
  if (moveMatch) {
    const rawTargetName = moveMatch[1].replace(/^(?:kunde|lead|caller)\s+/i, '').trim();
    const stageInfo = detectTargetStage(moveMatch[2]);
    if (stageInfo && rawTargetName.length >= 2) {
      const matches = await withUser(input.userId, (tx) => tx<Array<{ id: string; full_name: string | null }>>`
        select id, full_name
          from public.contacts
         where tenant_id = ${input.tenantId}
           and lower(coalesce(full_name, '')) like ${`%${rawTargetName.toLowerCase()}%`}
         order by updated_at desc
         limit 3
      `);
      if (matches.length === 0) {
        return {
          handled: true,
          intent: 'pipeline_move',
          replyBody: t(
            `Jeg kunne ikke finde nogen kunde ved navn "${rawTargetName}" i dit arbejdsrum.`,
            `I couldn't find any caller named "${rawTargetName}" in your workspace.`,
          ),
          attachments: [],
        };
      }
      const chosen = matches[0];
      const updated = await updateContact(input.userId, chosen.id, {
        pipelineStage: stageInfo.stage,
      });
      if (updated > 0) {
        void dispatchWebhookEvent(input.tenantId, 'pipeline.stage_changed', {
          contactId: chosen.id,
          pipelineStage: stageInfo.stage,
        });
        return {
          handled: true,
          intent: 'pipeline_move',
          replyBody: t(
            `Klart — jeg har flyttet ${chosen.full_name || rawTargetName} til "${stageInfo.da}" i din pipeline.`,
            `Done — I moved ${chosen.full_name || rawTargetName} to "${stageInfo.en}" in your pipeline.`,
          ),
          attachments: [
            {
              type: 'lead',
              id: chosen.id,
              name: chosen.full_name || rawTargetName,
              description: t(`Nyt stadie: ${stageInfo.da}`, `New stage: ${stageInfo.en}`),
              url: `/portal/leads/${chosen.id}`,
            },
          ],
        };
      }
    }
  }

  // 2. Edit a customer note or save/update a workspace knowledge document
  const noteMatch = text.match(
    /^(?:opdater\s+note|tilføj\s+note|update\s+note|add\s+note|edit\s+note)\s+(?:på|for|on)\s+([^:]+):\s*(.+)$/i,
  );
  if (noteMatch) {
    const rawName = noteMatch[1].trim();
    const noteText = noteMatch[2].trim().slice(0, 4000);
    const matches = await withUser(input.userId, (tx) => tx<Array<{ id: string; full_name: string | null; shared_memory_summary: string | null }>>`
      select id, full_name, shared_memory_summary
        from public.contacts
       where tenant_id = ${input.tenantId}
         and lower(coalesce(full_name, '')) like ${`%${rawName.toLowerCase()}%`}
       order by updated_at desc
       limit 1
    `);
    if (matches.length === 0) {
      return {
        handled: true,
        intent: 'document_edit',
        replyBody: t(
          `Jeg fandt ingen kunde ved navn "${rawName}" i dit arbejdsrum.`,
          `I couldn't find any caller named "${rawName}" in your workspace.`,
        ),
        attachments: [],
      };
    }
    const target = matches[0];
    const nextSummary = target.shared_memory_summary
      ? `${target.shared_memory_summary}\n• ${noteText}`.slice(0, 12000)
      : noteText;
    await updateContact(input.userId, target.id, { sharedMemorySummary: nextSummary });
    return {
      handled: true,
      intent: 'document_edit',
      replyBody: t(
        `Jeg har opdateret noten på ${target.full_name || rawName} i din CRM.`,
        `I updated the note for ${target.full_name || rawName} in your CRM.`,
      ),
      attachments: [
        {
          type: 'lead',
          id: target.id,
          name: target.full_name || rawName,
          description: noteText.slice(0, 120),
          url: `/portal/leads/${target.id}`,
        },
      ],
    };
  }

  const docEditMatch = text.match(
    /^(?:opdater\s+dokument|tilføj\s+dokument|gem\s+dokument|update\s+document|save\s+document|edit\s+document)\s+([^:]+):\s*(.+)$/i,
  );
  if (docEditMatch) {
    const title = docEditMatch[1].trim().slice(0, 140);
    const content = docEditMatch[2].trim().slice(0, 8000);
    const saved = await withUser(input.userId, async (tx) => {
      const existing = await tx<Array<{ id: string }>>`
        select id
          from public.knowledge_items
         where tenant_id = ${input.tenantId}
           and lower(title) = ${title.toLowerCase()}
         limit 1
      `;
      if (existing.length > 0) {
        await tx`
          update public.knowledge_items
             set content = ${content}, updated_at = now()
           where id = ${existing[0].id} and tenant_id = ${input.tenantId}
        `;
        return { id: existing[0].id, updated: true };
      }
      const inserted = await tx<Array<{ id: string }>>`
        insert into public.knowledge_items (tenant_id, title, content, category, priority)
        values (${input.tenantId}, ${title}, ${content}, 'workspace_doc', 5)
        returning id
      `;
      return { id: inserted[0]?.id ?? 'doc', updated: false };
    });
    return {
      handled: true,
      intent: 'document_edit',
      replyBody: saved.updated
        ? t(`Jeg har opdateret dokumentet "${title}" i din vidensbase.`, `I updated the document "${title}" in your workspace knowledge base.`)
        : t(`Jeg har gemt det nye dokument "${title}" i din vidensbase.`, `I saved the new document "${title}" in your workspace knowledge base.`),
      attachments: [
        {
          type: 'document',
          id: saved.id,
          name: title,
          description: content.slice(0, 120),
          url: '/portal/settings',
        },
      ],
    };
  }

  // 3. Fetch workspace files, cost sheets, offers, customer photos & knowledge docs
  const asksForFiles =
    /\b(filer|fil|dokument|dokumenter|prisliste|tilbud|billeder|fotos|video|files|file|document|documents|offers|photos|media)\b/i.test(
      lower,
    ) &&
    /\b(vis|hent|find|send|søg|list|show|fetch|get|open|search)\b/i.test(lower);

  if (asksForFiles) {
    const [costDocs, knowledgeDocs, mediaFiles, offers] = await withUser(input.userId, (tx) =>
      Promise.all([
        tx<Array<{ id: string; file_name: string; document_type: string; row_count: number; parse_status: string }>>`
          select id, file_name, document_type, row_count, parse_status
            from public.tenant_cost_documents
           where tenant_id = ${input.tenantId}
           order by created_at desc
           limit 5
        `,
        tx<Array<{ id: string; title: string; content: string }>>`
          select id, title, content
            from public.knowledge_items
           where tenant_id = ${input.tenantId}
           order by updated_at desc
           limit 5
        `,
        tx<Array<{ id: string; contact_id: string; file_name: string; description: string | null }>>`
          select id, contact_id, file_name, description
            from public.contact_media
           where tenant_id = ${input.tenantId}
           order by created_at desc
           limit 5
        `,
        tx<Array<{ id: string; title: string; status: string; total_inc_vat_dkk: number }>>`
          select id, title, status, total_inc_vat_dkk::float8
            from public.formal_offers
           where tenant_id = ${input.tenantId}
           order by created_at desc
           limit 5
        `.catch(() => [] as Array<{ id: string; title: string; status: string; total_inc_vat_dkk: number }>),
      ]),
    );

    const attachments: TenantCopilotAttachment[] = [];
    for (const d of costDocs) {
      attachments.push({
        type: 'cost_sheet',
        id: d.id,
        name: d.file_name,
        description: `${d.document_type} (${d.row_count} ${t('linjer', 'rows')}, ${d.parse_status})`,
        url: '/portal/settings',
      });
    }
    for (const k of knowledgeDocs) {
      attachments.push({
        type: 'document',
        id: k.id,
        name: k.title,
        description: k.content.slice(0, 120),
        url: '/portal/settings',
      });
    }
    for (const m of mediaFiles) {
      const signed = signMediaUploadToken(input.tenantId, m.contact_id);
      attachments.push({
        type: 'photo',
        id: m.id,
        name: m.file_name,
        description: m.description ?? t('Kundemedie', 'Customer media'),
        url: `/api/media/file/${m.id}?token=${signed}`,
      });
    }
    for (const o of offers) {
      attachments.push({
        type: 'offer',
        id: o.id,
        name: o.title,
        description: `${o.status} · ${Math.round(o.total_inc_vat_dkk).toLocaleString('da-DK')} kr. inkl. moms`,
        url: '/portal/leads',
      });
    }

    if (attachments.length === 0) {
      return {
        handled: true,
        intent: 'files',
        replyBody: t(
          'Der ligger ingen uploadede filer, dokumenter eller tilbud i dit arbejdsrum endnu.',
          'There are no uploaded files, documents, or offers in your workspace yet.',
        ),
        attachments: [],
      };
    }

    return {
      handled: true,
      intent: 'files',
      replyBody: t(
        `Her er dine seneste filer og dokumenter i arbejdsrummet (${costDocs.length} prisark, ${knowledgeDocs.length} dokumenter, ${mediaFiles.length} billeder/videoer, ${offers.length} tilbud). Skriv "opdater dokument Navn: nyt indhold" eller "flyt Navn til kvalificeret", hvis jeg skal redigere noget for dig.`,
        `Here are your latest workspace files and documents (${costDocs.length} cost sheets, ${knowledgeDocs.length} documents, ${mediaFiles.length} media files, ${offers.length} offers). Say "update document Name: new text" or "move Name to qualified" if you want me to edit anything for you.`,
      ),
      attachments: attachments.slice(0, 10),
    };
  }

  // 3b. Live Web Research + AI Reasoning + Save Resource to Workspace Knowledge Base
  const directResearchUrlMatch = text.match(/https:\/\/[^\s<>"]+/i);
  const asksForWebResearch =
    /\b(research|look\s+up|search\s+(?:online|the\s+web|internet)|check\s+(?:online|current\s+price)|find\s+(?:online|supplier|material\s+price)|undersøg|slå\s+op(?:\s+på\s+nettet)?|søg\s+på\s+nettet|find\s+(?:materialepris|leverandør|regler))\b/i.test(
      text,
    ) ||
    (Boolean(directResearchUrlMatch) && !/(?:g\.page|google\.com\/maps|maps\.app\.goo\.gl)/i.test(directResearchUrlMatch![0]));

  if (asksForWebResearch) {
    const directUrl = directResearchUrlMatch ? directResearchUrlMatch[0] : null;
    const autoSave = /\b(and\s+save|save\s+it|save\s+to|og\s+gem|gem\s+det|gem\s+i)\b/i.test(text);
    const research = await runLiveWebResearch({
      query: text,
      directUrl,
      isDanish: input.isDanish,
    });

    if (!research.ok) {
      return {
        handled: true,
        intent: 'web_research',
        replyBody: research.summary,
        attachments: [],
      };
    }

    const findingsBlock =
      research.keyFindings.length > 0
        ? `\n\n${research.keyFindings.map((item) => `• ${item}`).join('\n')}`
        : '';
    const sourcesBlock =
      research.sources.length > 0
        ? `\n\n${t('Kilder:', 'Sources:')}\n${research.sources.map((s) => `• ${s.title} — ${s.url}`).join('\n')}`
        : '';

    if (autoSave) {
      const inserted = await withUser(input.userId, (tx) => tx<Array<{ id: string }>>`
        insert into public.knowledge_items (tenant_id, title, content, category, priority)
        values (
          ${input.tenantId}::uuid,
          ${research.suggestedKnowledgeTitle.slice(0, 120)},
          ${research.suggestedKnowledgeContent.slice(0, 4000)},
          'researched_resource',
          7
        )
        returning id
      `).catch(() => []);

      return {
        handled: true,
        intent: 'web_research',
        replyBody: `${research.summary}${findingsBlock}${sourcesBlock}\n\n${t(
          `Gemt i din vidensbase som "${research.suggestedKnowledgeTitle}", så din tale-AI, chat og tilbudsagent bruger det fremover.`,
          `Saved to your workspace knowledge base as "${research.suggestedKnowledgeTitle}" so your Voice AI, Website Chat, and Quote Engine use it going forward.`,
        )}`,
        attachments: [
          {
            type: 'document',
            id: inserted[0]?.id ?? 'researched',
            name: research.suggestedKnowledgeTitle,
            description: research.summary.slice(0, 120),
            url: '/portal/settings',
          },
        ],
      };
    }

    await withUser(input.userId, async (tx) => {
      await tx`
        update public.knowledge_items
           set is_active = false, updated_at = now()
         where tenant_id = ${input.tenantId}::uuid
           and category = 'pending_ai_confirmation'
           and is_active = true
      `;
      await tx`
        insert into public.knowledge_items (tenant_id, title, content, category, priority)
        values (
          ${input.tenantId}::uuid,
          ${`Pending confirmation: save_researched_resource`},
          ${JSON.stringify({
            kind: 'save_researched_resource',
            label: research.suggestedKnowledgeTitle,
            note: research.suggestedKnowledgeContent,
            outcome: t(
              `Ressourcen "${research.suggestedKnowledgeTitle}" er gemt i din vidensbase og aktiv for din AI.`,
              `Saved "${research.suggestedKnowledgeTitle}" to your workspace knowledge base so your AI uses it going forward.`,
            ),
          })},
          'pending_ai_confirmation',
          9
        )
      `;
    });

    return {
      handled: true,
      intent: 'web_research',
      replyBody: `${research.summary}${findingsBlock}${sourcesBlock}\n\n${t(
        `Vil du gemme dette i din vidensbase som "${research.suggestedKnowledgeTitle}"? Svar blot "Bekræft".`,
        `Want me to save this into your workspace knowledge base as "${research.suggestedKnowledgeTitle}" so your AI remembers it? Just reply "Confirm".`,
      )}`,
      attachments: [],
    };
  }

  // 3c. Owner-Only Post-Site-Visit Quote Builder (exclusively inside the contractor's private portal)
  // e.g. "Build a quote for Mikkel: 8 m2 bathroom renovation, standard" or "Lav tilbud til Mikkel: 8 m2 badeværelse"
  const ownerQuoteMatch = text.match(
    /^(?:build\s+(?:a\s+)?quote|create\s+(?:a\s+)?quote|draft\s+(?:a\s+)?quote|quote|lav\s+(?:et\s+)?tilbud|byg\s+(?:et\s+)?tilbud|beregn\s+(?:et\s+)?tilbud)\s+(?:for|til|på)\s+([^:]+?)(?::\s*(.+))?$/i,
  );
  if (ownerQuoteMatch) {
    const rawTarget = ownerQuoteMatch[1].trim();
    const siteNotes = (ownerQuoteMatch[2] ?? text).trim();
    const m2Match = siteNotes.match(/(\d+(?:[.,]\d+)?)\s*(?:m2|m²|kvm|kvadratmeter|hours?|timer)/i);
    const scopeValue = m2Match ? Number(m2Match[1].replace(',', '.')) : null;
    const finishTier: 'budget' | 'standard' | 'premium' = /\b(premium|luksus|high[- ]?end)\b/i.test(siteNotes)
      ? 'premium'
      : /\b(budget|basis|billig)\b/i.test(siteNotes)
        ? 'budget'
        : 'standard';

    const [contactMatches, templates] = await withUser(input.userId, (tx) =>
      Promise.all([
        tx<Array<{ id: string; full_name: string | null; phone_number: string | null; shared_memory_summary: string | null }>>`
          select id, full_name, phone_number, shared_memory_summary
            from public.contacts
           where tenant_id = ${input.tenantId}::uuid
             and lower(coalesce(full_name, '')) like ${`%${rawTarget.toLowerCase()}%`}
           order by updated_at desc
           limit 1
        `.catch(() => []),
        tx<Array<{ catalog_item_id: string; name: string; trade_type: string }>>`
          select catalog_item_id, name, trade_type
            from public.trade_job_templates
           where tenant_id = ${input.tenantId}::uuid
             and is_active = true
           limit 25
        `.catch(() => []),
      ]),
    );

    const lead = contactMatches[0] ?? null;
    const contextText = `${siteNotes} ${lead?.shared_memory_summary ?? ''}`;
    const matchedTemplate =
      templates.find((tpl) =>
        contextText.toLowerCase().includes(tpl.name.toLowerCase()) ||
        contextText.toLowerCase().includes(tpl.catalog_item_id.toLowerCase()),
      ) ??
      templates.find((tpl) =>
        /(?:bad|bath|vådrum)/i.test(contextText) && /(?:bad|bath)/i.test(`${tpl.name} ${tpl.catalog_item_id}`),
      ) ??
      templates[0] ??
      null;

    const matRecs = getContractorMaterialRecommendations(`${matchedTemplate?.name ?? ''} ${contextText}`);
    const unitQuote = matchedTemplate
      ? await tryCalculateTenantUnitEconomics(input.tenantId, {
          catalogItemId: matchedTemplate.catalog_item_id,
          scopeValue: Number.isFinite(scopeValue) ? scopeValue : null,
          finishTier,
          recomputeLaborFromOk25: true,
        }).catch(() => null)
      : null;

    const matLines = matRecs.map((m) =>
      input.isDanish
        ? `• ${m.tierLabelDa}: ${m.brandsAndSpecsDa} (${m.relativePriceNoteDa}) — Tip: ${m.contractorTipDa}`
        : `• ${m.tierLabelEn}: ${m.brandsAndSpecsEn} (${m.relativePriceNoteEn}) — Tip: ${m.contractorTipEn}`,
    );

    const priceBlock = unitQuote
      ? buildContractorQuoteExplanation(
          {
            serviceName: unitQuote.serviceName,
            catalogItemId: unitQuote.catalogItemId,
            scopeValue: unitQuote.scopeValue,
            pricingUnit: unitQuote.pricingUnit,
            contactName: lead?.full_name ?? rawTarget,
            materialsCostExVat: unitQuote.costsExVatDkk.materials,
            laborCostExVat: unitQuote.costsExVatDkk.labor,
            fleetCostExVat: unitQuote.costsExVatDkk.fleet,
            subcontractorsCostExVat: unitQuote.costsExVatDkk.subcontractors,
            overheadCostExVat: unitQuote.costsExVatDkk.overhead,
            totalCogsExVat: unitQuote.costsExVatDkk.totalCogs,
            targetGrossMargin: unitQuote.economics.targetGrossMargin,
            projectedGrossProfitExVat: unitQuote.economics.projectedGrossProfitDkk,
            sellExVatMid: unitQuote.economics.sellPriceExVatMidDkk,
            sellIncVatMin: unitQuote.economics.sellPriceIncVatMinDkk,
            sellIncVatMid: unitQuote.economics.sellPriceIncVatMidDkk,
            sellIncVatMax: unitQuote.economics.sellPriceIncVatMaxDkk,
            estimatedHoursMin: unitQuote.duration.estimatedHoursMin,
            estimatedHoursMax: unitQuote.duration.estimatedHoursMax,
            calendarDaysMin: unitQuote.duration.calendarDaysMin,
            calendarDaysMax: unitQuote.duration.calendarDaysMax,
            contingencyPct: unitQuote.riskAndContingency.contingencyPct,
            lineItems: unitQuote.lineItems,
          },
          input.isDanish,
        )
      : [
          t(
            `🛠️ Ejer-tilbudsbygger til ${lead?.full_name ?? rawTarget} (efter besigtigelse)`,
            `🛠️ Owner Quote Builder for ${lead?.full_name ?? rawTarget} (post site-visit)`,
          ),
          t(
            `Registrerede noter: ${siteNotes}${lead?.shared_memory_summary ? `\nKundehukommelse: ${lead.shared_memory_summary.slice(0, 300)}` : ''}`,
            `Site-visit notes: ${siteNotes}${lead?.shared_memory_summary ? `\nQualified customer dossier: ${lead.shared_memory_summary.slice(0, 300)}` : ''}`,
          ),
          '',
          t('Anbefalede materialepakker til tilbuddet:', 'Recommended material options for your offer:'),
          ...matLines,
        ].join('\n');

    return {
      handled: true,
      intent: 'owner_quote_builder',
      replyBody: priceBlock,
      attachments: lead
        ? [
            {
              type: 'lead',
              id: lead.id,
              name: lead.full_name ?? rawTarget,
              description: t('Åbn kundekort for at sende formelt skriftligt tilbud', 'Open lead dossier to review & send formal offer'),
              url: `/portal/leads/${lead.id}`,
            },
          ]
        : [],
    };
  }

  // 4. Hybrid fallback: strict 7-tool LLM intent router for messy natural-language requests
  const routed = await routeMessyContractorIntentWithLlm(text, new Date().toISOString());
  if (routed) {
    const mappedKind =
      routed.tool === 'block_calendar_time'
        ? 'verbal_booking_block'
        : routed.tool === 'toggle_auto_reply'
          ? routed.autoReplyEnabled === false
            ? 'pause_workspace'
            : 'resume_workspace'
          : 'holiday_or_booked';
    const fallbackWindow =
      mappedKind === 'verbal_booking_block' && (!routed.startIso || !routed.endIso)
        ? parseScheduleBlockWindow(text)
        : null;
    const startIso = routed.startIso ?? fallbackWindow?.startIso;
    const endIso = routed.endIso ?? fallbackWindow?.endIso;
    const label = routed.label ?? fallbackWindow?.label;
    const outcomeText = t(
      routed.outcomeDa ?? `Jeg opdaterer din profil ud fra din besked: "${text.slice(0, 180)}".`,
      routed.outcomeEn ?? `I will apply this update to your live workspace: "${text.slice(0, 180)}".`,
    );

    await withUser(input.userId, async (tx) => {
      await tx`
        update public.knowledge_items
           set is_active = false, updated_at = now()
         where tenant_id = ${input.tenantId}::uuid
           and category = 'pending_ai_confirmation'
           and is_active = true
      `;
      await tx`
        insert into public.knowledge_items (tenant_id, title, content, category, priority)
        values (
          ${input.tenantId}::uuid,
          ${`Pending confirmation: ${mappedKind}`},
          ${JSON.stringify({
            kind: mappedKind,
            note: (routed.note ?? text).slice(0, 400),
            outcome: outcomeText,
            ...(startIso && endIso ? { startIso, endIso, label } : {}),
          })},
          'pending_ai_confirmation',
          9
        )
      `;
    });

    return {
      handled: true,
      intent: 'routine_confirm_request',
      replyBody: t(
        `${outcomeText}\n\nSvar blot "Bekræft", så udfører jeg det med det samme.`,
        `${outcomeText}\n\nJust reply "Confirm" and I will apply this right away.`,
      ),
      attachments: [],
    };
  }

  return null;
}
