import { settingsAction } from './settings-action';
import { scalixPricing } from './owner-turn';
import { receptionistKnowledgeTitles } from '@/lib/receptionist-onboarding';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withUser } from '@/lib/db/client';
import { insertBooking } from '@/lib/db/calendar';
import { updateContact } from '@/lib/db/mutations';
import { signMediaUploadToken } from '@/lib/media/tokens';
import { signReviewToken } from '@/lib/review/tokens';
import { getCompletedServiceJobForReviewRecord } from '@/lib/db/trusted-records';
import { dispatchWebhookEvent } from '@/lib/webhooks';
import { inferenceJson, isLiveKitInferenceConfigured, quoteInferenceOptions } from '@/lib/ai/inference';
import { isLiveWebSearchConfigured, runLiveWebResearch } from '@/lib/ai/web-research';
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
    | 'pricing'
    | 'files'
    | 'pipeline_move'
    | 'pipeline_todo'
    | 'document_edit'
    | 'boundary_refusal'
    | 'quote_explanation'
    | 'quote_lesson_saved'
    | 'quote_lessons_list'
    | 'onboarding_guide'
    | 'onboarding_capture'
    | 'onboarding_status'
    | 'settings_preview'
    | 'routine_confirm_request'
    | 'routine_confirmed'
    | 'web_research'
    | 'owner_quote_builder'
    | 'owner_rate_updated'
    | 'auto_review_toggled'
    | 'review_link'
    | 'owner_preference_saved'
    | 'owner_book_list'
    | 'owner_book_forgot';
  revision?: string;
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

export type ReviewLinkCompletionState = 'ready' | 'can_complete_job' | 'needs_completed_job';

/**
 * Decides what the owner can do when they ask for a review link.
 * A completed service_jobs row is always required before a link can be minted;
 * a won lead or an accepted/completed contractor quote lets us offer to create one.
 */
export function reviewLinkCompletionState(input: {
  hasCompletedJob: boolean;
  pipelineStage: string | null;
  hasCompletedQuote: boolean;
}): ReviewLinkCompletionState {
  if (input.hasCompletedJob) return 'ready';
  if (input.pipelineStage === 'closed_won' || input.hasCompletedQuote) return 'can_complete_job';
  return 'needs_completed_job';
}

export function reviewLinkPoliteMessage(isDanish: boolean): string {
  return isDanish
    ? 'Hej! Tak fordi vi måtte hjælpe dig. Var arbejdet og kommunikationen som forventet? Hvis du har 20 sekunder, må du meget gerne dele en ærlig anmeldelse her. Din tekst gemmes hos os, og hvis du også vil skrive den på Google, åbner vi Googles anmeldelsesside — teksten skal du selv indsætte der:'
    : 'Hi! Thank you for choosing us. Was the work and communication on point? If you have 20 seconds, we would truly appreciate an honest review here. Your text is saved with us; if you also want to post it on Google we open Google’s review page, where you paste it yourself:';
}

/** Ask-first reply: never claims that anything has been sent. */
export function reviewLinkAskReply(
  isDanish: boolean,
  state: Exclude<ReviewLinkCompletionState, 'needs_completed_job'>,
): string {
  if (state === 'can_complete_job') {
    return isDanish
      ? 'Skal jeg gøre anmeldelseslinket klar til at sende? Kunden er markeret som Vundet (eller har et accepteret tilbud), men der er ingen afsluttet opgave endnu - så markerer jeg opgaven som udført først. Svar "Bekræft". Intet sendes automatisk; du sender eller deler linket selv.'
      : 'Should I prepare the review link to send? This customer is marked Won (or has an accepted quote) but has no completed job, so I will mark the job completed first. Reply "Confirm". Nothing is sent automatically - you send or share the link yourself.';
  }
  return isDanish
    ? 'Skal jeg gøre anmeldelseslinket klar til at sende? Svar "Bekræft", så forbereder jeg beskeden og linket. Intet sendes automatisk - du sender eller deler det selv.'
    : 'Should I prepare the review link to send? Reply "Confirm" and I will prepare the message and link. Nothing is sent automatically - you send or share it yourself.';
}

// A review-link ask is a verb ("send", "sende", "lav", "prepare"...) followed by
// the review noun. It must match inside a longer sentence and after an @mention.
const REVIEW_LINK_REQUEST_RE =
  /\b(?:send(?:e|t)?|lav(?:e)?|opret(?:te)?|giv(?:e)?|del(?:e)?|forbered(?:e)?|prepare|create|make|share|get)\b[\s\S]{0,80}\b(?:review[\s-]*link|anmeldelseslink(?:et)?|google[\s-]*review|anmeldelse(?:n|r)?)\b/i;

export function isReviewLinkRequest(message: string): boolean {
  return REVIEW_LINK_REQUEST_RE.test(message);
}

// The tagged customer (@Name) stops before the next verb; a plain name is the
// trailing "til <name>" phrase. Both are only hints - the DB decides the match.
const REVIEW_CONTACT_TAG_RE =
  /@([^\s@]+(?:\s+[^\s@]+)*?)(?=\s+(?:send|lav|opret|giv|del|forbered|prepare|create|make|share|get|kan|vil|please|can|could)\b|$)/i;
const REVIEW_CONTACT_NAMED_RE = /\b(?:til|to|for)\s+([^.,!?;\n]+?)\s*[.!?]?\s*$/i;

export function reviewLinkContactHint(message: string): string | null {
  const tag = message.match(REVIEW_CONTACT_TAG_RE);
  const named = tag ? null : message.match(REVIEW_CONTACT_NAMED_RE);
  const raw = tag?.[1] ?? named?.[1] ?? null;
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .replace(/^@+/, '')
    .replace(/^(?:kunden|kunde|customer|caller|lead|kontakten|contact)\s+/i, '')
    .replace(/[.,!?;:]+$/, '')
    .trim();
  return cleaned.length >= 2 ? cleaned : null;
}

export function reviewLinkNeedsCompletedJobReply(isDanish: boolean): string {
  return isDanish
    ? 'Der er ingen afsluttet opgave på kundens profil endnu. Markér opgaven som udført der, og bed mig derefter om anmeldelseslinket.'
    : 'There is no completed job on this customer’s profile yet. Mark the job completed there, then ask me for the review link.';
}

export function reviewLinkPreparedReply(
  isDanish: boolean,
  jobWasCreated: boolean,
  reviewPath: string,
): string {
  const lead = jobWasCreated
    ? isDanish
      ? 'Opgaven er nu markeret som udført, og her er den forberedte anmeldelsesbesked:'
      : 'The job is now marked completed, and here is the prepared review message:'
    : isDanish
      ? 'Her er den forberedte anmeldelsesbesked:'
      : 'Here is the prepared review message:';
  return `${lead}\n\n"${reviewLinkPoliteMessage(isDanish)}"\n\n${reviewPath}\n\n${
    isDanish
      ? 'Intet er sendt - kopiér eller del beskeden og linket selv.'
      : 'Nothing has been sent - copy or share the message and link yourself.'
  }`;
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
      ...quoteInferenceOptions(message),
    });
    const parsed = ContractorToolRouteSchema.safeParse(raw);
    if (!parsed.success || parsed.data.tool === 'none') return null;
    return parsed.data;
  } catch {
    return null;
  }
}

/**
 * Parses standing contractor rules like "Use this: Always include scaffolding",
 * "Remember this for tiles: We use Alfix Pro", or "Always use Unidrain".
 * Returns a normalized title so repeat updates overwrite instead of duplicating.
 */
export function parseOwnerBookInstruction(
  text: string,
): { title: string; rule: string } | null {
  const clean = text.trim();
  if (clean.length < 8 || clean.length > 1500) return null;

  const scopedMatch = clean.match(
    /^(?:use\s+this|remember\s+this|save\s+this|note\s+this|from\s+now\s+on|brug\s+dette|husk\s+dette|gem\s+dette|fremover)(?:\s+(?:for|on|about|til|på|om)\s+([^:\-]{2,60}))?\s*[:\-]\s*(.+)$/i,
  );
  if (scopedMatch) {
    const rawTopic = scopedMatch[1]?.trim();
    const rule = scopedMatch[2].trim().slice(0, 1200);
    if (rule.length < 4) return null;
    const topicSlug = rawTopic
      ? rawTopic.slice(0, 60)
      : rule
          .replace(/^(?:always|never|use|we|altid|aldrig|brug|vi)\s+/i, '')
          .split(/[.,;!?]/)[0]
          .trim()
          .slice(0, 48) || 'General';
    return {
      title: `Preference: ${topicSlug}`,
      rule,
    };
  }

  const standingMatch = clean.match(
    /^(?:always|never|from\s+now\s+on|altid|aldrig|fremover)\s+(?:use|include|prefer|quote|add|mention|avoid|skip|brug|medtag|tilbyd|undgå)\s+(.+)$/i,
  );
  if (standingMatch) {
    const rule = clean.slice(0, 1200);
    const topicSlug =
      standingMatch[1]
        .split(/[.,;!?]/)[0]
        .trim()
        .slice(0, 48) || 'Standing Rule';
    return {
      title: `Preference: ${topicSlug}`,
      rule,
    };
  }

  return null;
}

const TRADE_MATCH_GROUPS: ReadonlyArray<[RegExp, RegExp]> = [
  [/(?:bad|bath|vådrum|wetroom|flis)/i, /(?:bad|bath|vådrum|wetroom|flis)/i],
  [/(?:tag|roof|tagpap|tegl|kvist)/i, /(?:tag|roof|tagpap|tegl)/i],
  [/(?:mal|paint|spartel|facade|wall)/i, /(?:mal|paint|spartel|facade)/i],
  [/(?:vvs|plumb|rør|varme|varmepumpe|fjernvarme|boiler|heat)/i, /(?:vvs|plumb|rør|varme|heat)/i],
  [/(?:el|electric|tavle|ladeboks|stikkontakt|belysning)/i, /(?:el|electric|tavle|ladeboks)/i],
  [/(?:køkken|kitchen|gulv|floor|tømrer|carpenter|vindue|window|terrasse)/i, /(?:køkken|kitchen|gulv|floor|tømrer|carpenter|vindue|window)/i],
];

/**
 * Matches a tenant trade template strictly by name, catalog ID, or trade keywords.
 * Never silently falls back to templates[0] for unrelated out-of-the-blue jobs.
 */
export function matchTradeTemplateForContext<
  T extends { catalog_item_id: string; name: string; trade_type: string },
>(templates: readonly T[], contextText: string): T | null {
  const lower = contextText.toLowerCase();
  const direct = templates.find(
    (tpl) =>
      lower.includes(tpl.name.toLowerCase()) ||
      lower.includes(tpl.catalog_item_id.toLowerCase()),
  );
  if (direct) return direct;

  for (const [ctxRe, tplRe] of TRADE_MATCH_GROUPS) {
    if (ctxRe.test(lower)) {
      const matched = templates.find((tpl) =>
        tplRe.test(`${tpl.name} ${tpl.catalog_item_id} ${tpl.trade_type}`),
      );
      if (matched) return matched;
    }
  }
  return null;
}

/**
 * Detects out-of-the-blue technical, material, supplier, or regulation questions
 * that are not internal CRM/metrics queries so the copilot can research live.
 */
export function looksLikeOutOfTheBlueResearchQuestion(text: string): boolean {
  const clean = text.trim();
  if (clean.length < 12 || clean.length > 500) return false;
  const isInternalMetricOrCrm =
    /\b(leads?|callers?|calls?|messages?|pipeline|metrics|stats|overview|opening\s+hours|opkald|kunder|beskeder|overblik|åbningstid)\b/i.test(
      clean,
    );
  if (isInternalMetricOrCrm) return false;
  const hasQuestionShape = /\?|^(?:what|how|which|where|can|is|are|does|hvad|hvordan|hvilke|hvor|kan|er|må)\b/i.test(clean);
  const hasTradeOrCodeSignal =
    /\b(br18|byg|asbest|asbestos|va[- ]?godkend|mk[- ]?godkend|ok25|material|brand|supplier|stark|ao|xl[- ]?byg|flügger|alfix|lip|unidrain|grundfos|danfoss|cost|price|pris|lov|regel|krav|regulation|code|insulation|isolering|membrane|membran|tile|roof|heat\s+pump|varmepumpe|charger|ladeboks)\b/i.test(
      clean,
    );
  return hasQuestionShape && hasTradeOrCodeSignal;
}

/**
 * Strictly tenant-scoped (RLS via withUser) personal AI actions for the client portal.
 * Uses only RLS-enforced user connections and can never read or modify agency-level tables or other tenants.
 */
export interface CustomQuoteMeasurementPref {
  projectType: string;
  questions: string[];
}

export function parseCustomQuotePrefContent(raw: string, fallbackTitle: string): CustomQuoteMeasurementPref {
  try {
    const parsed = JSON.parse(raw) as { projectType?: string; questions?: string[] };
    if (parsed && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
      return {
        projectType: (parsed.projectType || fallbackTitle).trim(),
        questions: parsed.questions.map((q) => String(q).trim()).filter(Boolean),
      };
    }
  } catch {}
  const lines = raw
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    projectType: fallbackTitle.trim(),
    questions: lines.length > 0 ? lines : [raw.trim()],
  };
}

function parseQuoteMeasurementPreferenceInstruction(
  text: string,
): { projectType: string; questions: string[] } | null {
  const patterns = [
    /^(?:add|save|teach|set|update)\s+(?:a\s+)?(?:quote\s+)?(?:measurement|measure|project)\s+(?:preference|rule|questions?)\s+(?:for|on)\s+([^:,-]+?)\s*[:,-]\s*(.+)$/i,
    /^(?:tilføj|gem|lær|opdater|sæt)\s+(?:en\s+)?(?:tilbuds-?)?(?:målepræference|mål|projekttype)\s+(?:for|til|på)\s+([^:,-]+?)\s*[:,-]\s*(.+)$/i,
    /^(?:for|when\s+quoting|ved\s+tilbud\s+på)\s+([^:,-]{2,50}?)\s*,\s*(?:always\s+)?(?:ask(?:\s+for)?|measure|spørg(?:\s+om)?|mål)\s+(.+)$/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (!m) continue;
    const projectType = m[1].trim();
    const rawQuestions = m[2]
      .replace(/^(?:always\s+)?(?:ask(?:\s+for)?|measure|spørg(?:\s+om)?|mål)\s+/i, '')
      .trim();
    const questions = rawQuestions
      .split(/\s*(?:,|;|\band\b|\bog\b|\n)\s*/i)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    if (projectType.length >= 2 && questions.length > 0) {
      return { projectType, questions };
    }
  }
  return null;
}

function buildMeasurementPromptForProjectType(
  contextText: string,
  matchedTemplateName: string | null,
  targetName: string,
  isDanish: boolean,
  customPrefs: CustomQuoteMeasurementPref[] = [],
): string {
  const t = (da: string, en: string) => (isDanish ? da : en);
  const lower = `${matchedTemplateName ?? ''} ${contextText}`.toLowerCase();

  // Check if the business owner has taught a custom project type / measurement preference
  const matchedCustom = customPrefs.find((pref) => {
    const needle = pref.projectType.toLowerCase().trim();
    return needle.length >= 2 && (lower.includes(needle) || needle.includes((matchedTemplateName ?? '').toLowerCase() || '__none__'));
  });

  if (matchedCustom) {
    const formattedQuestions = matchedCustom.questions.map((q, idx) => `${idx + 1}. ${q}`);
    return [
      t(
        `📐 Jeg kan se projekttypen: **${matchedCustom.projectType}**${targetName ? ` til ${targetName}` : ''} *(lært fra dine præferencer)*.`,
        `📐 Detected project type: **${matchedCustom.projectType}**${targetName ? ` for ${targetName}` : ''} *(learned from your Quote Agent preferences)*.`,
      ),
      t(
        'For at lave tilbuddet mangler jeg disse mål:',
        'To build the quote, please share these measurements:',
      ),
      '',
      ...formattedQuestions,
      '',
      t(
        `Skriv blot svarene (f.eks. "25 m², ..."), så beregner jeg tilbuddet med det samme.`,
        `Just reply with those numbers, and I'll calculate the full quote right away.`,
      ),
    ].join('\n');
  }

  let projectLabel = matchedTemplateName || t('Generelt projekt', 'General project');
  let questions: string[];
  let example: string;

  if (/(badevær|bad\b|køkken|flise|vådrum|bathroom|kitchen|tile|wetroom)/i.test(lower)) {
    projectLabel = matchedTemplateName || t('Badeværelse / Køkken / Fliser', 'Bathroom / Kitchen / Tiling');
    questions = [
      t('1. Hvor mange m² drejer det sig om (gulv/vægge)?', '1. How many m² is the floor/tiled wall area?'),
      t('2. Skal VVS eller el flyttes, eller bliver det samme sted?', '2. Do plumbing or electrical outlets need moving?'),
      t('3. Hvilket niveau ønsker kunden (Budget, Standard eller Premium)?', '3. What finish tier do they want (Budget, Standard, or Premium)?'),
    ];
    example = t(`Lav tilbud til ${targetName || 'kunden'}: 12 m² badeværelse, standard`, `Build quote for ${targetName || 'customer'}: 12 m2 bathroom, standard`);
  } else if (/(tag\b|tagrens|facade|maling|puds|roof|paint|facade)/i.test(lower)) {
    projectLabel = matchedTemplateName || t('Tag / Facade / Maling', 'Roofing / Facade / Painting');
    questions = [
      t('1. Hvor mange m² tag eller facade skal laves?', '1. Roughly how many m² is the roof or facade?'),
      t('2. Hvor mange etager er huset (kræver det stillads/lift)?', '2. How many floors is the building (scaffolding/lift access)?'),
      t('3. Hvad år er huset fra (vigtigt ved evt. asbest/eternit før 1990)?', '3. What year was the building built (for pre-1990 eternit/asbestos check)?'),
    ];
    example = t(`Lav tilbud til ${targetName || 'kunden'}: 140 m² tagrensning, standard`, `Build quote for ${targetName || 'customer'}: 140 m2 roof cleaning, standard`);
  } else if (/(gulv|terrasse|tømrer|vindue|dør|hegn|floor|deck|terrace|window|door|carpentr)/i.test(lower)) {
    projectLabel = matchedTemplateName || t('Tømrer / Gulv / Terrasse / Vinduer', 'Carpentry / Flooring / Terrace / Windows');
    questions = [
      t('1. Hvor mange m², meter eller antal stk. (f.eks. vinduer/døre)?', '1. How many m², linear meters, or units (windows/doors)?'),
      t('2. Hvilket materiale eller træsort skal bruges?', '2. Which material or wood finish do they prefer?'),
      t('3. Skal gammelt materiale fjernes og køres væk først?', '3. Does old material need to be removed and disposed of first?'),
    ];
    example = t(`Lav tilbud til ${targetName || 'kunden'}: 35 m² træterrasse, standard`, `Build quote for ${targetName || 'customer'}: 35 m2 wooden terrace, standard`);
  } else if (/(el\b|elektri|vvs|varme|rør|tavle|kloak|electric|plumb|hvac)/i.test(lower)) {
    projectLabel = matchedTemplateName || t('El / VVS / Installation', 'Electrical / Plumbing / HVAC');
    questions = [
      t('1. Hvor mange udtag/enheder (stk.) eller meter rør/kabel?', '1. How many outlets/fixtures (units) or meters of pipe/cable?'),
      t('2. Hvilken etage og hvordan er adgangen til tavle/installationer?', '2. Which floor, and how is access to the panel/pipes?'),
      t('3. Er der fejlstrøm/gamle installationer der skal opgraderes?', '3. Are there older installations that need upgrading?'),
    ];
    example = t(`Lav tilbud til ${targetName || 'kunden'}: 8 stk. udtag, 6 timer`, `Build quote for ${targetName || 'customer'}: 8 outlets, 6 hours`);
  } else {
    questions = [
      t('1. Hvad er den cirka størrelse (m², meter, stk. eller forventede timer)?', '1. What is the approximate size (m², meters, units, or estimated hours)?'),
      t('2. Hvilket materialevalg/niveau (Budget, Standard eller Premium)?', '2. What finish level (Budget, Standard, or Premium)?'),
      t('3. Er der særlige adgangsforhold (etage, parkering, nedrivning)?', '3. Any special access or prep notes (floor, parking, demo)?'),
    ];
    example = t(`Lav tilbud til ${targetName || 'kunden'}: 20 m², standard`, `Build quote for ${targetName || 'customer'}: 20 m2, standard`);
  }

  return [
    t(
      `📐 Jeg kan se projekttypen: **${projectLabel}**${targetName ? ` til ${targetName}` : ''}.`,
      `📐 Detected project type: **${projectLabel}**${targetName ? ` for ${targetName}` : ''}.`,
    ),
    t(
      'For at lave et præcist tilbud mangler jeg lige disse mål:',
      'To build an accurate quote, please share these quick measurements:',
    ),
    '',
    ...questions,
    '',
    t(`Skriv f.eks.: "${example}"`, `Just reply like: "${example}"`),
  ].join('\n');
}

interface PendingReviewLinkPayload {
  kind?: string;
  contactId?: string;
  jobId?: string | null;
  quoteId?: string | null;
  customerName?: string | null;
  createJob?: boolean;
}

async function loadReviewLinkCompletionContext(
  userId: string,
  tenantId: string,
  contactId: string,
): Promise<{ customerName: string | null; pipelineStage: string | null; quoteId: string | null }> {
  try {
    return await withUser(userId, async (tx) => {
      const [contact] = await tx<Array<{ full_name: string | null; pipeline_stage: string | null }>>`
        select full_name, pipeline_stage::text as pipeline_stage
          from public.contacts
         where id = ${contactId}::uuid
           and tenant_id = ${tenantId}::uuid
         limit 1
      `;
      const [quote] = await tx<Array<{ id: string }>>`
        select id
          from public.contractor_quotes
         where tenant_id = ${tenantId}::uuid
           and contact_id = ${contactId}::uuid
           and (status = 'accepted' or completed_at is not null)
         order by coalesce(completed_at, accepted_at, updated_at) desc nulls last
         limit 1
      `;
      return {
        customerName: contact?.full_name ?? null,
        pipelineStage: contact?.pipeline_stage ?? null,
        quoteId: quote?.id ?? null,
      };
    });
  } catch {
    return { customerName: null, pipelineStage: null, quoteId: null };
  }
}

/**
 * Resolves the contact a review-link ask refers to when the dock sent no
 * contactId but the owner named/tagged someone in the message. Read-only and
 * deliberately conservative: an ambiguous name resolves to nothing.
 */
async function resolveContactIdForReviewLink(
  userId: string,
  tenantId: string,
  hint: string,
): Promise<string | null> {
  const needle = hint.trim().toLowerCase().replace(/\s+/g, ' ');
  if (needle.length < 2) return null;
  const firstWord = needle.split(' ')[0];
  try {
    const rows = await withUser(userId, (tx) => tx<Array<{ id: string; full_name: string | null }>>`
      select id, full_name
        from public.contacts
       where tenant_id = ${tenantId}::uuid
         and (
           lower(coalesce(full_name, '')) like ${`%${needle}%`}
           or lower(coalesce(full_name, '')) like ${`%${firstWord}%`}
         )
       order by
         case
           when lower(coalesce(full_name, '')) = ${needle} then 0
           when lower(coalesce(full_name, '')) like ${`${needle}%`} then 1
           else 2
         end,
         updated_at desc
       limit 3
    `);
    if (rows.length === 1) return rows[0].id;
    const exact = rows.filter((row) => (row.full_name ?? '').trim().toLowerCase() === needle);
    return exact.length === 1 ? exact[0].id : null;
  } catch {
    return null;
  }
}

async function stagePendingReviewLink(
  userId: string,
  tenantId: string,
  payload: PendingReviewLinkPayload,
): Promise<boolean> {
  try {
    await withUser(userId, async (tx) => {
      await tx`
        update public.knowledge_items
           set is_active = false, updated_at = now()
         where tenant_id = ${tenantId}::uuid
           and category = 'pending_ai_confirmation'
           and is_active = true
      `;
      await tx`
        insert into public.knowledge_items (tenant_id, title, content, category, priority)
        values (
          ${tenantId}::uuid,
          'Pending confirmation: review_link',
          ${JSON.stringify(payload)},
          'pending_ai_confirmation',
          9
        )
      `;
    });
    return true;
  } catch {
    return false;
  }
}

async function confirmPendingReviewLink(args: {
  userId: string;
  tenantId: string;
  pendingId: string;
  payload: PendingReviewLinkPayload;
  isDanish: boolean;
}): Promise<TenantActionOutcome> {
  const { userId, tenantId, pendingId, payload, isDanish } = args;
  const contactId = payload.contactId;
  const deactivate = async () => {
    await withUser(userId, (tx) => tx`
      update public.knowledge_items
         set is_active = false, updated_at = now()
       where id = ${pendingId}::uuid
         and tenant_id = ${tenantId}::uuid
    `).catch(() => undefined);
  };

  if (!contactId) {
    await deactivate();
    return {
      handled: true,
      intent: 'review_link',
      replyBody: reviewLinkNeedsCompletedJobReply(isDanish),
      attachments: [],
    };
  }

  let check = await getCompletedServiceJobForReviewRecord(tenantId, contactId, payload.jobId ?? undefined);
  if (!check.contactExists) {
    await deactivate();
    return {
      handled: true,
      intent: 'review_link',
      replyBody: isDanish
        ? 'Jeg kunne ikke finde denne kunde i arbejdsrummet.'
        : 'I could not find that customer in this workspace.',
      attachments: [],
    };
  }
  if (check.optedOut) {
    await deactivate();
    return {
      handled: true,
      intent: 'review_link',
      replyBody: isDanish
        ? 'Kunden har frameldt anmeldelsesbeskeder, så jeg har ikke oprettet et link.'
        : 'This customer has opted out of review invitations, so no link was created.',
      attachments: [],
    };
  }

  let jobWasCreated = false;
  if (!check.job && payload.createJob) {
    try {
      await withUser(userId, async (tx) => {
        await tx`
          insert into public.service_jobs (tenant_id, contact_id, quote_id, title, status, completed_at, completed_by)
          values (
            ${tenantId}::uuid,
            ${contactId}::uuid,
            ${payload.quoteId ?? null}::uuid,
            ${`Completed work for ${payload.customerName ?? 'customer'}`.slice(0, 200)},
            'completed',
            now(),
            ${userId}::uuid
          )
        `;
      });
      jobWasCreated = true;
      check = await getCompletedServiceJobForReviewRecord(tenantId, contactId);
    } catch {
      jobWasCreated = false;
    }
  }

  await deactivate();

  if (!check.job) {
    return {
      handled: true,
      intent: 'review_link',
      replyBody: reviewLinkNeedsCompletedJobReply(isDanish),
      attachments: [
        {
          type: 'lead',
          id: contactId,
          name: isDanish ? 'Åbn kundekort' : 'Open customer profile',
          description: isDanish ? 'Markér opgaven som udført' : 'Mark the job completed',
          url: `/portal/leads/${contactId}`,
        },
      ],
    };
  }

  const token = signReviewToken(tenantId, contactId, 30 * 24 * 3600, {
    jobId: check.job.id,
  });
  const reviewPath = `/review/${token}`;
  return {
    handled: true,
    intent: 'review_link',
    replyBody: reviewLinkPreparedReply(isDanish, jobWasCreated, reviewPath),
    attachments: [
      {
        type: 'lead',
        id: contactId,
        name: isDanish ? 'Åbn forberedt anmeldelseslink' : 'Open prepared review link',
        description: isDanish
          ? 'Klar til at sende selv (Google-link åbnes separat)'
          : 'Ready for you to send (Google link opens separately)',
        url: reviewPath,
      },
    ],
  };
}

export async function tryHandleTenantCopilotAction(input: {
  userId: string;
  tenantId: string;
  contactId: string | null;
  message: string;
  isDanish: boolean;
  leadQuestion?: boolean;
  messageId?: string;
  threadId?: string | null;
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

  const settings = await settingsAction(input);
  if (settings) return settings;
  // A lead question is answered from the lead context, but a review-link ask
  // with a named/tagged customer is an explicit action even when the message
  // starts with an @mention ("@Mette send anmeldelseslink").
  const reviewLinkRequested = isReviewLinkRequest(text);
  if (input.leadQuestion && !reviewLinkRequested) return null;
  const offer = scalixPricing(text, input.isDanish);
  if (offer) return { handled: true, intent: 'pricing', replyBody: offer, attachments: [] };

  // 0a-0. Execute a pending 1-time outcome confirmation (Confirm / Bekræft).
  // Only explicit confirmations count, and only a fresh pending action may run -
  // a bare "ja" hours later must not trigger something the owner forgot about.
  if (/^(?:confirm|bekræft|do\s+it|gør\s+det)$/i.test(text)) {
    const pendingRows = await withUser(input.userId, (tx) => tx<Array<{ id: string; title: string; content: string }>>`
      select id, title, content
        from public.knowledge_items
       where tenant_id = ${input.tenantId}::uuid
         and category = 'pending_ai_confirmation'
         and is_active = true
         and updated_at > now() - interval '10 minutes'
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
        index?: number;
        answer?: string;
        question?: string;
        contactId?: string;
        jobId?: string | null;
        quoteId?: string | null;
        customerName?: string | null;
        createJob?: boolean;
      } = {};
      try {
        payload = JSON.parse(pending.content) as typeof payload;
      } catch {
        payload = { kind: 'routine_note', note: pending.content, outcome: pending.title };
      }

      if (payload.kind === 'review_link') {
        return confirmPendingReviewLink({
          userId: input.userId,
          tenantId: input.tenantId,
          pendingId: pending.id,
          payload,
          isDanish: input.isDanish,
        });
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
        } else if (
          payload.kind === 'onboarding_answer' &&
          Number.isInteger(payload.index) &&
          (payload.index ?? -1) >= 0 &&
          (payload.index ?? 99) < receptionistKnowledgeTitles.length
        ) {
          const title = receptionistKnowledgeTitles[payload.index as number];
          const content = (payload.answer ?? '').slice(0, 400);
          const updated = await tx`
            update public.knowledge_items
               set content = ${content}, is_active = true, updated_at = now()
             where tenant_id = ${input.tenantId}::uuid and title = ${title}
             returning id
          `;
          if (updated.length === 0) {
            await tx`
              insert into public.knowledge_items (tenant_id, title, content, category, priority)
              values (${input.tenantId}::uuid, ${title}, ${content}, 'onboarding_profile', 10)
            `;
          }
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

      const extraNote =
        payload.kind === 'verbal_booking_block' && payload.startIso && payload.endIso
          ? calendarBlocked
            ? t(' (Tidspunktet er nu blokeret direkte i din live kalender.)', ' (That slot is now blocked directly in your live calendar.)')
            : t(
                ' (Advarsel: Kunne ikke skrive direkte til kalenderen lige nu — jeg har gemt tidsrummet som en huskenote i stedet, så tjek venligst kalenderen.)',
                ' (Warning: Could not write directly to the live calendar right now — I saved it as a schedule note instead, so please double-check your calendar.)',
              )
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

  // 0a-0a. Decline a staged onboarding answer. Only this pending kind is
  // affected; other pending confirmations keep their existing behaviour.
  if (/^(?:nej|no|annuller|cancel|fortryd|skip)$/i.test(text)) {
    const pendingRows = await withUser(input.userId, (tx) => tx<Array<{ id: string; content: string }>>`
      select id, content
        from public.knowledge_items
       where tenant_id = ${input.tenantId}::uuid
         and category = 'pending_ai_confirmation'
         and is_active = true
       order by updated_at desc
       limit 1
    `).catch(() => []);
    const pending = pendingRows[0];
    let pendingKind: string | null = null;
    try {
      pendingKind = pending ? (JSON.parse(pending.content) as { kind?: string }).kind ?? null : null;
    } catch {
      pendingKind = null;
    }
    if (pending && pendingKind === 'onboarding_answer') {
      await withUser(input.userId, (tx) => tx`
        update public.knowledge_items
           set is_active = false, updated_at = now()
         where id = ${pending.id}::uuid and tenant_id = ${input.tenantId}::uuid
      `);
      return {
        handled: true,
        intent: 'onboarding_capture',
        replyBody: t(
          'OK, jeg gemmer det ikke. Du kan altid rette opsætningen senere.',
          'OK, I will not save it. You can always adjust the setup later.',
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

  if (!text.includes('?') && /(?:vi\s+har\s+åbent|we\s+are\s+open)/i.test(text)) {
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
      min_charge_ex_vat_dkk: number | null;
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
             t.min_charge_ex_vat_dkk::float8 as min_charge_ex_vat_dkk,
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
        minChargeExVatDkk: q.min_charge_ex_vat_dkk,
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

  // 1b. Pipeline analyzer & prioritized daily to-do list
  const isPipelineTodoRequest =
    /\b(to-?do|todo|tasks?|priorit(?:y|ies)|what\s+should\s+i\s+do|what\s+do\s+i\s+need\s+to\s+do|analyze\s+(?:my\s+)?pipeline|pipeline\s+(?:analysis|summary|overview|review)|next\s+steps?|follow[- ]?up\s+list|hvad\s+skal\s+jeg\s+lave|dagens\s+opgaver|opgaveliste|analyser\s+(?:min\s+)?pipeline|prioriteter|næste\s+skridt)\b/i.test(
      lower,
    );
  if (isPipelineTodoRequest) {
    const dkk = (value: number) => Math.round(value).toLocaleString('da-DK');
    const data = await withUser(input.userId, async (tx) => {
      const [contacts, escalations, inspections, quotes] = await Promise.all([
        tx<
          Array<{
            id: string;
            full_name: string | null;
            phone_number: string | null;
            pipeline_stage: string;
            estimated_value_dkk: number;
            lead_score: number;
            updated_at: string;
          }>
        >`
          select id, full_name, phone_number, pipeline_stage,
                 coalesce(estimated_value_dkk, 0)::float as estimated_value_dkk,
                 coalesce(lead_score, 0)::int as lead_score,
                 updated_at
            from public.contacts
           where tenant_id = ${input.tenantId}
           order by estimated_value_dkk desc, updated_at desc
           limit 200
        `,
        tx<
          Array<{
            contact_id: string | null;
            contact_name: string | null;
            reason: string;
            urgency: number;
          }>
        >`
          select e.contact_id, c.full_name as contact_name, e.reason, e.urgency
            from public.conversation_escalations e
            left join public.contacts c on c.id = e.contact_id
           where e.tenant_id = ${input.tenantId}
             and e.status <> 'resolved'
           order by e.urgency desc, e.created_at desc
           limit 10
        `.catch(() => []),
        tx<
          Array<{
            contact_id: string;
            contact_name: string | null;
            requested_time_text: string;
          }>
        >`
          select r.contact_id, c.full_name as contact_name, r.requested_time_text
            from public.inspection_requests r
            left join public.contacts c on c.id = r.contact_id
           where r.tenant_id = ${input.tenantId}
             and r.status = 'requested'
           order by r.created_at desc
           limit 10
        `.catch(() => []),
        tx<Array<{ contact_id: string; status: string }>>`
          select contact_id, status
            from public.contractor_quotes
           where tenant_id = ${input.tenantId}
             and status in ('published', 'accepted')
        `.catch(() => []),
      ]);
      return { contacts, escalations, inspections, quotes };
    });

    const quotedContactIds = new Set(data.quotes.map((q) => q.contact_id));
    const activeContacts = data.contacts.filter(
      (c) => c.pipeline_stage !== 'closed_won' && c.pipeline_stage !== 'closed_lost',
    );
    const totalPipelineDkk = activeContacts.reduce((sum, c) => sum + (c.estimated_value_dkk || 0), 0);
    const emergencies = activeContacts.filter((c) => c.pipeline_stage === 'dire_escalated');
    const needQuotes = activeContacts.filter(
      (c) => c.pipeline_stage === 'qualified' && !quotedContactIds.has(c.id),
    );
    const needFirstCall = activeContacts.filter(
      (c) => c.pipeline_stage === 'new_lead' || c.pipeline_stage === 'contacted',
    );

    const lines: string[] = [];
    lines.push(
      t(
        `Her er din pipeline-analyse og dagens to-do liste (${activeContacts.length} aktive kunder · ${dkk(totalPipelineDkk)} DKK):`,
        `Here is your pipeline analysis and today's to-do list (${activeContacts.length} active customers · ${dkk(totalPipelineDkk)} DKK):`,
      ),
    );

    const urgentItems: string[] = [];
    for (const esc of data.escalations.slice(0, 3)) {
      const who = esc.contact_name || t('Ukendt kunde', 'Unknown caller');
      const why = esc.reason.replaceAll('_', ' ');
      urgentItems.push(`• ${who} — ${why}`);
    }
    for (const em of emergencies.slice(0, 3)) {
      if (!data.escalations.some((e) => e.contact_id === em.id)) {
        urgentItems.push(
          `• ${em.full_name || t('Ukendt kunde', 'Unknown caller')} (${dkk(em.estimated_value_dkk)} DKK)${em.phone_number ? ` · ${em.phone_number}` : ''}`,
        );
      }
    }
    if (urgentItems.length > 0) {
      lines.push(`\n${t('1. Haster — tag disse først', '1. Urgent — handle first')}\n${urgentItems.join('\n')}`);
    }

    const quoteAndVisitItems: string[] = [];
    for (const q of needQuotes.slice(0, 4)) {
      quoteAndVisitItems.push(
        `• ${t('Send tilbud til', 'Send quote to')} ${q.full_name || t('Kunde', 'Caller')} (${dkk(q.estimated_value_dkk)} DKK)`,
      );
    }
    for (const insp of data.inspections.slice(0, 3)) {
      quoteAndVisitItems.push(
        `• ${t('Bekræft besigtigelse med', 'Confirm site visit with')} ${insp.contact_name || t('Kunde', 'Caller')} (${insp.requested_time_text})`,
      );
    }
    if (quoteAndVisitItems.length > 0) {
      lines.push(
        `\n${t('2. Tilbud & besigtigelser', '2. Quotes & site visits')}\n${quoteAndVisitItems.join('\n')}`,
      );
    }

    if (needFirstCall.length > 0) {
      const followUpItems = needFirstCall.slice(0, 4).map(
        (c) =>
          `• ${c.full_name || t('Kunde', 'Caller')} — ${dkk(c.estimated_value_dkk)} DKK${c.phone_number ? ` · ${c.phone_number}` : ''}`,
      );
      lines.push(`\n${t('3. Følg op på aktive henvendelser', '3. Follow up on leads')}\n${followUpItems.join('\n')}`);
    }

    if (urgentItems.length === 0 && quoteAndVisitItems.length === 0 && needFirstCall.length === 0) {
      lines.push(
        t(
          '\nAlt ser ajour ud lige nu — ingen åbne opgaver eller ubesvarede sager.',
          '\nEverything is caught up right now — no open follow-ups or pending tasks.',
        ),
      );
    }

    const stageCounts = [
      ['new_lead', t('Ny', 'New')],
      ['contacted', t('Kontaktet', 'Contacted')],
      ['qualified', t('Kvalificeret', 'Qualified')],
      ['booked', t('Booket', 'Booked')],
    ]
      .map(([key, label]) => `${label}: ${activeContacts.filter((c) => c.pipeline_stage === key).length}`)
      .join(' · ');
    lines.push(`\n${t('Pipeline-overblik:', 'Pipeline breakdown:')} ${stageCounts}`);

    const priorityLeads: TenantCopilotAttachment[] = [];
    const seenIds = new Set<string>();
    for (const c of [...emergencies, ...needQuotes, ...needFirstCall]) {
      if (seenIds.has(c.id)) continue;
      seenIds.add(c.id);
      priorityLeads.push({
        type: 'lead',
        id: c.id,
        name: c.full_name || t('Kunde', 'Customer'),
        description: `${dkk(c.estimated_value_dkk)} DKK`,
        url: `/portal/leads/${c.id}`,
      });
      if (priorityLeads.length >= 4) break;
    }

    return {
      handled: true,
      intent: 'pipeline_todo',
      replyBody: lines.join('\n'),
      attachments: priorityLeads,
    };
  }

  // 1. Move a lead in the pipeline: e.g. "flyt @Mikkel til qualified" / "move Lars to booked"
  const moveMatch = text.match(
    /^(?:flyt|rykk?e?|sæt|move|set)\s+(.+?)\s+(?:til|to|into)\s+(.+)$/i,
  );
  if (moveMatch) {
    const rawTargetName = moveMatch[1].replace(/^(?:kunde|lead|caller)\s+/i, '').replace(/^@/, '').trim();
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
    const updated = await updateContact(input.userId, target.id, { sharedMemorySummary: nextSummary });
    if (!updated) {
      return {
        handled: true,
        intent: 'document_edit',
        replyBody: t(
          'Jeg kunne ikke opdatere noten lige nu. Prøv igen om lidt.',
          'I could not update the note right now. Please try again.',
        ),
        attachments: [],
      };
    }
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
    /^(?:opdater\s+dokument|tilføj\s+dokument|gem\s+dokument|update\s+document|save\s+document|edit\s+document)\s+([^:]+):\s*([\s\S]+)$/i,
  );
  if (docEditMatch) {
    const title = docEditMatch[1].trim().slice(0, 140);
    const content = docEditMatch[2].trim();
    if (receptionistKnowledgeTitles.some((savedTitle) => savedTitle.toLowerCase() === title.toLowerCase()) &&
        (!content || content.length > 400)) {
      return {
        handled: true,
        intent: 'document_edit',
        replyBody: t('Skriv dit nye svar på højst 400 tegn.', 'Enter the new answer in 400 characters or fewer.'),
        attachments: [],
      };
    }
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
             set content = ${content.slice(0, 8000)}, updated_at = now()
           where id = ${existing[0].id} and tenant_id = ${input.tenantId}
        `;
        return { id: existing[0].id, updated: true };
      }
      const inserted = await tx<Array<{ id: string }>>`
        insert into public.knowledge_items (tenant_id, title, content, category, priority)
        values (${input.tenantId}, ${title}, ${content.slice(0, 8000)}, 'workspace_doc', 5)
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
            from public.contractor_quotes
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

      const savedNote = inserted[0]
        ? t(
            `Gemt i din vidensbase som "${research.suggestedKnowledgeTitle}", så din tale-AI, chat og tilbudsagent bruger det fremover.`,
            `Saved to your workspace knowledge base as "${research.suggestedKnowledgeTitle}" so your Voice AI, Website Chat, and Quote Engine use it going forward.`,
          )
        : t(
            'Jeg kunne ikke gemme det i vidensbasen lige nu.',
            'I could not save it to the knowledge base right now.',
          );

      return {
        handled: true,
        intent: 'web_research',
        replyBody: `${research.summary}${findingsBlock}${sourcesBlock}\n\n${savedNote}`,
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

  // 3b-1. Auto-Review Mode toggle ("turn on auto review", "slå automatisk anmeldelse fra", etc.)
  const autoReviewMatch = text.match(
    /\b(?:turn\s+(on|off)|enable|disable|activate|deactivate|slå\s+(?:.*?\s+)?(til|fra)|aktiver|deaktiver)\b.*\b(?:auto[- ]?review|automatisk(?:e)?\s+anmeldelse(?:r)?)\b|\b(?:auto[- ]?review|automatisk(?:e)?\s+anmeldelse(?:r)?)\b.*\b(on|off|til|fra|enable|disable)\b/i,
  );
  if (autoReviewMatch) {
    const enable = /\b(on|enable|activate|til|aktiver)\b/i.test(text) && !/\b(off|disable|deactivate|fra|deaktiver)\b/i.test(text);
    await withUser(input.userId, (tx) => tx`
      update public.tenants
         set auto_review_enabled = ${enable},
             updated_at = now()
       where id = ${input.tenantId}::uuid
    `);
    return {
      handled: true,
      intent: 'auto_review_toggled',
      replyBody: enable
        ? t(
            'Klart — **Auto-Review Mode er nu slået TIL**. Når en opgave markeres som afsluttet, bliver den høflige anmeldelsesbesked gjort klar til dig. Der sendes intet automatisk - du sender eller deler den selv.',
            'Done — **Auto-Review Mode is now ON**. When a job is marked completed, the polite review message is prepared for you. Nothing is sent automatically - you send or share it yourself.',
          )
        : t(
            'Klart — **Auto-Review Mode er nu slået FRA**. Du kan stadig forberede og dele en anmeldelsesbesked manuelt fra kundekortet.',
            'Done — **Auto-Review Mode is now OFF**. You can still prepare and share a review message manually from any customer page.',
          ),
      attachments: [],
    };
  }

  // 3b-1b. Named or tagged customer polite review link
  // ("send review link to @Name", "send anmeldelseslink til Mette")
  const reviewContactId = reviewLinkRequested
    ? input.contactId ??
      (await resolveContactIdForReviewLink(
        input.userId,
        input.tenantId,
        reviewLinkContactHint(text) ?? '',
      ))
    : null;
  if (reviewContactId) {
    const reviewCheck = await getCompletedServiceJobForReviewRecord(input.tenantId, reviewContactId);
    if (!reviewCheck.contactExists) {
      return {
        handled: true,
        intent: 'pipeline_move',
        replyBody: t('Jeg kunne ikke finde denne kunde i arbejdsrummet.', 'I could not find that customer in this workspace.'),
        attachments: [],
      };
    }
    if (reviewCheck.optedOut) {
      return {
        handled: true,
        intent: 'pipeline_move',
        replyBody: t(
          'Kunden har frameldt anmeldelsesbeskeder, så jeg har ikke oprettet et link.',
          'This customer has opted out of review invitations, so no link was created.',
        ),
        attachments: [
          {
            type: 'lead',
            id: reviewContactId,
            name: t('Åbn kundekort', 'Open customer profile'),
            description: t('Se kontaktindstillinger', 'View contact preferences'),
            url: `/portal/leads/${reviewContactId}`,
          },
        ],
      };
    }
    const completionContext = reviewCheck.job
      ? null
      : await loadReviewLinkCompletionContext(input.userId, input.tenantId, reviewContactId);
    const completionState = reviewLinkCompletionState({
      hasCompletedJob: Boolean(reviewCheck.job),
      pipelineStage: completionContext?.pipelineStage ?? null,
      hasCompletedQuote: Boolean(completionContext?.quoteId),
    });

    if (completionState === 'needs_completed_job') {
      return {
        handled: true,
        intent: 'review_link',
        replyBody: reviewLinkNeedsCompletedJobReply(input.isDanish),
        attachments: [
          {
            type: 'lead',
            id: reviewContactId,
            name: t('Åbn kundekort', 'Open customer profile'),
            description: t('Markér opgaven som udført', 'Mark the job completed'),
            url: `/portal/leads/${reviewContactId}`,
          },
        ],
      };
    }

    const staged = await stagePendingReviewLink(input.userId, input.tenantId, {
      kind: 'review_link',
      contactId: reviewContactId,
      jobId: reviewCheck.job?.id ?? null,
      quoteId: completionContext?.quoteId ?? null,
      customerName: completionContext?.customerName ?? null,
      createJob: completionState === 'can_complete_job',
    });
    if (!staged) {
      return {
        handled: true,
        intent: 'review_link',
        replyBody: t(
          'Jeg kunne ikke forberede anmeldelseslinket lige nu. Åbn kundekortet og prøv igen.',
          'I could not prepare the review link right now. Open the customer profile and try again.',
        ),
        attachments: [
          {
            type: 'lead',
            id: reviewContactId,
            name: t('Åbn kundekort', 'Open customer profile'),
            description: t('Prøv igen derfra', 'Try again from there'),
            url: `/portal/leads/${reviewContactId}`,
          },
        ],
      };
    }

    return {
      handled: true,
      intent: 'review_link',
      replyBody: reviewLinkAskReply(input.isDanish, completionState),
      attachments: [],
    };
  }

  // 3b-1c. Teach Quote Agent custom measurement preferences ("For solar panels, ask for roof angle, kW target, and shading")
  const customPref = parseQuoteMeasurementPreferenceInstruction(text);
  if (customPref) {
    const formattedQuestions = customPref.questions.map((q) =>
      q.endsWith('?') ? q : input.isDanish ? `Hvad er ${q}?` : `What is the ${q}?`,
    );
    const payloadJson = JSON.stringify({
      projectType: customPref.projectType,
      questions: formattedQuestions,
    });
    await withUser(input.userId, async (tx) => {
      await tx`
        update public.knowledge_items
           set is_active = false, updated_at = now()
         where tenant_id = ${input.tenantId}::uuid
           and category = 'quote_measurement_preference'
           and lower(title) = ${customPref.projectType.toLowerCase()}
           and is_active = true
      `;
      await tx`
        insert into public.knowledge_items (tenant_id, title, content, category, priority)
        values (
          ${input.tenantId}::uuid,
          ${customPref.projectType},
          ${payloadJson},
          'quote_measurement_preference',
          10
        )
      `;
    });
    return {
      handled: true,
      intent: 'owner_preference_saved',
      replyBody: [
        t(
          `✨ Klart — din tilbudsagent har nu lært **${customPref.projectType}**!`,
          `✨ Got it — your Quote Agent just learned **${customPref.projectType}**!`,
        ),
        t(
          'Fremover spørger den automatisk om:',
          'From now on, whenever this project comes up, it will automatically ask for:',
        ),
        ...formattedQuestions.map((q, i) => `${i + 1}. ${q}`),
        '',
        t(
          'Du kan altid se eller rette dine projekttyper under Indstillinger → Agent.',
          'You can also view or edit these anytime in Settings → Agent.',
        ),
      ].join('\n'),
      attachments: [],
    };
  }

  // 3c. Owner-Only Post-Site-Visit Quote Builder (exclusively inside the contractor's private portal)
  // e.g. "Build a quote for Mikkel: 8 m2 bathroom renovation, standard" or direct measurements when contactId is open
  const ownerQuoteMatch = text.match(
    /^(?:build\s+(?:a\s+)?quote|create\s+(?:a\s+)?quote|draft\s+(?:a\s+)?quote|quote|lav\s+(?:et\s+)?tilbud|byg\s+(?:et\s+)?tilbud|beregn\s+(?:et\s+)?tilbud)\s+(?:for|til|på)\s+([^:]+?)(?::\s*(.+))?$/i,
  );
  const hasContactMeasurement =
    Boolean(input.contactId) &&
    (/\d+(?:[.,]\d+)?\s*(?:m2|m²|kvm|kvadratmeter|hours?|timer|stk|meter)/i.test(text) ||
      /\b(quote|tilbud|estimate|beregn)\b/i.test(text));
  if (ownerQuoteMatch || hasContactMeasurement) {
    const rawTarget = ownerQuoteMatch ? ownerQuoteMatch[1].trim() : '';
    const siteNotes = (ownerQuoteMatch?.[2] ?? text).trim();
    const finishTier: 'budget' | 'standard' | 'premium' = /\b(premium|luksus|high[- ]?end)\b/i.test(siteNotes)
      ? 'premium'
      : /\b(budget|basis|billig)\b/i.test(siteNotes)
        ? 'budget'
        : 'standard';

    const [contactMatches, templates, customPrefRows] = await withUser(input.userId, (tx) =>
      Promise.all([
        input.contactId && !rawTarget
          ? tx<Array<{ id: string; full_name: string | null; phone_number: string | null; shared_memory_summary: string | null }>>`
              select id, full_name, phone_number, shared_memory_summary
                from public.contacts
               where tenant_id = ${input.tenantId}::uuid
                 and id = ${input.contactId}::uuid
               limit 2
            `.catch(() => [])
          : tx<Array<{ id: string; full_name: string | null; phone_number: string | null; shared_memory_summary: string | null }>>`
              select id, full_name, phone_number, shared_memory_summary
                from public.contacts
               where tenant_id = ${input.tenantId}::uuid
                 and strpos(lower(coalesce(full_name, '')), ${rawTarget.toLowerCase()}) > 0
               order by updated_at desc
               limit 2
            `.catch(() => []),
        tx<Array<{ catalog_item_id: string; name: string; trade_type: string; pricing_unit: string; min_charge_ex_vat_dkk: number | null }>>`
          select catalog_item_id, name, trade_type, pricing_unit, min_charge_ex_vat_dkk::float8 as min_charge_ex_vat_dkk
            from public.trade_job_templates
           where tenant_id = ${input.tenantId}::uuid
             and is_active = true
           limit 25
        `.catch(() => []),
        tx<Array<{ title: string; content: string }>>`
          select title, content
            from public.knowledge_items
           where tenant_id = ${input.tenantId}::uuid
             and category = 'quote_measurement_preference'
             and is_active = true
           order by created_at desc
           limit 30
        `.catch(() => []),
      ]),
    );
    if (rawTarget && (contactMatches.length !== 1 || (input.contactId && input.contactId !== contactMatches[0]?.id))) {
      return { handled: true, intent: 'owner_quote_builder', attachments: [], replyBody:
        t('Åbn den rigtige kunde, så tilbuddet ikke ender hos en anden.', 'Open the intended customer to avoid attaching this quote to the wrong person.') };
    }
    const customPrefs = customPrefRows.map((r) => parseCustomQuotePrefContent(r.content, r.title));

    const lead =
      contactMatches[0] ??
      (input.contactId
        ? await withUser(input.userId, (tx) =>
            tx<Array<{ id: string; full_name: string | null; phone_number: string | null; shared_memory_summary: string | null }>>`
              select id, full_name, phone_number, shared_memory_summary
                from public.contacts
               where tenant_id = ${input.tenantId}::uuid
                 and id = ${input.contactId}::uuid
               limit 1
            `.then((rows) => rows[0] ?? null),
          ).catch(() => null)
        : null);
    const contextText = `${siteNotes} ${lead?.shared_memory_summary ?? ''}`;
    const matchedTemplate = matchTradeTemplateForContext(templates, contextText);
    const unit = matchedTemplate?.pricing_unit;
    const dimensions = unit === 'hour' ? 'hours?|timer?' : unit === 'point' ? 'stk|points?|units?' :
      unit === 'lm' ? 'meter|lm' : 'm2|m²|kvm|kvadratmeter';
    const measures = [...siteNotes.matchAll(new RegExp(String.raw`(\d+(?:[.,]\d+)?)\s*(?:${dimensions})(?![\p{L}\d])`, 'giu'))];
    const scopeValue = unit === 'fixed' || unit === 'callout' ? 1 :
      measures.length === 1 ? Number(measures[0][1].replace(',', '.')) : null;

    if (scopeValue === null || !Number.isFinite(scopeValue) || scopeValue <= 0) {
      const promptReply = buildMeasurementPromptForProjectType(
        contextText,
        matchedTemplate?.name ?? null,
        lead?.full_name ?? rawTarget,
        input.isDanish,
        customPrefs,
      );
      return {
        handled: true,
        intent: 'owner_quote_builder',
        replyBody: promptReply,
        attachments: lead
          ? [
              {
                type: 'lead',
                id: lead.id,
                name: lead.full_name ?? rawTarget,
                description: t('Åbn kundekort for noter og billeder', 'Open customer profile for notes & photos'),
                url: `/portal/leads/${lead.id}`,
              },
            ]
          : [],
      };
    }

    const matRecs = getContractorMaterialRecommendations(`${matchedTemplate?.name ?? ''} ${contextText}`);
    const unitQuote = matchedTemplate
      ? await tryCalculateTenantUnitEconomics(input.tenantId, {
          catalogItemId: matchedTemplate.catalog_item_id,
          scopeValue: Number.isFinite(scopeValue) ? scopeValue : null,
          finishTier,
          recomputeLaborFromOk25: true,
        }).catch(() => null)
      : null;

    let autoResearchNote = '';
    if (!matchedTemplate && isLiveWebSearchConfigured()) {
      const research = await runLiveWebResearch({
        quoteTask: true,
        query: `Danish trade contractor material specs, labor benchmark, and BR18 rules for: ${siteNotes}`,
        isDanish: input.isDanish,
      }).catch(() => null);
      if (research?.ok) {
        const srcList = research.sources.slice(0, 3).map((s) => `• ${s.title} — ${s.url}`).join('\n');
        autoResearchNote = [
          '',
          t('🌐 Automatisk markeds- & regelresearch (ukendt opgavetype):', '🌐 Live Market & Code Research (new job type):'),
          research.summary,
          ...(srcList ? [srcList] : []),
          t(
            `Svar "Bekræft" hvis jeg skal gemme dette i din vidensbog som "${research.suggestedKnowledgeTitle}".`,
            `Reply "Confirm" to save this to your knowledge book as "${research.suggestedKnowledgeTitle}".`,
          ),
        ].join('\n');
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
              ${'Pending confirmation: save_researched_resource'},
              ${JSON.stringify({
                kind: 'save_researched_resource',
                label: research.suggestedKnowledgeTitle,
                note: research.suggestedKnowledgeContent,
                outcome: t(
                  `Ressourcen "${research.suggestedKnowledgeTitle}" er gemt i din vidensbase.`,
                  `Saved "${research.suggestedKnowledgeTitle}" to your workspace knowledge book.`,
                ),
              })},
              'pending_ai_confirmation',
              9
            )
          `;
        }).catch(() => null);
      }
    }

    const matLines = matRecs.map((m) =>
      input.isDanish
        ? `• ${m.tierLabelDa}: ${m.brandsAndSpecsDa} (${m.relativePriceNoteDa}) — Tip: ${m.contractorTipDa}`
        : `• ${m.tierLabelEn}: ${m.brandsAndSpecsEn} (${m.relativePriceNoteEn}) — Tip: ${m.contractorTipEn}`,
    );

    const legalNotes: string[] = [];
    if (/(?:asbest|eternit|19[0-8]\d)/i.test(contextText)) {
      legalNotes.push(t(
        '⚠️ Lovkrav (2025): Nedrivning af asbest/eternit før 1990 kræver autoriseret asbestvirksomhed (Sikkerhedsstyrelsen).',
        '⚠️ Legal check (2025): Pre-1990 asbestos/eternit demolition in Denmark requires a Sikkerhedsstyrelsen-authorized contractor.',
      ));
    }
    if (/(?:el|elektriker|tavle|kloak|vvs|varme|rør|electric|plumb)/i.test(contextText)) {
      legalNotes.push(t(
        '⚠️ Lovkrav: Autoriseret el-, VVS- eller kloakarbejde må kun udføres med gyldig virksomhedsautorisation hos Sikkerhedsstyrelsen.',
        '⚠️ Legal check: Electrical, VVS/plumbing, and sewer work require valid company authorization from Sikkerhedsstyrelsen.',
      ));
    }
    const legalBlock = legalNotes.length > 0 ? `\n\n${legalNotes.join('\n')}` : '';

    const ownerLessons = unitQuote
      ? await withUser(input.userId, (tx) => tx<Array<{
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
             and (catalog_item_id is null or catalog_item_id = ${unitQuote.catalogItemId})
           order by created_at desc
           limit 10
        `).catch(() => [])
      : [];

    const priceBlock = (unitQuote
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
            minChargeExVatDkk: matchedTemplate?.min_charge_ex_vat_dkk ?? null,
            lineItems: unitQuote.lineItems,
            lessons: ownerLessons.map((l) => ({
              mistakeSummary: l.mistake_summary,
              correctionRule: l.correction_rule,
              adjustmentPct: l.adjustment_pct,
              fixedAdderExVatDkk: l.fixed_adder_ex_vat_dkk,
            })),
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
          ...(autoResearchNote ? [autoResearchNote] : []),
        ].join('\n')) + legalBlock;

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

  // 3d. Universal "Use this / Remember this / Always..." Knowledge Book Writer
  const ownerRule = parseOwnerBookInstruction(text);
  if (ownerRule) {
    const saved = await withUser(input.userId, async (tx) => {
      const existing = await tx<Array<{ id: string }>>`
        select id
          from public.knowledge_items
         where tenant_id = ${input.tenantId}::uuid
           and category = 'owner_preference'
           and lower(title) = ${ownerRule.title.toLowerCase()}
         limit 1
      `;
      if (existing.length > 0) {
        await tx`
          update public.knowledge_items
             set content = ${ownerRule.rule},
                 is_active = true,
                 priority = 8,
                 updated_at = now()
           where id = ${existing[0].id}
             and tenant_id = ${input.tenantId}::uuid
        `;
        return { id: existing[0].id, updated: true };
      }
      const inserted = await tx<Array<{ id: string }>>`
        insert into public.knowledge_items (tenant_id, title, content, category, priority)
        values (${input.tenantId}::uuid, ${ownerRule.title}, ${ownerRule.rule}, 'owner_preference', 8)
        returning id
      `;
      return { id: inserted[0]?.id ?? 'pref', updated: false };
    });

    return {
      handled: true,
      intent: 'owner_preference_saved',
      replyBody: saved.updated
        ? t(
            `Opdateret i din vidensbog ("${ownerRule.title}"): "${ownerRule.rule}". Din tale-AI, webchat og tilbudsagent følger det automatisk fremover.`,
            `Updated in your knowledge book ("${ownerRule.title}"): "${ownerRule.rule}". Your Voice AI, Website Chat, and Quote Agent will follow this automatically from now on.`,
          )
        : t(
            `Gemt i din vidensbog ("${ownerRule.title}"): "${ownerRule.rule}". Du behøver ikke gentage det — hele din AI bruger det fremover.`,
            `Saved to your knowledge book ("${ownerRule.title}"): "${ownerRule.rule}". You won't need to repeat it — all of your AI channels will use it going forward.`,
          ),
      attachments: [
        {
          type: 'document',
          id: saved.id,
          name: ownerRule.title,
          description: ownerRule.rule.slice(0, 120),
          url: '/portal/settings',
        },
      ],
    };
  }

  // 3e. Read or forget rules from the contractor's permanent book
  if (/^(?:show|list|read|what(?:'s|\s+is)\s+in)\s+(?:my|your|the)\s+(?:book|rules|knowledge\s+book)\??$|^(?:vis|læs|hvad\s+står\s+der\s+i)\s+(?:min|din)\s+(?:bog|regelb[oø]g)\??$/i.test(text)) {
    const bookRows = await withUser(input.userId, (tx) => tx<Array<{ id: string; title: string; content: string; category: string }>>`
      select id, title, content, category
        from public.knowledge_items
       where tenant_id = ${input.tenantId}::uuid
         and is_active = true
         and category in ('owner_memory', 'owner_preference', 'researched_resource', 'workspace_doc')
       order by priority desc, updated_at desc
       limit 20
    `).catch(() => []);

    if (bookRows.length === 0) {
      return {
        handled: true,
        intent: 'owner_book_list',
        replyBody: t(
          'Din regelbog er tom lige nu. Skriv f.eks. "Brug dette: Vi bruger altid Alfix vådrumsmembran", så husker alle dine AI-kanaler det.',
          'Your knowledge book is empty right now. Say e.g. "Use this: Always include Alfix waterproofing membrane" and all your AI channels will remember it.',
        ),
        attachments: [],
      };
    }

    const lines = bookRows.map((r, idx) => `${idx + 1}. ${r.title.replace(/^Preference:\s*/i, '')}: ${r.content.slice(0, 180)}`);
    return {
      handled: true,
      intent: 'owner_book_list',
      replyBody: `${t('Her er det, der står i din faste AI-bog lige nu:', 'Here is what is saved in your permanent AI book right now:')}\n\n${lines.join('\n')}\n\n${t('Skriv "Glem regel <ord>" for at fjerne en regel.', 'Say "Forget rule <keyword>" to remove a rule.')}`,
      attachments: [],
    };
  }

  const forgetBookMatch = text.match(/^(?:forget|remove|delete)\s+(?:rule|preference|book\s+entry)\s+(.+)$|^(?:glem|slet|fjern)\s+(?:regel|præference)\s+(.+)$/i);
  if (forgetBookMatch) {
    const keyword = (forgetBookMatch[1] ?? forgetBookMatch[2] ?? '').trim().toLowerCase();
    if (keyword.length >= 2) {
      const deactivated = await withUser(input.userId, (tx) => tx<Array<{ id: string; title: string }>>`
        update public.knowledge_items
           set is_active = false, updated_at = now()
         where tenant_id = ${input.tenantId}::uuid
           and is_active = true
           and category in ('owner_preference', 'researched_resource')
           and (lower(title) like ${`%${keyword}%`} or lower(content) like ${`%${keyword}%`})
        returning id, title
      `).catch(() => []);

      return {
        handled: true,
        intent: 'owner_book_forgot',
        replyBody: deactivated.length > 0
          ? t(
              `Fjernet ${deactivated.length} regel/regler fra din bog (${deactivated.map((d) => d.title).join(', ')}).`,
              `Removed ${deactivated.length} rule(s) from your book (${deactivated.map((d) => d.title).join(', ')}).`,
            )
          : t(
              `Jeg fandt ingen aktiv regel i din bog, der matcher "${keyword}".`,
              `I could not find any active rule in your book matching "${keyword}".`,
            ),
        attachments: [],
      };
    }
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

  // 4b. Autonomous out-of-the-blue research when live web search is configured
  if (isLiveWebSearchConfigured() && looksLikeOutOfTheBlueResearchQuestion(text)) {
    const research = await runLiveWebResearch({
      query: text,
      isDanish: input.isDanish,
    }).catch(() => null);
    if (research?.ok) {
      const findingsBlock =
        research.keyFindings.length > 0
          ? `\n\n${research.keyFindings.map((item) => `• ${item}`).join('\n')}`
          : '';
      const sourcesBlock =
        research.sources.length > 0
          ? `\n\n${t('Kilder:', 'Sources:')}\n${research.sources.map((s) => `• ${s.title} — ${s.url}`).join('\n')}`
          : '';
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
            ${'Pending confirmation: save_researched_resource'},
            ${JSON.stringify({
              kind: 'save_researched_resource',
              label: research.suggestedKnowledgeTitle,
              note: research.suggestedKnowledgeContent,
              outcome: t(
                `Ressourcen "${research.suggestedKnowledgeTitle}" er gemt i din vidensbase.`,
                `Saved "${research.suggestedKnowledgeTitle}" to your workspace knowledge book.`,
              ),
            })},
            'pending_ai_confirmation',
            9
          )
        `;
      }).catch(() => null);
      return {
        handled: true,
        intent: 'web_research',
        replyBody: `${research.summary}${findingsBlock}${sourcesBlock}\n\n${t(
          `Vil du gemme dette i din vidensbog som "${research.suggestedKnowledgeTitle}"? Svar blot "Bekræft".`,
          `Want me to save this into your knowledge book as "${research.suggestedKnowledgeTitle}"? Just reply "Confirm".`,
        )}`,
        attachments: [],
      };
    }
  }

  return null;
}
