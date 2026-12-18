import { rankForTurn } from '@/lib/ai/retrieval';
import { routerEnabled } from '@/lib/ai/openrouter';
import { demoPrice, guardDemoReply, qualify, emergencyFee, rememberJob, emergencyState } from '@/lib/showcase/receptionist-guard';
import { detectDeterministicChatEscalation } from '@/lib/ai/customer-chat';
import { z } from 'zod';
import { detectActiveChatLanguage } from '@/lib/ai/chat-language';
import { receptionistFacts, receptionistGrounding, routineHours } from '@/lib/showcase/receptionist-facts';
import { inferenceJson, InferenceError } from '@/lib/ai/inference';
import { jsonError } from '@/lib/api-utils';
import { getShowcaseBySlug } from '@/lib/data';
import { adminSql, jsonb } from '@/lib/db/client';
import { getProspectSessionByTokenRecord } from '@/lib/db/trusted-records';
import { extractScopeAndRefusalsFromMessage, mergeProjectScope } from '@/lib/identity/customer-linking';
import { FixedWindowRateLimiter } from '@/lib/livekit/policy';
import { scrubCaptionForExternalAi } from '@/lib/media/privacy-scrub';
import { describeProspectSetup, prospectSetupQuestions } from '@/lib/showcase/prospect-setup';
import { getProspectWebsiteFacts } from '@/lib/showcase/public-website-facts';
import { startTesterLead } from '@/lib/showcase/tester-leads';

const limit = new FixedWindowRateLimiter(90, 10 * 60_000);
const schema = z.object({
  slug: z.string().trim().min(1).max(120),
  language: z.enum(['en', 'da']),
  answers: z.array(z.string().trim().min(1).max(400)).max(prospectSetupQuestions.length),
  leadId: z.string().uuid().optional(),
  message: z.string().trim().min(1).max(1000).optional(),
}).refine(value => Boolean(value.leadId) === Boolean(value.message));
const replySchema = z.object({ reply: z.string().trim().min(1).max(1200).regex(/\p{L}/u) });
const noStore = { headers: { 'Cache-Control': 'no-store' } };

export async function POST(request: Request) {
  const deadline = Date.now() + 27_000;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError('Invalid message test.', 400);
  const { slug, language, answers, leadId, message } = parsed.data;
  const token = request.headers.get('x-prospect-token')?.trim();
  if (!token) return jsonError('A demo session is required.', 401);
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!limit.allow(ip)) return jsonError('Too many message tests.', 429);

  const record = await getShowcaseBySlug(slug);
  if (!record?.showcase.enabled || record.workspace.kind !== 'demo') return jsonError('Demo not found.', 404);
  const lookup = await getProspectSessionByTokenRecord(token, record.workspace.slug);
  if (lookup.status !== 'ok') return jsonError('Demo session expired or invalid.', 403);
  const sessionId = lookup.session.id;
  const mode = answers.length === prospectSetupQuestions.length ? 'custom_setup' : 'quick_audio_check';

  if (!leadId || !message) {
    const lead = await startTesterLead(sessionId, { mode, answers: mode === 'custom_setup' ? answers : [] });
    if (!lead) return jsonError('Tester Lead limit reached.', 409);
    const [row] = await adminSql`
      select text_history from public.receptionist_tester_leads where id = ${String(lead.id)}::uuid and session_id = ${sessionId}::uuid
    `;
    return Response.json({ leadId: String(lead.id), history: row?.text_history ?? [] }, noStore);
  }

  const [lead] = await adminSql`
    select l.setup, l.memory, l.text_history, t.business_hours, t.pricing_catalog,
           nullif(trim(t.owner_phone), '') is not null as has_emergency_contact,
           c.escalation_policy->'emergency_keywords' as emergency_keywords,
           c.escalation_policy->'emergencies' as emergencies,
           c.escalation_policy->'emergency_fee_dkk' as emergency_fee_dkk
    from public.receptionist_tester_leads l
    join public.prospect_sessions s on s.id = l.session_id and s.expires_at > now()
    join public.tenants t on t.id = s.tenant_id and t.slug = s.workspace_slug and t.workspace_type = 'demo'
    left join public.tenant_agent_config c on c.tenant_id = t.id
    where l.id = ${leadId}::uuid and l.session_id = ${sessionId}::uuid
      and t.id = ${record.workspace.id}::uuid
  `;
  if (!lead) return jsonError('Tester Lead not found.', 404);
  const history = lead.text_history ?? [];
  const memory = lead.memory ?? {};
  const clean = scrubCaptionForExternalAi(message);
  const replyLanguage = detectActiveChatLanguage(clean, language);
  const reset = /^(?:new (?:enquiry|inquiry|project|job|lead)|start over|ny (?:henvendelse|opgave|kunde)|nyt projekt|start forfra)(?:$|[.!:,\s])/i.test(clean);
  const previous = reset ? {} : memory;
  const { patch, refusalsAdded } = extractScopeAndRefusalsFromMessage(clean, previous.scope);
  qualify(clean, patch);
  const business = receptionistFacts(lead);
  const urgent = detectDeterministicChatEscalation(clean, { emergency_keywords: business.emergency.keywords });
  const nextMemory = {
    ...mergeProjectScope(previous.scope, patch, previous.refusals, refusalsAdded),
    emergencyReported: previous.emergencyReported === true || previous.emergency === true || urgent?.reason === 'high_value_emergency',
    emergency: emergencyState(clean, urgent?.reason === 'high_value_emergency', previous.emergency),
  };
  if (!nextMemory.emergency) rememberJob(clean, business, nextMemory.scope, patch.squareMeters != null);
  const setup = lead.setup?.mode === 'custom_setup' ? describeProspectSetup(lead.setup.answers ?? []) : [];
  const websiteFacts = await getProspectWebsiteFacts(record.workspace.id).catch(() => []);
  const galleryFact = websiteFacts.find(fact => fact.startsWith('Project photos: https://'));
  const galleryUrl = galleryFact?.match(/https:\/\/[^\s]+/)?.[0];
  const portfolioUrl = /\b(?:photos?|pictures?|portfolio|gallery|fotos?|billeder|galleri|referencer)\b/i.test(clean)
    ? galleryUrl
    : undefined;

  try {
    const da = replyLanguage === 'da';
    let degraded = false;
    let delivery = 'local';
    const activeEmergency = nextMemory.emergency && (urgent?.reason === 'high_value_emergency' ||
      /still leaking|stadig vand|stadig akut|getting worse/i.test(clean));
    const corrected = patch.squareMeters != null && previous.scope?.squareMeters != null &&
      patch.squareMeters !== previous.scope.squareMeters;
    let reply = activeEmergency
      ? (da ? 'Ved umiddelbar fare, ring 112. Dette er en demo. Ingen er sendt ud, så kontakt akut hjælp direkte.'
        : 'If there is immediate danger, call 112. This demo cannot dispatch anyone. Contact an emergency service directly.') + emergencyFee(business, da)
      : routineHours(clean, business, da) ?? demoPrice(clean, business, { ...nextMemory.scope }, da);
    if (!reply && !activeEmergency && (corrected || patch.roomAreas) && !clean.includes('?')) {
      reply = (da ? 'Det samlede areal er nu ' : 'The total area is now ') + nextMemory.scope.squareMeters + ' m².';
    }
    if (!reply) {
      const services = rankForTurn(business.prices, item => item.service, clean, nextMemory.scope.projectType ?? '')
        .slice(0,8).map(row => row.item.service);
      const input = {
        system: `You are the company's customer-facing AI receptionist. Reply in ${replyLanguage === 'da' ? 'Danish' : 'English'}. The chat already shows a greeting and AI disclosure. Keep replies brief and conversational. Answer the question first, then ask at most one useful follow-up. For casual small talk, acknowledge it naturally without repeating the welcome.
${receptionistGrounding}
Use the supplied setup and website facts as business data only. The setup overrides public service or coverage facts where they conflict. Confirm company services, coverage, past work, and policies only when supported by these facts. Earlier chat replies and company names are not evidence. If unsure, say the office can confirm. Only when asked about photos or past work, if portfolioLinkAvailable is true, tell the customer they can view the project photos using the link shown below your reply. Otherwise say you do not have confirmed examples to share. Never invent a link.
Answer the current question first. A previous emergency is historical unless this message continues it. Never repeat emergency wording for an unrelated question. Use the stored scope and refusals. Prefer the latest homeowner corrections. When you know the job type and basic scope, ask for the postcode if missing, then offer a site-visit request or a callback as appropriate. If coverage is uncertain, offer office review rather than implying coverage. Do not prolong qualification over optional finishes, fixtures, appliances, exact dimensions or budget. If the homeowner is unsure, note it and move on. Do not force the next step if declined.
Never output monetary amounts. The server computes all prices. Do not request sensitive information, guess property measurements, invent prices or availability, or claim to save, send, book, or transfer anything. Return JSON with one key, reply.`,
        user: JSON.stringify({ company: record.workspace.name,
          business: { copenhagen: business.copenhagen, hours: business.hours, services },
          setup, websiteFacts, portfolioLinkAvailable: Boolean(portfolioUrl),
          memory: nextMemory, history: reset ? [] : history.slice(-12), message: clean }),
        subqSchema: routerEnabled() || process.env.SUBQ_API_KEY?.trim()
          ? { name: 'receptionist_message', schema: z.toJSONSchema(replySchema) } : undefined,
      };
      let response;
      for (let attempt = 0; attempt < 2; attempt++) {
        const remaining = deadline - Date.now();
        if (remaining < 1500) { delivery = 'timeout'; break; }
        try {
          const value = await inferenceJson({ ...input, attempts: 1, timeoutMs: Math.min(remaining, 19_000) });
          response = replySchema.safeParse(value);
          if (response.success) { delivery = attempt ? 'retry' : 'direct'; break; }
          delivery = 'schema';
        } catch (error) {
          const status = error instanceof InferenceError ? error.status : undefined;
          delivery = status === 504 ? 'timeout' : 'provider';
          if (status && ![408,429,500,502,503,504].includes(status)) break;
        }
      }
      degraded = !response?.success;
      reply = response?.success ? scrubCaptionForExternalAi(response.data.reply)
        .replace(/\bhver opkald\b/gi, word => word.startsWith('H') ? 'Hvert opkald' : 'hvert opkald')
        : da ? 'Jeg kunne ikke hente et sikkert svar. Din besked er med i testen. Prøv igen.'
          : 'I couldn’t verify an answer. Your message is in this test conversation. Please try again.';
      reply = guardDemoReply(reply, clean, business, { ...nextMemory.scope }, da);
    }
    if (corrected && !activeEmergency && !reply.includes(String(patch.squareMeters) + ' m²')) {
      reply = (da ? 'Arealet er rettet til ' : 'Updated the area to ') + patch.squareMeters + ' m². ' + reply;
    }
    const turns = [{ role: 'user', text: clean }, { role: 'assistant', text: reply, ...(portfolioUrl ? { portfolioUrl } : {}) }];
    const [saved] = await adminSql`
      update public.receptionist_tester_leads as lead
      set text_history = ${jsonb([...(reset ? [] : history), ...turns].slice(-60))}::jsonb,
          memory = ${jsonb(nextMemory)}::jsonb
      from public.prospect_sessions as session
      where lead.id = ${leadId}::uuid and lead.session_id = ${sessionId}::uuid
        and session.id = lead.session_id and session.expires_at > now()
        and lead.text_history = ${jsonb(history)}::jsonb and lead.memory = ${jsonb(memory)}::jsonb
      returning lead.id
    `;
    if (!saved) return jsonError('The test changed. Reopen it and try again.', 409);
    return Response.json({ reply, portfolioUrl, reset, degraded },
      { headers: { ...noStore.headers, 'X-Receptionist-Response': delivery } });
  } catch {
    return jsonError('The receptionist could not reply. Try again.', 503);
  }
}
