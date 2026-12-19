import { retrieveProduct } from '@/lib/showcase/product-retrieval';
import { routerEnabled, routerModel, routerOptions } from '@/lib/ai/openrouter';
import { createHash } from 'node:crypto';
import { prepareSalesReply, salesLanguage, confirmedRule, turnActions, testOfferChip, classifyBuyer, buyerGuidance, closeStage } from '@/lib/showcase/sales-reply';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { geminiSalesReply, SALES_MODEL } from '@/lib/ai/gemini-sales';
import { inferenceJson, InferenceError } from '@/lib/ai/inference';
import { jsonError } from '@/lib/api-utils';
import { getShowcaseBySlug } from '@/lib/data';
import { getProspectWebsiteFacts } from '@/lib/showcase/public-website-facts';
import {
  getProspectSessionByTokenRecord,
  updateProspectSessionStateRecord,
} from '@/lib/db/trusted-records';
import { FixedWindowRateLimiter } from '@/lib/livekit/policy';
import {
  describeProspectSetup,
  nextProspectSetupQuestion,
  placeProspectSetupAnswer,
  prospectSetupQuestions,
  prospectSetupSlotKeys,
} from '@/lib/showcase/prospect-setup';

export const maxDuration = 120;

const limiter = new FixedWindowRateLimiter(24, 10 * 60_000);
const workspaceLimiter = new FixedWindowRateLimiter(100, 10 * 60_000);

/** More reasoning for the sales closer than the app default; tune with SUBQ_SALES_REASONING_EFFORT. */
function salesReasoningEffort(): 'low' | 'medium' | 'high' | 'max' {
  const value = process.env.SUBQ_SALES_REASONING_EFFORT?.trim().toLowerCase();
  return value === 'low' || value === 'high' || value === 'medium' ? value : 'max';
}

const schema = z.object({
  slug: z.string().min(1).max(120),
  language: z.enum(['da', 'en']),
  turns: z.array(z.object({
    role: z.enum(['owner', 'assistant']),
    text: z.string().trim().min(1).max(1600),
  })).min(1).max(32),
  draft: z.array(z.string().max(240)).max(5),
  setupAnswers: z.array(z.string().trim().max(400)).max(prospectSetupQuestions.length).optional(),
  setupDeclined: z.boolean().optional(),
  skippedSetupKeys: z.array(z.enum(['jobs', 'area', 'preVisit'])).max(3).optional(),
});

const replySchema = z.object({
  action: z.enum(['answer', 'offer_test', 'offer_team_review', 'compare_staffing']),
  reply: z.string().trim().min(1).max(1400),
  options: z.array(z.string().trim().min(1).max(72)).max(3),
  capturedSetup: z.object({
    jobs: z.string().trim().max(400).nullable(),
    area: z.string().trim().max(400).nullable(),
    preVisit: z.string().trim().max(400).nullable(),
  }),
  setupDeclined: z.boolean(),
  showEstimateCard: z.enum(['quotes', 'calls']).nullable(),
  estimatePrefill: z.object({
    count: z.number().finite().min(0).max(10000).nullable(),
    minutes: z.number().finite().min(0).max(1440).nullable(),
  }),
  capabilityGapFlag: z.enum(['integration', 'headcount', 'liability', 'contract', 'feature']).nullable(),
});

function readProspectToken(request: Request): string {
  const header = request.headers.get('x-prospect-token')?.trim() ?? '';
  if (header) return header;
  const auth = request.headers.get('authorization')?.trim() ?? '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return '';
}

export async function POST(request: Request) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!limiter.allow(ip)) return jsonError('Too many preview requests.', 429);

  const input = schema.safeParse(await request.json().catch(() => null));
  if (!input.success || input.data.turns.at(-1)?.role !== 'owner') {
    return jsonError('Expected slug, language, draft and turns as [{ "role": "owner", "text": "..." }]. The last turn must be from the owner.', 400);
  }

  const { slug, language, turns, draft, setupAnswers, setupDeclined: clientDeclined, skippedSetupKeys } = input.data;
  const replyLanguage = salesLanguage(turns, language);
  const record = await getShowcaseBySlug(slug);
  if (!record?.showcase.enabled || record.workspace.kind !== 'demo') {
    return jsonError('Preview not found.', 404);
  }
  // Local evaluation only. Never enable this from a request or in a production build.
  const evaluateAccuracy = process.env.NODE_ENV !== 'production' &&
    process.env.SCALIX_SALES_ACCURACY_TEST === '1';
  const routed = routerEnabled();
  const gemini = !routed && process.env.SALES_PROVIDER === 'gemini';
  const effort = routed
    ? (routerOptions.reasoning.effort as ReturnType<typeof salesReasoningEffort>)
    : gemini ? 'medium' : salesReasoningEffort();
  const apiKey = (routed ? process.env.OPENROUTER_API_KEY : gemini ? process.env.GEMINI_SALES_API_KEY : process.env.SUBQ_API_KEY)?.trim();
  let revision = 'unloaded';
  const diagnostics = () => ({
    'Cache-Control': 'no-store', 'X-Sales-Requested-Effort': effort, 'X-Sales-Model': routed ? routerModel : gemini ? SALES_MODEL : 'subq', 'X-Sales-Revision': revision,
  });
  if (!apiKey) return Response.json({ error: 'Owner Assistant is unavailable.' },
    { status: 503, headers: { ...diagnostics(), 'X-Sales-Response': 'configuration' } });
  if (!workspaceLimiter.allow(record.workspace.id)) return jsonError('Too many preview requests.', 429);

  let sessionId: string | null = null;
  // Positional: an empty string marks a skipped slot, never a shift of later answers.
  let sessionSetup: string[] = setupAnswers ?? [];
  let observedTestSummary: unknown = null;
  let sessionDeclined = Boolean(clientDeclined);

  const rawToken = readProspectToken(request);
  if (rawToken) {
    const lookup = await getProspectSessionByTokenRecord(rawToken, record.workspace.slug).catch(() => ({
      status: 'not_found' as const,
    }));
    if (lookup.status === 'expired') return jsonError('This demo link has expired.', 410);
    if (lookup.status === 'not_found') return jsonError('Invalid demo session.', 403);
    sessionId = lookup.session.id;
    const storedSetup = lookup.session.setupAnswers;
    if (storedSetup.length >= sessionSetup.length) {
      sessionSetup = storedSetup;
    } else {
      const merged: string[] = [];
      for (let index = 0; index < sessionSetup.length; index += 1) {
        const stored = storedSetup[index] ?? '';
        merged.push(stored.trim() ? stored : sessionSetup[index] ?? '');
      }
      sessionSetup = merged;
    }
    observedTestSummary = lookup.session.testCallSummary;
    if (lookup.session.lastAction === 'setup_declined' && clientDeclined !== false) {
      sessionDeclined = true;
    }
  }

  const websiteFacts = await getProspectWebsiteFacts(record.workspace.id).catch(() => []);

  const answeredSetup = sessionSetup.filter((answer) => answer.trim().length > 0);
  const confirmedSetup =
    sessionSetup.length === prospectSetupQuestions.length
      ? describeProspectSetup(sessionSetup).filter((entry) => entry.answer.trim().length > 0)
      : sessionSetup.flatMap((answer, index) => answer.trim()
        ? [{ topic: prospectSetupSlotKeys[index] ?? `Step ${index + 1}`, answer }]
        : []);

  const stage = closeStage(turns, answeredSetup.length);
  const ownerAsksForHuman = turnActions(turns.at(-1)!.text, '', null, turns.at(-2)?.text, 'answer', []).handoff;
  const nextSetupQuestion = nextProspectSetupQuestion(sessionSetup, {
    skippedKeys: skippedSetupKeys,
    declined: sessionDeclined || stage === 'close' || ownerAsksForHuman,
    language: replyLanguage,
  });

  try {
    const [playbook, knowledgeBase] = await Promise.all([
      readFile(join(process.cwd(), 'src/lib/showcase/owner-assistant-playbook.md'), 'utf8'),
      readFile(join(process.cwd(), 'src/lib/showcase/kb/scalix-sales-kb.md'), 'utf8'),
    ]);
    // One shared deadline includes any correction. Never restart a full timeout on failure.
    const deadline = evaluateAccuracy ? Infinity : Date.now() + (effort === 'max' ? 105_000 : effort === 'low' ? 30_000 : 75_000);
    const latest = turns.at(-1)!.text;
    const previous = turns.slice(0,-1).filter(t => t.role === 'owner').at(-1)?.text ?? '';
    let retrieved = retrieveProduct(knowledgeBase, latest, previous);
    const system = [playbook,
      'Return only the JSON object defined by the response schema. Required reply and options language: ' + replyLanguage,
    ].join('\n\n');
    const accuracyInstruction = 'Take as much time as needed before answering. Prioritize correctness over speed. Check every question against the knowledge base and conversation, verify calculations and plan differences, and acknowledge uncertainty. Keep the customer reply concise.';
    revision = createHash('sha256').update(playbook).update('\n').update(knowledgeBase).digest('hex').slice(0, 12);
    const buyer = classifyBuyer(turns);
    const context = {
      company: record.workspace.name,
      language: replyLanguage,
      buyer,
      buyerInstruction: buyerGuidance(buyer),
      closeStage: stage,
      websiteFactsUnconfirmed: websiteFacts,
      confirmedSetup,
      setupDeclined: sessionDeclined,
      nextSetupQuestion,
      setupCaptureInstruction: nextSetupQuestion
        ? `Fill only capturedSetup.${nextSetupQuestion.key} (step ${nextSetupQuestion.step} of ${nextSetupQuestion.total}), and only if the owner's latest message answers it: copy their exact words. Leave every other capturedSetup field null. Never capture a slot out of order.`
        : 'There is no pending setup question. Leave every capturedSetup field null.',
      observedTestSummary,
      turns,
      previousDraft: draft,
      hasProspectSession: Boolean(sessionId),
    };
    async function generate(corrections: string[] = []) {
      if (corrections.length) {
        const expanded = retrieveProduct(knowledgeBase, latest + ' ' + corrections.join(' '), previous);
        const facts = [...new Map([...retrieved.facts, ...expanded.facts].map(fact => [fact.topic, fact])).values()];
        retrieved = { keys: facts.map(fact => fact.topic), facts };
      }
      const input = {
        system: evaluateAccuracy ? system + '\n\n' + accuracyInstruction : system,
        user: JSON.stringify({ ...context, productFacts: retrieved.facts, corrections }),
        maxTokens: evaluateAccuracy ? null : 16_384,
        timeoutMs: evaluateAccuracy ? null : Math.max(1, Math.min(deadline - Date.now(), effort === 'max' ? 90_000 : effort === 'low' ? 22_000 : 60_000)),
      };
      const schema = z.toJSONSchema(replySchema);
      const result = gemini
        ? await geminiSalesReply({ ...input, apiKey: apiKey!, schema })
        : await inferenceJson({
            ...input, subqSchema: { name: 'owner_assistant_preview', schema },
            attempts: 1, reasoningEffort: effort,
          });
      const parsed = replySchema.parse(result);
      const prepared = prepareSalesReply(turns, replyLanguage, parsed.reply, parsed.options,
        false, parsed.action === 'compare_staffing');
      return { parsed, prepared };
    }
    async function generateWithRetry(corrections: string[] = []) {
      try {
        return await generate(corrections);
      } catch (error) {
        const transient = error instanceof z.ZodError ||
          (error instanceof InferenceError && [408,429,502,503,504].includes(error.status ?? 502));
        if (!transient || deadline - Date.now() < 5000) throw error;
        await new Promise(resolve => setTimeout(resolve, 400));
        return generate(corrections);
      }
    }
    let answer = await generateWithRetry();
    const revised = answer.prepared.problems.length > 0;
    if (revised) answer = await generateWithRetry(answer.prepared.problems);
    const { parsed, prepared } = answer;
    if (prepared.problems.length) {
      // Never persist unsupported claims, setup data or flags from a rejected answer.
      return Response.json({
        error: replyLanguage === 'da' ? 'Prøv at sende spørgsmålet igen.' : 'Please try sending the question again.',
        retryable: true,
        ...(process.env.NODE_ENV !== 'production' ? { problems: prepared.problems } : {}),
      }, { status: 503, headers: { 'Retry-After': '5',
        ...diagnostics(), 'X-Sales-Response': 'rejected' } });
    }
    const cleanReply = prepared.reply;
    const ownerText = turns.at(-1)!.text;
    // One skipped question keeps the loop going; only a real "skip setup" declines it.
    const skippedOneQuestion = (skippedSetupKeys?.length ?? 0) > 0 &&
      /\b(?:spring (?:dette|det) spørgsmål over|skip (?:this|the) question)\b/i.test(ownerText) &&
      !/\b(?:springe? opsætningen over|skip (?:the )?setup)\b/i.test(ownerText);
    const setupDeclined = sessionDeclined || (!skippedOneQuestion && parsed.setupDeclined &&
      /(?:skip|no thanks|not now|don't want|do not want|springe? (?:opsætningen )?over|nej tak|ikke nu|ønsker ikke|vil ikke)/i.test(ownerText));
    const dedupedOptions = setupDeclined ? [] : prepared.options;

    let mergedSetup = [...sessionSetup];
    const actions = turnActions(latest, prepared.reply, parsed.capabilityGapFlag, turns.at(-2)?.text, parsed.action, dedupedOptions);
    const captured = parsed.capturedSetup;
    if (captured && !setupDeclined) {
      const slotValues = [captured.jobs, captured.area, captured.preVisit];
      const skipped = new Set(skippedSetupKeys ?? []);
      const askedKey = nextSetupQuestion?.key;
      const askedIndex = nextSetupQuestion ? nextSetupQuestion.step - 1 : mergedSetup.length;
      for (let idx = 0; idx < prospectSetupSlotKeys.length; idx += 1) {
        const key = prospectSetupSlotKeys[idx];
        if (key !== askedKey && !skipped.has(key)) continue;
        if (idx > mergedSetup.length && idx > askedIndex) continue;
        const val = confirmedRule(slotValues[idx], [latest]);
        if (!val) continue;
        mergedSetup = placeProspectSetupAnswer(mergedSetup, idx, val.slice(0, 400));
      }
    }
    const setupChanged =
      mergedSetup.length !== sessionSetup.length ||
      mergedSetup.some((val, idx) => val !== sessionSetup[idx]);
    const setupComplete = mergedSetup.length === prospectSetupQuestions.length &&
      mergedSetup.every((answer) => answer.trim().length > 0);
    const finalOfferTailoredTest = !setupDeclined && !actions.handoff && !actions.testDeclined &&
      (actions.invite || (!prepared.suppressedDemo && setupChanged && setupComplete));
    const safeDraft = mergedSetup.filter(rule => rule.length <= 240 && confirmedRule(rule, mergedSetup));

    let noteStatus = prepared.showDownsellCards ? 'no-session' : 'not-requested';
    if (sessionId) {
      const nextTurns = [...turns, { role: 'assistant' as const, text: cleanReply }].slice(-32);
      const lastOwnerText = turns.at(-1)?.text ?? '';
      const flaggedGap = actions.gap;
      const nextLastAction = flaggedGap
        ? 'capability_gap_flagged'
        : setupDeclined
          ? 'setup_declined'
          : setupChanged && setupComplete
            ? 'setup_completed'
            : 'sales_chat_replied';
      const saved = await updateProspectSessionStateRecord(sessionId, record.workspace.id, {
        turns: nextTurns,
        draftRules: safeDraft.length > 0 ? safeDraft : undefined,
        setupAnswers: setupChanged ? mergedSetup : undefined,
        lastAction: nextLastAction,
        unresolvedQuestion: flaggedGap
          ? `[Missing capability] ${flaggedGap}`.slice(0, 400)
          : prepared.showDownsellCards ? ('[Receptionist only] ' + lastOwnerText).slice(0, 400)
          : lastOwnerText.includes('?')
            ? lastOwnerText.slice(0, 400)
            : undefined,
      }).catch(() => null);
      if (prepared.showDownsellCards) noteStatus = !saved ? 'failed' : flaggedGap ? 'gap-only' : 'saved';
    }

    return Response.json(
      {
        reply: cleanReply,
        draft: safeDraft,
        options: finalOfferTailoredTest ? dedupedOptions : dedupedOptions.filter(option => !testOfferChip(option)),
        setupAnswers: mergedSetup,
        setupDeclined,
        showEstimateCard: parsed.showEstimateCard,
        estimatePrefill: parsed.showEstimateCard ? parsed.estimatePrefill : { count: null, minutes: null },
        showDownsellCards: prepared.showDownsellCards,
        showCostComparisonCards: prepared.showCostComparisonCards,
        capabilityGapFlag: actions.gap,
        offerTailoredTest: finalOfferTailoredTest,
        offerHandoff: actions.handoff,
      },
      { headers: {
        'Cache-Control': 'no-store',
        'X-Sales-Revision': revision,
        'X-Sales-Team-Note': noteStatus,
        'X-Sales-Topics': retrieved.keys.join(','),
        'X-Sales-Response': revised ? 'revised' : 'direct',
        'X-Sales-Requested-Effort': effort, 'X-Sales-Model': routed ? routerModel : gemini ? SALES_MODEL : 'subq',
      } },
    );
  } catch (cause) {
    const failure = cause instanceof InferenceError
      ? cause.status === 504 || cause.status === 408 ? 'timeout' : 'provider'
      : cause instanceof z.ZodError ? 'schema' : revision === 'unloaded' ? 'guidance' : 'internal';
    return Response.json({
      error: replyLanguage === 'da'
        ? 'Jeg kunne ikke hente et svar lige nu. Prøv at sende beskeden igen.'
        : 'I couldn’t get an answer just now. Please send your message again.',
      retryable: true,
    }, { status: 503, headers: { ...diagnostics(), 'X-Sales-Response': failure, 'Retry-After': '5' } });
  }
}
