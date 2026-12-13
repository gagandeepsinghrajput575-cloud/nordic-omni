import { signMediaUploadToken } from '@/lib/media/tokens';
import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { loadChatContext, loadChatMessages } from '@/lib/db/chat';
import { ChatClient } from './ChatClient';

import { getSession } from '@/lib/auth/session';
import { canUseCustomerLink } from '@/lib/auth/customer-links';

export const dynamic = 'force-dynamic';
const loadContext = cache(async (contactId: string) => {
  const [context, viewer] = await Promise.all([loadChatContext(contactId), getSession()]);
  return context && canUseCustomerLink(viewer, context.tenant.id) ? context : null;
});

export async function generateMetadata({ params }: { params: Promise<{ contactId: string }> }): Promise<Metadata> {
  const { contactId } = await params;
  const context = await loadContext(contactId).catch(() => null);
  if (!context || context.tenant.status !== 'active') return { title: 'Chat unavailable' };
  return { title: `Chat with ${context.tenant.name}`, description: `Ask ${context.tenant.name} a question or describe your request.`, robots: { index: false, follow: false } };
}

export default async function PublicChatPage({ params }: { params: Promise<{ contactId: string }> }) {
  const { contactId } = await params;
  const context = await loadContext(contactId).catch(() => null);
  if (!context || context.tenant.status !== 'active') notFound();
  const messages = await loadChatMessages(context.tenant.id, contactId, 30);
  const publicMessages = messages.flatMap(({ id, sender, content, channel, created_at }) =>
    sender === 'customer' || sender === 'ai' || sender === 'owner'
      ? [{ id, role: sender, content, channel, createdAt: created_at }]
      : [],
  );
  return (
    <main className="min-h-dvh bg-[var(--bg)] px-5 py-6 text-[var(--text)] sm:px-8">
      <ChatClient uploadToken={signMediaUploadToken(context.tenant.id, contactId)} contactId={contactId} contactName={context.contact.full_name} tenantName={context.tenant.name} isDanish={context.contact.preferred_language.startsWith('da')} initialMessages={publicMessages} autoReply={context.contact.ai_auto_reply_enabled && context.tenant.reception_mode !== 'human_forward'} />
    </main>
  );
}
