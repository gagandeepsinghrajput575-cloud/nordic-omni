import { ownerEvidence } from './memory-evidence';
import { z } from 'zod';
import { withUser } from '@/lib/db/client';
import { inferenceJson } from '@/lib/ai/inference';
import { listChatMessages } from '@/lib/db/client-chat';

export interface OwnerMemoryEntry {
  id: string;
  title: string;
  content: string;
  category: string;
}

const ExtractedMemorySchema = z.object({
  memories: z
    .array(
      z.object({
        title: z.string().trim().min(2).max(90),
        fact: z.string().trim().min(3).max(400),
      }),
    )
    .max(6),
});

/**
 * Loads durable cross-thread memory and permanent owner rules from `knowledge_items`
 * strictly through tenant RLS (`withUser`).
 */
export async function listOwnerMemory(
  userId: string,
  tenantId: string,
  limit = 25,
): Promise<OwnerMemoryEntry[]> {
  if (!z.string().uuid().safeParse(tenantId).success) return [];
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, title, content, category
        from public.knowledge_items
       where tenant_id = ${tenantId}::uuid
         and is_active = true
         and category in ('owner_memory', 'owner_preference', 'quote_measurement_preference', 'workspace_doc')
       order by priority desc, updated_at desc
       limit ${Math.min(Math.max(limit, 1), 50)}
    `;
    return rows as unknown as OwnerMemoryEntry[];
  });
}

/**
 * Saves or updates durable facts about the contractor/business so every new chat
 * retains full context without repeating prior conversations.
 */
export async function upsertOwnerMemoryFacts(
  userId: string,
  tenantId: string,
  facts: ReadonlyArray<{ title: string; fact: string }>,
): Promise<number> {
  if (!z.string().uuid().safeParse(tenantId).success || facts.length === 0) return 0;
  const cleanFacts = facts
    .map((item) => ({
      title: item.title.replace(/\s+/g, ' ').trim().slice(0, 90),
      fact: item.fact.replace(/\s+/g, ' ').trim().slice(0, 400),
    }))
    .filter((item) => item.title.length >= 2 && item.fact.length >= 3)
    .slice(0, 6);

  if (cleanFacts.length === 0) return 0;

  return withUser(userId, async (tx) => {
    let saved = 0;
    for (const item of cleanFacts) {
      const existing = await tx<Array<{ id: string }>>`
        select id
          from public.knowledge_items
         where tenant_id = ${tenantId}::uuid
           and category in ('owner_memory', 'owner_preference')
           and lower(title) = ${item.title.toLowerCase()}
         limit 1
      `;
      if (existing.length > 0) {
        await tx`
          update public.knowledge_items
             set content = ${item.fact},
                 category = 'owner_memory',
                 is_active = true,
                 priority = 8,
                 updated_at = now()
           where id = ${existing[0].id}
             and tenant_id = ${tenantId}::uuid
        `;
      } else {
        await tx`
          insert into public.knowledge_items (tenant_id, title, content, category, priority)
          values (${tenantId}::uuid, ${item.title}, ${item.fact}, 'owner_memory', 8)
        `;
      }
      saved += 1;
    }
    return saved;
  });
}

/**
 * Summarizes durable business/owner facts from a chat thread before switching
 * to a New Chat (or archiving), ensuring cross-thread continuity.
 */
export async function extractAndSaveThreadMemory(
  userId: string,
  tenantId: string,
  options: {
    threadId?: string | null;
    contactId?: string | null;
    danish?: boolean;
  } = {},
): Promise<number> {
  if (!z.string().uuid().safeParse(tenantId).success) return 0;

  const [messages, existing] = await Promise.all([
    listChatMessages(userId, tenantId, {
      contactId: options.contactId ?? null,
      threadId: options.threadId ?? null,
      limit: 30,
    }).catch(() => []),
    listOwnerMemory(userId, tenantId, 20).catch(() => []),
  ]);

  const ownerTurns = messages.filter((m) => m.senderRole === 'client' && m.senderRef === userId);
  if (ownerTurns.length === 0) return 0;

  const danish = options.danish ?? true;
  const extracted = await inferenceJson({
    system: [
      `Extract ONLY important, durable facts, preferences, pricing rules, hours, team details, constraints, or decisions shared by the business owner in this conversation. Write concise ${danish ? 'Danish' : 'English'} entries.`,
      'Copy each fact verbatim as a complete owner sentence in its original language. Retain uncertainty and negation. A preference is not a decision.',
      'Skip greetings, transient questions, and anything already covered identically in existingMemory.',
      'Return strict JSON: {"memories": [{"title": string, "fact": string}]}. Return an empty array if nothing durable was shared.',
    ].join('\n'),
    user: JSON.stringify({
      existingMemory: existing.map((e) => ({ title: e.title, content: e.content })),
      transcript: messages.map((m) => ({
        role: m.senderRole,
        body: m.body.slice(0, 600),
      })),
    }),
    maxTokens: 900,
    timeoutMs: 7000,
  })
    .then((raw) => ExtractedMemorySchema.parse(raw).memories)
    .catch(() => []);

  if (extracted.length === 0) return 0;
  return upsertOwnerMemoryFacts(userId, tenantId, extracted.filter(item => ownerEvidence(item.fact, ownerTurns.map(turn => turn.body))));
}
