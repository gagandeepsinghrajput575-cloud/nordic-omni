'use client';

import { useActionState, useState } from 'react';
import { ShieldAlert, Sliders } from 'lucide-react';
import { clientFeaturesAction } from '@/app/(agency)/agency/control-actions';
import { EMPTY_STATE } from '@/lib/actions/types';
import { ALL_FEATURES, parseEnabledFeatures, type FeatureKey } from '@/lib/features/provisioning';
import { Badge, Card, CardHeader } from '@/components/ui/core';
import { Field, FormAlert } from '@/components/ui/form';
import { SubmitButton } from '@/components/ui/SubmitButton';

interface ClientFeaturesCardProps {
  tenantId: string;
  initialFeatures: unknown;
  initialMasterOptOut?: boolean;
  initialAllowedEmails?: unknown;
}

export function ClientFeaturesCard({
  tenantId,
  initialFeatures,
  initialMasterOptOut = false,
  initialAllowedEmails = [],
}: ClientFeaturesCardProps) {
  const [state, action, pending] = useActionState(clientFeaturesAction, EMPTY_STATE);
  const [enabled, setEnabled] = useState<Set<FeatureKey>>(() => new Set(parseEnabledFeatures(initialFeatures)));
  const [masterOptOut, setMasterOptOut] = useState(Boolean(initialMasterOptOut));
  const [emails, setEmails] = useState(
    Array.isArray(initialAllowedEmails) ? initialAllowedEmails.join(', ') : '',
  );

  const toggle = (key: FeatureKey) => {
    setEnabled((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <Card>
      <CardHeader
        title="Client Portal Feature Entitlements"
        hint="Controls which modules appear in the client portal navigation (enforced in PostgreSQL & ClientLayout)."
        action={
          <Badge tone={masterOptOut ? 'danger' : 'accent'}>
            <Sliders size={12} />
            {masterOptOut ? 'Master opt-out active' : `${enabled.size} enabled`}
          </Badge>
        }
      />
      <form action={action}>
        <input type="hidden" name="tenantId" value={tenantId} />
        {masterOptOut
          ? Array.from(enabled).map((key) => (
              <input key={`keep-${key}`} type="hidden" name="features" value={key} />
            ))
          : null}
        <div className="space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            {ALL_FEATURES.map((feature) => {
              const checked = enabled.has(feature.key);
              return (
                <label
                  key={feature.key}
                  className="flex items-start gap-3 rounded-lg border border-[var(--line)] bg-[var(--panel-2)] p-3.5 transition-colors hover:border-[var(--border-strong)]"
                >
                  <input
                    type="checkbox"
                    name="features"
                    value={feature.key}
                    checked={checked}
                    disabled={pending || masterOptOut}
                    onChange={() => toggle(feature.key)}
                    className="mt-0.5 h-4 w-4 accent-[var(--text)]"
                  />
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-[var(--text)]">{feature.label}</p>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--muted)]">
                      {feature.description}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>

          <label className="flex items-start gap-3 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-soft)] p-3.5">
            <input
              type="checkbox"
              name="masterOptOut"
              checked={masterOptOut}
              disabled={pending}
              onChange={(e) => setMasterOptOut(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--danger)]"
            />
            <div>
              <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--danger)]">
                <ShieldAlert size={14} /> Master AI Opt-Out (Kill Switch)
              </p>
              <p className="mt-0.5 text-[11.5px] text-[var(--text-secondary)]">
                Immediately hides all AI feature tabs in the client portal and pauses automated capabilities.
              </p>
            </div>
          </label>

          <Field
            htmlFor="allowed-sender-emails"
            label="Whitelisted outbound sender emails"
            hint="Comma-separated addresses authorized for this workspace"
          >
            <input
              id="allowed-sender-emails"
              name="allowedSenderEmails"
              type="text"
              value={emails}
              disabled={pending}
              onChange={(e) => setEmails(e.target.value)}
              placeholder="morten@danskbyg.dk, info@danskbyg.dk"
              className="input"
            />
          </Field>

          {state.error || state.message ? (
            <FormAlert tone={state.error ? 'error' : 'success'}>
              {state.error || state.message}
            </FormAlert>
          ) : null}
        </div>
        <div className="form-footer">
          <SubmitButton pendingLabel="Saving entitlements…">Save client entitlements</SubmitButton>
        </div>
      </form>
    </Card>
  );
}
