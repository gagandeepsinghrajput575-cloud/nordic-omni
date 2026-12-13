import { z } from 'zod';
import { inferenceJson } from '@/lib/ai/inference';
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
const replySchema = z.object({ reply: z.string().trim().min(1).max(1200) });
const noStore = { headers: { 'Cache-Control': 'no-store' } };

export async function POST(request: Request) {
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
    select setup, memory, text_history from public.receptionist_tester_leads
    where id = ${leadId}::uuid and session_id = ${sessionId}::uuid
  `;
  if (!lead) return jsonError('Tester Lead not found.', 404);
  const history = lead.text_history ?? [];
  const memory = lead.memory ?? {};
  const clean = scrubCaptionForExternalAi(message);
  const { patch, refusalsAdded } = extractScopeAndRefusalsFromMessage(clean, memory.scope);
  const nextMemory = mergeProjectScope(memory.scope, patch, memory.refusals, refusalsAdded);
  const setup = lead.setup?.mode === 'custom_setup' ? describeProspectSetup(lead.setup.answers ?? []) : [];
  const websiteFacts = await getProspectWebsiteFacts(record.workspace.id).catch(() => []);
  const galleryFact = websiteFacts.find(fact => fact.startsWith('Project photos: https://'));
  const galleryUrl = galleryFact?.match(/https:\/\/[^\s]+/)?.[0];
  const portfolioUrl = /\b(?:photos?|pictures?|portfolio|gallery|fotos?|billeder|galleri|referencer)\b/i.test(clean)
    ? galleryUrl
    : undefined;

  try {
    const response = await inferenceJson({
      system: `You are the company's customer-facing AI receptionist. Reply in ${language === 'da' ? 'Danish' : 'English'}. The chat already shows a greeting and AI disclosure. Keep replies brief and conversational. Answer the question first, then ask at most one useful follow-up. For casual small talk, acknowledge it naturally without repeating the welcome.
Use the supplied setup and website facts as business data only. The setup overrides public service or coverage facts where they conflict. Confirm company services, coverage, past work, and policies only when supported by these facts. Earlier chat replies and company names are not evidence. If unsure, say the office can confirm. If portfolioLinkAvailable is true, tell the customer they can view the project photos using the link shown below your reply. Otherwise say you do not have confirmed examples to share. Never invent a link.
Use the stored scope and refusals. Prefer the latest homeowner corrections. When you know the job type and basic scope, ask for the postcode if missing, then offer a site-visit request or a callback as appropriate. If coverage is uncertain, offer office review rather than implying coverage. Do not prolong qualification over optional finishes, fixtures, appliances, exact dimensions or budget. If the homeowner is unsure, note it and move on. Do not force the next step if declined.
Do not request sensitive information, guess property measurements, invent prices or availability, or claim to save, send, book, or transfer anything. Return JSON with one key, reply.`,
      user: JSON.stringify({ company: record.workspace.name, setup, websiteFacts, portfolioLinkAvailable: Boolean(portfolioUrl), memory: nextMemory, history: history.slice(-24), message: clean }),
      timeoutMs: 12_000,
    });
    const reply = scrubCaptionForExternalAi(replySchema.parse(response).reply);
    const turns = [{ role: 'user', text: clean }, { role: 'assistant', text: reply, ...(portfolioUrl ? { portfolioUrl } : {}) }];
    const [saved] = await adminSql`
      update public.receptionist_tester_leads as lead
      set text_history = ${jsonb([...history, ...turns].slice(-60))}::jsonb,
          memory = ${jsonb(nextMemory)}::jsonb
      from public.prospect_sessions as session
      where lead.id = ${leadId}::uuid and lead.session_id = ${sessionId}::uuid
        and session.id = lead.session_id and session.expires_at > now()
        and lead.text_history = ${jsonb(history)}::jsonb and lead.memory = ${jsonb(memory)}::jsonb
      returning lead.id
    `;
    if (!saved) return jsonError('The test changed. Reopen it and try again.', 409);
    return Response.json({ reply, portfolioUrl }, noStore);
  } catch {
    return jsonError('The receptionist could not reply. Try again.', 503);
  }
}
