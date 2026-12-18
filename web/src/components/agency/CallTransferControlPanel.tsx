'use client';

import { formatTime } from '@/lib/i18n/format';
import { useActionState, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  PhoneCall,
  PhoneForwarded,
  Radio,
  RefreshCw,
  Router,
  ShieldCheck,
} from 'lucide-react';
import { telephonyConfigAction } from '@/app/(agency)/agency/control-actions';
import { EMPTY_STATE } from '@/lib/actions/types';
import type {
  CallTransferRow,
  LiveCallSessionRow,
  TelephonyNumberRow,
  TenantTelephonyConfig,
} from '@/lib/db/telephony';
import { Badge, Card, CardHeader } from '@/components/ui/core';
import { Field, FormAlert, Input, Select, buttonClass } from '@/components/ui/form';
import { SubmitButton } from '@/components/ui/SubmitButton';

interface CallTransferControlPanelProps {
  tenantId: string;
  tenantName: string;
  config: TenantTelephonyConfig;
  availableNumbers: TelephonyNumberRow[];
  recentCalls: LiveCallSessionRow[];
  recentTransfers: CallTransferRow[];
}

export function CallTransferControlPanel({
  tenantId,
  tenantName,
  config,
  availableNumbers,
  recentCalls,
  recentTransfers,
}: CallTransferControlPanelProps) {
  const [state, action, pending] = useActionState(telephonyConfigAction, EMPTY_STATE);
  const [selectedDid, setSelectedDid] = useState(config.flynumberDid ?? '');
  const [receptionMode, setReceptionMode] = useState(config.receptionMode);
  const [telephonyMode, setTelephonyMode] = useState(config.telephonyMode);
  const [status, setStatus] = useState(config.status === 'archived' ? 'paused' : config.status);
  const [transferEnabled, setTransferEnabled] = useState(config.transferEnabled);
  const [transferTargetPhone, setTransferTargetPhone] = useState(
    config.transferTargetPhone ?? config.ownerPhone ?? '',
  );
  const [onHuman, setOnHuman] = useState(config.transferConditions.on_human_request);
  const [onEmergency, setOnEmergency] = useState(config.transferConditions.on_emergency);
  const [onAfterHours, setOnAfterHours] = useState(config.transferConditions.on_after_hours);
  const [minValueDkk, setMinValueDkk] = useState(String(config.transferConditions.min_value_dkk));
  const [recordCalls, setRecordCalls] = useState(config.recordCalls);

  const [sipBusy, setSipBusy] = useState(false);
  const [sipMessage, setSipMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [transferBusyId, setTransferBusyId] = useState<string | null>(null);
  const [transferFeedback, setTransferFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [transfers, setTransfers] = useState<CallTransferRow[]>(recentTransfers);

  const matchedNumber = availableNumbers.find((n) => n.e164 === selectedDid);
  const effectiveHandoffPhone = transferTargetPhone.trim() || config.ownerPhone.trim();
  const handoffArmed = receptionMode === 'human_forward' || (receptionMode === 'hybrid' && transferEnabled);
  const handoffNeedsPhone = handoffArmed && !effectiveHandoffPhone;

  async function handleProvisionSip() {
    if (!selectedDid.trim()) {
      setSipMessage({ ok: false, text: 'Enter or select a +45 DID number before syncing LiveKit SIP.' });
      return;
    }
    setSipBusy(true);
    setSipMessage(null);
    try {
      const response = await fetch('/api/telephony/provision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId,
          e164: selectedDid.trim(),
          numberId: matchedNumber?.id,
        }),
      });
      const payload = (await response.json()) as { ok?: boolean; detail?: string; error?: string };
      setSipMessage({
        ok: Boolean(payload.ok),
        text: payload.detail || payload.error || 'LiveKit SIP sync completed.',
      });
    } catch {
      setSipMessage({ ok: false, text: 'Could not reach the LiveKit SIP provisioning endpoint.' });
    } finally {
      setSipBusy(false);
    }
  }

  async function handleLiveTransfer(call: LiveCallSessionRow) {
    setTransferBusyId(call.id);
    setTransferFeedback(null);
    try {
      const response = await fetch('/api/telephony/transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId,
          roomName: call.room_name,
          callLogId: call.id,
          contactId: call.contact_id,
          targetPhone: transferTargetPhone.trim() || config.ownerPhone,
          reason: 'agency_operator_transfer',
        }),
      });
      const payload = (await response.json()) as {
        ok?: boolean;
        detail?: string;
        error?: string;
        transfer?: CallTransferRow | null;
      };
      if (payload.transfer) {
        setTransfers((prev) => [payload.transfer!, ...prev].slice(0, 20));
      }
      setTransferFeedback({
        ok: Boolean(payload.ok),
        text: payload.detail || payload.error || 'Transfer attempt finished.',
      });
    } catch {
      setTransferFeedback({ ok: false, text: 'Could not reach the live transfer endpoint.' });
    } finally {
      setTransferBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Call System, Number Selection & Owner Transfer"
          hint={`Configure inbound DID routing, AI vs. human handoff, and live SIP transfer rules for ${tenantName}.`}
          action={<Badge tone="accent"><ShieldCheck size={12} />PostgreSQL + LiveKit SIP</Badge>}
        />
        <form action={action}>
          <input type="hidden" name="tenantId" value={tenantId} />
          <div className="grid gap-5 p-5 sm:grid-cols-2 xl:grid-cols-3">
            <Field htmlFor="call-status" label="Workspace call status">
              <Select
                id="call-status"
                name="status"
                value={status}
                disabled={pending}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="active">Active — accepting calls</option>
                <option value="paused">Paused — temporarily offline</option>
                <option value="suspended">Suspended — access blocked</option>
              </Select>
            </Field>

            <Field htmlFor="call-telephony-mode" label="Call transport">
              <Select
                id="call-telephony-mode"
                name="telephonyMode"
                value={telephonyMode}
                disabled={pending}
                onChange={(e) => setTelephonyMode(e.target.value as 'zero_cost_webrtc' | 'paid_sip_trunk')}
              >
                <option value="paid_sip_trunk">Dedicated SIP Trunk (+45 PSTN DID)</option>
                <option value="zero_cost_webrtc">Zero-Cost Browser WebRTC Only</option>
              </Select>
            </Field>

            <Field htmlFor="call-reception-mode" label="Reception & handoff mode" hint="Applies to the next inbound call; a call already in progress is not moved.">
              <Select
                id="call-reception-mode"
                name="receptionMode"
                value={receptionMode}
                disabled={pending}
                onChange={(e) => {
                  const next = e.target.value as 'voice_ai' | 'human_forward' | 'hybrid';
                  setReceptionMode(next);
                  if (next === 'voice_ai') setTransferEnabled(false);
                }}
              >
                <option value="hybrid">Hybrid — AI answers, live SIP transfer to owner when needed</option>
                <option value="voice_ai">Voice AI only — qualify & log callbacks (no live transfer)</option>
                <option value="human_forward">Direct Human Forward — immediately transfer PSTN to owner</option>
              </Select>
            </Field>

            <Field
              htmlFor="call-did-picker"
              label="Select from DID inventory"
              hint="Pick an unassigned pool number or current DID"
            >
              <Select
                id="call-did-picker"
                value={availableNumbers.some((n) => n.e164 === selectedDid) ? selectedDid : ''}
                disabled={pending}
                onChange={(e) => {
                  if (e.target.value) setSelectedDid(e.target.value);
                }}
              >
                <option value="">Custom / enter DID manually →</option>
                {availableNumbers.map((num) => (
                  <option key={num.id} value={num.e164}>
                    {num.e164} · {num.label} ({num.tenant_id === tenantId ? 'assigned here' : num.tenant_name || 'pool'})
                  </option>
                ))}
              </Select>
            </Field>

            <Field
              htmlFor="call-did-input"
              label="Assigned DID number (E.164)"
              hint="Saved to tenants.flynumber_did & inventory"
            >
              <Input
                id="call-did-input"
                name="did"
                type="tel"
                value={selectedDid}
                disabled={pending}
                onChange={(e) => setSelectedDid(e.target.value)}
                placeholder="+4532123456"
              />
            </Field>

            <Field
              htmlFor="call-transfer-target"
              label="Owner transfer phone (E.164)"
              hint={`Falls back to owner phone (${config.ownerPhone || 'not set'}) if blank`}
            >
              <Input
                id="call-transfer-target"
                name="transferTargetPhone"
                type="tel"
                value={transferTargetPhone}
                disabled={pending}
                onChange={(e) => setTransferTargetPhone(e.target.value)}
                placeholder="+4530405060"
              />
            </Field>
          </div>

          <div className="border-t border-[var(--line)] bg-[var(--bg-raised)] p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-[var(--text)]">
                Automatic AI-to-Owner Transfer Rules
              </p>
              <Badge tone={transferEnabled ? 'success' : 'neutral'} dot>
                {transferEnabled ? 'Live transfer enabled' : 'Callback only'}
              </Badge>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="flex items-center gap-2.5 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3.5 py-2.5 text-[12.5px]">
                <input
                  type="checkbox"
                  name="transferEnabled"
                  checked={transferEnabled && receptionMode !== 'voice_ai'}
                  disabled={receptionMode === 'voice_ai'}
                  onChange={(e) => setTransferEnabled(e.target.checked)}
                  className="h-4 w-4 accent-[var(--text)]"
                />
                <span>Enable live SIP transfer tool (`transfer_call_to_owner`)</span>
              </label>
              <label className="flex items-center gap-2.5 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3.5 py-2.5 text-[12.5px]">
                <input
                  type="checkbox"
                  name="transferOnHuman"
                  checked={onHuman}
                  onChange={(e) => setOnHuman(e.target.checked)}
                  className="h-4 w-4 accent-[var(--text)]"
                />
                <span>Transfer when caller asks for a human/owner</span>
              </label>
              <label className="flex items-center gap-2.5 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3.5 py-2.5 text-[12.5px]">
                <input
                  type="checkbox"
                  name="transferOnEmergency"
                  checked={onEmergency}
                  onChange={(e) => setOnEmergency(e.target.checked)}
                  className="h-4 w-4 accent-[var(--text)]"
                />
                <span>Transfer on urgent emergency keywords</span>
              </label>
              <label className="flex items-center gap-2.5 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3.5 py-2.5 text-[12.5px]">
                <input
                  type="checkbox"
                  name="transferOnAfterHours"
                  checked={onAfterHours}
                  onChange={(e) => setOnAfterHours(e.target.checked)}
                  className="h-4 w-4 accent-[var(--text)]"
                />
                <span>Transfer outside business hours</span>
              </label>
              <label className="flex items-center gap-2.5 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3.5 py-2.5 text-[12.5px]">
                <input
                  type="checkbox"
                  name="recordCalls"
                  checked={recordCalls}
                  onChange={(e) => setRecordCalls(e.target.checked)}
                  className="h-4 w-4 accent-[var(--text)]"
                />
                <span>Record calls with Danish consent notice</span>
              </label>
              <div className="flex items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3.5 py-2 text-[12.5px]">
                <span className="shrink-0 text-[var(--muted)]">High-value floor (DKK):</span>
                <input
                  type="number"
                  name="minValueDkk"
                  min={0}
                  step={5000}
                  value={minValueDkk}
                  onChange={(e) => setMinValueDkk(e.target.value)}
                  className="w-full bg-transparent text-right font-mono text-[12.5px] tabular-nums outline-none"
                />
              </div>
            </div>
          </div>

          <div className="grid gap-3 border-t border-[var(--line)] px-5 py-4 text-[12px] leading-5 text-[var(--muted)] sm:grid-cols-3">
            <p>
              <Radio size={15} className="mb-1.5 text-[var(--accent-primary)]" />
              <strong className="text-[var(--text)]">Hybrid (Recommended)</strong>
              <br />
              AI qualifies callers, quotes catalog ranges, and executes live SIP transfer to the owner when rules trigger.
            </p>
            <p>
              <Bot size={15} className="mb-1.5 text-[var(--accent-primary)]" />
              <strong className="text-[var(--text)]">Voice AI Only</strong>
              <br />
              AI handles full reception and logs urgent callbacks without transferring calls out to the owner phone.
            </p>
            <p>
              <PhoneForwarded size={15} className="mb-1.5 text-[var(--accent-primary)]" />
              <strong className="text-[var(--text)]">Direct Human Forward</strong>
              <br />
              Immediately transfers inbound PSTN calls to the owner phone via LiveKit SIP without AI screening. If the transfer cannot be placed, the caller continues with the AI.
            </p>
          </div>

          <div className="space-y-2 px-5 pb-4">
            {handoffNeedsPhone ? (
              <FormAlert tone="error">
                Add an owner transfer phone before saving. Human handoff cannot dial an empty number, so
                calls would fall back to the AI or to a callback.
              </FormAlert>
            ) : null}
            {state.error || state.message ? (
              <FormAlert tone={state.error ? 'error' : 'success'}>
                {state.error || state.message}
              </FormAlert>
            ) : null}
            {sipMessage ? (
              <FormAlert tone={sipMessage.ok ? 'success' : 'error'}>{sipMessage.text}</FormAlert>
            ) : null}
          </div>

          <div className="form-footer flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => void handleProvisionSip()}
              disabled={sipBusy || !selectedDid.trim()}
              className={buttonClass('secondary', 'sm')}
            >
              {sipBusy ? <RefreshCw size={14} className="animate-spin" /> : <Router size={14} />}
              {sipBusy ? 'Syncing LiveKit SIP…' : 'Sync DID to LiveKit SIP Trunk'}
            </button>
            <SubmitButton pendingLabel="Saving call policy…">Save call & transfer policy</SubmitButton>
          </div>
        </form>
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Live & Recent Calls"
            hint="Transfer an active SIP call directly to the owner from here."
            action={<Badge tone="neutral">{recentCalls.length}</Badge>}
          />
          {transferFeedback ? (
            <div className="px-5 pt-4">
              <FormAlert tone={transferFeedback.ok ? 'success' : 'error'}>
                {transferFeedback.text}
              </FormAlert>
            </div>
          ) : null}
          {recentCalls.length === 0 ? (
            <p className="p-5 text-[13px] text-[var(--muted)]">No calls recorded for this workspace yet.</p>
          ) : (
            <ul className="divide-y divide-[var(--line)]">
              {recentCalls.map((call) => {
                const isActive = ['ringing', 'in_progress', 'dire_hold_for_owner', 'merged_live_with_owner'].includes(call.status);
                return (
                  <li key={call.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[13px] font-medium text-[var(--text)]">
                          {call.contact_name || call.contact_phone || call.room_name}
                        </span>
                        <Badge tone={isActive ? 'success' : 'neutral'} dot={isActive}>
                          {call.status.replaceAll('_', ' ')}
                        </Badge>
                        <Badge tone="neutral">
                          {call.channel === 'voice_inbound' ? 'SIP' : 'WebRTC'}
                        </Badge>
                      </div>
                      <p className="mt-1 truncate font-mono text-[11px] text-[var(--muted)]">
                        {call.room_name} · {call.duration_seconds}s
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={transferBusyId === call.id || !isActive || call.status === 'merged_live_with_owner'}
                      onClick={() => void handleLiveTransfer(call)}
                      className={buttonClass(isActive ? 'primary' : 'secondary', 'sm')}
                    >
                      <PhoneForwarded size={13} />
                      {transferBusyId === call.id ? 'Transferring…' : 'Transfer to owner'}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Transfer Audit Trail"
            hint="Every AI-initiated and operator-initiated transfer attempt."
            action={<Badge tone="neutral"><PhoneCall size={12} />{transfers.length}</Badge>}
          />
          {transfers.length === 0 ? (
            <p className="p-5 text-[13px] text-[var(--muted)]">No owner transfer attempts recorded yet.</p>
          ) : (
            <ul className="divide-y divide-[var(--line)]">
              {transfers.map((tr) => (
                <li key={tr.id} className="px-5 py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2
                        size={14}
                        className={tr.status === 'confirmed' ? 'text-[var(--success)]' : 'text-[var(--muted)]'}
                      />
                      <span className="font-mono text-[12px] font-medium text-[var(--text)]">
                        {tr.target_phone}
                      </span>
                      <Badge
                        tone={
                          tr.status === 'confirmed'
                            ? 'success'
                            : tr.status === 'failed'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {tr.status.replaceAll('_', ' ')}
                      </Badge>
                    </div>
                    <span className="font-mono text-[11px] text-[var(--muted)]">
                      {tr.initiated_by} · {formatTime(tr.created_at, 'da', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                    {tr.detail || tr.reason}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
