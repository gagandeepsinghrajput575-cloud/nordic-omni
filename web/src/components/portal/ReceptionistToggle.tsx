'use client';

import { useActionState } from 'react';
import { EMPTY_STATE, type ActionState } from '@/lib/actions/types';

/**
 * The AI-receptionist on/off switch. The server action owns authorization and
 * validation; this only renders the pending, error and truthful routing state.
 *
 * `toolbar` is the compact demo/preview switch; `card` is the Today-card control
 * a workspace owner uses, with an explicit state pill and a 44px action button.
 */
export function ReceptionistToggle({
  tenantId,
  enabled,
  isDanish,
  action,
  variant = 'toolbar',
}: {
  tenantId: string;
  enabled: boolean;
  isDanish: boolean;
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  variant?: 'toolbar' | 'card';
}) {
  const [state, formAction, pending] = useActionState(action, EMPTY_STATE);
  const t = (da: string, en: string) => (isDanish ? da : en);
  const note = pending
    ? t('Gemmer…', 'Saving…')
    : state.error
      ? state.error
      : state.ok && state.message
        ? state.message
        : enabled
          ? t('AI svarer på nye opkald', 'AI answers new calls')
          : t('Nye opkald stilles til din telefon', 'New calls go to your phone');

  if (variant === 'card') {
    return (
      <div className="flex w-full min-w-0 flex-col items-end gap-1 sm:w-auto">
        <form action={formAction}>
          <input type="hidden" name="tenantId" value={tenantId} />
          <input type="hidden" name="enabled" value={enabled ? 'false' : 'true'} />
          <button
            type="submit"
            role="switch"
            aria-checked={enabled}
            aria-label={
              isDanish
                ? enabled ? 'Slå receptionisten fra' : 'Slå receptionisten til'
                : enabled ? 'Turn receptionist off' : 'Turn receptionist on'
            }
            disabled={pending}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] disabled:opacity-60"
          >
            <span
              aria-hidden
              className={`relative h-6 w-11 rounded-full border transition-colors ${enabled ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]' : 'border-[var(--border-control)] bg-[var(--bg-raised)]'}`}
            >
              <span
                className={`absolute start-1 top-1 h-4 w-4 rounded-full motion-safe:transition-transform ${enabled ? 'translate-x-5 bg-[var(--accent-contrast)]' : 'bg-[var(--muted)]'}`}
              />
            </span>
          </button>
        </form>
        <p
          role="status"
          className={`max-w-[300px] text-end text-[10.5px] leading-4 ${state.error ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`}
        >
          {note}
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col items-end gap-1">
      <form action={formAction}>
        <input type="hidden" name="tenantId" value={tenantId} />
        <input type="hidden" name="enabled" value={enabled ? 'false' : 'true'} />
        <button
          type="submit"
          role="switch"
          aria-checked={enabled}
          aria-label={isDanish ? 'AI-receptionist' : 'AI receptionist'}
          disabled={pending}
          className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--surface-raised)] px-3 text-xs font-semibold text-[var(--text)] hover:border-[var(--accent-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] disabled:opacity-60"
        >
          <span>{isDanish ? 'AI-opkald' : 'AI callers'}</span>
          <span
            aria-hidden
            className={`relative h-5 w-9 rounded-full border ${enabled ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]' : 'border-[var(--border-control)] bg-[var(--bg-raised)]'}`}
          >
            <span
              className={`absolute start-0.5 top-0.5 h-3.5 w-3.5 rounded-full motion-safe:transition-transform ${enabled ? 'translate-x-4 bg-[var(--accent-contrast)]' : 'bg-[var(--muted)]'}`}
            />
          </span>
          <span>{enabled ? (isDanish ? 'Til' : 'On') : isDanish ? 'Fra' : 'Off'}</span>
        </button>
      </form>
      <p
        role="status"
        className={`max-w-[300px] text-end text-[10.5px] leading-4 ${state.error ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`}
      >
        {note}
      </p>
    </div>
  );
}
