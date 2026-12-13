'use client';

import { useActionState } from 'react';
import { Send } from 'lucide-react';
import { buttonClass } from '@/components/ui/form';
import { useEffectiveDanish } from '@/lib/i18n/LocaleContext';
import { sendCustomerChatMessage } from '../actions';

export function CustomerMessageForm({ contactId, isDanish }: { contactId: string; isDanish: boolean }) {
  const effectiveDanish = useEffectiveDanish(isDanish);
  const [status, action, pending] = useActionState(sendCustomerChatMessage, null);
  return (
    <form action={action} className="space-y-3 border-t border-[var(--line)] p-5">
      <input type="hidden" name="contactId" value={contactId} />
      <label htmlFor="customer-message" className="block text-sm font-medium">
        {effectiveDanish ? 'Besked til kunden' : 'Message to customer'}
      </label>
      <textarea id="customer-message" name="message" required maxLength={2000} rows={3}
        className="surface-raised w-full rounded-xl border border-[var(--line)] p-3 text-sm"
        placeholder={effectiveDanish ? 'Skriv en besked til kundens webchat…' : 'Write a message for the customer’s web chat…'} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={buttonClass('primary', 'sm', 'min-h-11')}>
          <Send size={15} aria-hidden />
          {pending ? (effectiveDanish ? 'Sender…' : 'Sending…') : (effectiveDanish ? 'Send i webchat' : 'Send in web chat')}
        </button>
        <span role="status" className="text-sm text-[var(--text-secondary)]">
          {status === 'sent' ? (effectiveDanish ? 'Besked sendt.' : 'Message sent.') :
            status === 'error' ? (effectiveDanish ? 'Beskeden kunne ikke sendes.' : 'Message could not be sent.') : null}
        </span>
      </div>
    </form>
  );
}
