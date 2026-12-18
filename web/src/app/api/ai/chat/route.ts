import { rankForTurn } from '@/lib/ai/retrieval';
import { getHours, getKnowledge, getWorkspaceBySlug } from "@/lib/data";
import { describeProviderError, streamReceptionistReply, type ReceptionistEvent } from "@/lib/ai/service";
import { extractShowcaseLeadFromTurns } from "@/lib/ai/showcase-lead-extractor";
import { isLanguage, isRecord, jsonError, readJson, readString } from "@/lib/api-utils";
import { upsertShowcaseLeadRecord } from "@/lib/db/trusted-records";
import { FixedWindowRateLimiter } from "@/lib/livekit/policy";
import type { ChatTurn, Channel, Language } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const chatLimiter = new FixedWindowRateLimiter(120, 5 * 60_000);

function parseHistory(value: unknown): ChatTurn[] {
  if (!Array.isArray(value)) return [];
  const turns: ChatTurn[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const role = entry.role;
    const content = entry.content;
    if ((role === "user" || role === "assistant") && typeof content === "string" && content.trim()) {
      turns.push({ role, content: content.slice(0, 2000) });
    }
  }
  return turns.slice(-14);
}

export async function POST(request: Request): Promise<Response> {
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > 65_536) {
    return jsonError("Payload too large.", 413);
  }
  const clientIp =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "127.0.0.1";
  const body = await readJson(request);
  const slug = readString(body, "workspaceSlug").trim();
  if (!chatLimiter.allow(`${clientIp}:${slug || "default"}`)) {
    return jsonError("Too many messages. Please wait a few minutes and try again.", 429);
  }
  // Never fall back to "the first tenant": a public endpoint without a slug
  // would leak one arbitrary client's facts to any caller.
  if (!slug) {
    return jsonError("workspaceSlug is required", 400);
  }
  const workspace = await getWorkspaceBySlug(slug);
  if (!workspace) {
    return jsonError("Unknown workspace for this showcase", 404);
  }

  const history = parseHistory(body.messages);
  if (history.length === 0) {
    return jsonError("At least one conversation turn is required");
  }

  const languageValue = readString(body, "language", workspace.defaultLanguage);
  const language: Language = isLanguage(languageValue) ? languageValue : "da";
  const channelValue = readString(body, "channel", "browser");
  const channel: Channel = channelValue === "phone" ? "phone" : "browser";
  const callerName = readString(body, "callerName").slice(0, 120) || undefined;
  const callerPhone = readString(body, "callerPhone").slice(0, 40) || undefined;
  const sessionId = readString(body, "sessionId").trim().slice(0, 64) || undefined;

  // Turn-1 Auto-Lead Capture: the moment a prospect starts speaking or typing,
  // immediately create/enrich a real PostgreSQL CRM contact so /portal/leads
  // reflects them live without requiring any pre-call form submission.
  const extracted = extractShowcaseLeadFromTurns({
    turns: history,
    callerName,
    callerPhone,
    language,
    sessionId,
  });
  const autoLeadPromise = upsertShowcaseLeadRecord({
    tenantId: workspace.id,
    sessionId,
    fullName: extracted.fullName,
    hasExplicitName: extracted.hasExplicitName,
    phoneNumber: extracted.phoneNumber,
    preferredLanguage: language,
    preferredChannel: channel === "phone" ? "voice_inbound" : "voice_instant_webrtc",
    pipelineStage: extracted.pipelineStage,
    leadScore: extracted.leadScore,
    memorySummary: extracted.memorySummary,
  }).catch((error) => {
    console.error("[api/ai/chat] Turn-1 auto-lead capture failed:", error);
    return null;
  });

  const questions = history.filter(t => t.role === 'user');
  if (workspace.autoReplyEnabled === false) {
    await autoLeadPromise;
    return new Response(JSON.stringify({ type: 'error', message: language === 'da'
      ? 'Automatiske svar er sat på pause. Kontakt kontoret direkte.'
      : 'Automated replies are paused. Please contact the office directly.' }) + '\n',
      { headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' } });
  }
  const [items, hours] = await Promise.all([
    getKnowledge(workspace.id, questions.at(-1)?.content ?? '', questions.at(-2)?.content),
    getHours(workspace.id),
  ]);
  const pinned = items.filter(item => !item.id.startsWith('k_cat_'));
  const catalog = rankForTurn(items.filter(item => item.id.startsWith('k_cat_')), row => row.title,
    questions.at(-1)?.content ?? '', questions.at(-2)?.content);
  const knowledge = [...pinned, ...catalog.slice(0,12).map(row => row.item)];

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      const send = (event: ReceptionistEvent): void => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };

      try {
        const autoSaved = await autoLeadPromise;
        if (autoSaved) {
          send({
            type: "tool",
            name: "capture_lead",
            summary: `${autoSaved.fullName} live in CRM (${autoSaved.pipelineStage})`,
          });
        }
        for await (const event of streamReceptionistReply({
          workspace,
          knowledge,
          hours,
          language,
          history,
          callerName: autoSaved?.fullName || callerName,
          callerPhone: extracted.phoneNumber || callerPhone,
          channel,
          sessionId,
        })) {
          send(event);
        }
      } catch (error) {
        send({ type: "error", message: describeProviderError(error) });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    },
  });
}
