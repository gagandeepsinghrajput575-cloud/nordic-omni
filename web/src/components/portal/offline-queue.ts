/**
 * Pure helpers for the portal's offline chat queue.
 *
 * A queued message must remember which contact it was written for: when the
 * connection returns the user may have selected someone else, and re-sending to
 * the wrong customer is worse than losing the message. The queue is persisted
 * (per workspace) so "saved locally" is true across reloads.
 */

export interface QueuedMessage {
  body: string;
  contactId: string | null;
}

export function parseQueuedMessages(raw: string | null): QueuedMessage[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item): QueuedMessage[] => {
      // Legacy entries were plain strings with no contact context.
      if (typeof item === 'string' && item.trim()) return [{ body: item, contactId: null }];
      if (item && typeof item === 'object' && typeof (item as { body?: unknown }).body === 'string') {
        const body = (item as { body: string }).body;
        const contactId = (item as { contactId?: unknown }).contactId;
        return body.trim() ? [{ body, contactId: typeof contactId === 'string' ? contactId : null }] : [];
      }
      return [];
    });
  } catch {
    return [];
  }
}

export function serializeQueuedMessages(queue: QueuedMessage[]): string {
  return JSON.stringify(queue);
}

export function enqueueQueuedMessage(queue: QueuedMessage[], entry: QueuedMessage): QueuedMessage[] {
  if (queue.some((item) => item.body === entry.body && item.contactId === entry.contactId)) {
    return queue;
  }
  return [...queue, entry];
}
