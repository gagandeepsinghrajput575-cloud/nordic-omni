import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  RECEPTION_MODES,
  aiAnswersCalls,
  isReceptionMode,
  receptionModeForToggle,
  receptionModeOrDefault,
  usableHandoffPhone,
  validateReceptionChange,
} from '../src/lib/db/telephony';
import { canToggleDemoReceptionist, isReadOnlySession } from '../src/lib/auth/guard';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('reception modes are a closed set and the toggle maps to exactly two', () => {
  assert.deepEqual([...RECEPTION_MODES], ['voice_ai', 'human_forward', 'hybrid']);
  assert.equal(receptionModeForToggle(true), 'voice_ai');
  assert.equal(receptionModeForToggle(false), 'human_forward');
  assert.equal(receptionModeForToggle(aiAnswersCalls('voice_ai')), 'voice_ai');
  assert.equal(receptionModeForToggle(aiAnswersCalls('human_forward')), 'human_forward');
  // Hybrid is AI-answering too, but the two-state switch cannot restore it:
  // turning it back on lands on voice_ai (documented lossy transition).
  assert.equal(receptionModeForToggle(aiAnswersCalls('hybrid')), 'voice_ai');
  assert.equal(aiAnswersCalls('voice_ai'), true);
  assert.equal(aiAnswersCalls('hybrid'), true);
  assert.equal(aiAnswersCalls('human_forward'), false);
});

test('unknown reception values are rejected and read as AI answering', () => {
  for (const value of ['', 'ai_first', 'HUMAN_FORWARD', null, undefined, 1]) {
    assert.equal(isReceptionMode(value), false);
    assert.equal(receptionModeOrDefault(value), 'voice_ai');
  }
  assert.equal(isReceptionMode('human_forward'), true);
});

test('handoff validation requires a usable owner phone only when a person can take the call', () => {
  // AI-only never needs a handoff number.
  assert.equal(validateReceptionChange({ mode: 'voice_ai' }), null);

  // Direct human forward ALWAYS needs one: the worker forwards before the AI speaks.
  assert.match(validateReceptionChange({ mode: 'human_forward' }) ?? '', /owner phone/i);
  assert.match(validateReceptionChange({ mode: 'human_forward', ownerPhone: '123' }) ?? '', /owner phone/i);

  // Hybrid needs one only when live transfer is armed.
  assert.equal(
    validateReceptionChange({ mode: 'hybrid', transferEnabled: false }),
    null,
  );
  assert.match(
    validateReceptionChange({ mode: 'hybrid', transferEnabled: true }) ?? '',
    /owner phone/i,
  );
  assert.equal(
    validateReceptionChange({ mode: 'hybrid', transferEnabled: true, ownerPhone: '+4530405060' }),
    null,
  );
  assert.equal(
    validateReceptionChange({ mode: 'human_forward', transferTargetPhone: '30 40 50 60' }),
    null,
  );
});

test('the handoff number prefers the explicit transfer target and ignores invalid values', () => {
  assert.equal(
    usableHandoffPhone({ ownerPhone: '+4530405060', transferTargetPhone: '+4520112233' }),
    '+4520112233',
  );
  assert.equal(usableHandoffPhone({ ownerPhone: '30 40 50 60' }), '+4530405060');
  assert.equal(usableHandoffPhone({ ownerPhone: '123', transferTargetPhone: '' }), null);
  assert.equal(usableHandoffPhone({}), null);
});

test('the portal toggle writes through one locked, audited DB path', () => {
  const db = read('../src/lib/db/telephony.ts');
  const action = read('../src/app/(client)/portal/reception-actions.ts');
  const layout = read('../src/app/(client)/portal/layout.tsx');

  assert.match(db, /export async function setTenantReceptionModeDb/);
  assert.match(db, /for update/);
  assert.match(db, /previousMode/);
  assert.match(db, /validateReceptionChange\(/);

  assert.match(action, /setTenantReceptionModeDb\(/);
  assert.match(action, /resolvePortalTenant\(session\)/);
  assert.match(action, /requireDemoWorkspace: demoAllowed && !ownerAllowed/);
  assert.match(action, /enabledRaw !== 'true' && enabledRaw !== 'false'/);
  assert.doesNotMatch(action, /adminSql/);

  assert.match(layout, /aiAnswersCalls\(receptionModeOrDefault\(tenant\.reception_mode\)\)/);
  assert.doesNotMatch(layout, /reception_mode !== 'human_forward'/);
  assert.match(layout, /<ReceptionistToggle/);
});

test('the demo toggle is one allowlisted action, not a read-only bypass', () => {
  const demoViewer = { isAgency: false, isDemoViewer: true };
  const agencyInPreview = { isAgency: true };

  // Allowed: the demo link and agency preview, in a demo workspace.
  assert.equal(
    canToggleDemoReceptionist(demoViewer, { isAgencyPreview: false, isDemoView: true }),
    true,
  );
  assert.equal(
    canToggleDemoReceptionist(agencyInPreview, { isAgencyPreview: true, isDemoView: false }),
    true,
  );
  assert.equal(
    canToggleDemoReceptionist(agencyInPreview, { isAgencyPreview: false, isDemoView: true }),
    true,
  );

  // Rejected: a real client owner, an agency console session, a stale preview
  // and the local read-only fallback.
  assert.equal(
    canToggleDemoReceptionist({ isAgency: false }, { isAgencyPreview: false, isDemoView: false }),
    false,
  );
  assert.equal(
    canToggleDemoReceptionist({ isAgency: false, isDemoViewer: true }, { isAgencyPreview: false, isDemoView: false }),
    false,
  );
  assert.equal(
    canToggleDemoReceptionist(agencyInPreview, { isAgencyPreview: false, isDemoView: false }),
    false,
  );
  assert.equal(
    canToggleDemoReceptionist({ isAgency: true, isLocalViewerFallback: true }, { isAgencyPreview: true, isDemoView: true }),
    false,
  );
  assert.equal(canToggleDemoReceptionist(null, { isAgencyPreview: true, isDemoView: true }), false);

  // Every other mutation path still treats the same demo session as read-only.
  assert.equal(isReadOnlySession(demoViewer), true);
  assert.equal(isReadOnlySession({ isLocalViewerFallback: true }), true);
});

test('the demo toggle re-checks the demo workspace under the row lock', () => {
  const db = read('../src/lib/db/telephony.ts');
  const action = read('../src/app/(client)/portal/reception-actions.ts');
  // The DB path is the last line of defense for workspace type and mode enum.
  assert.match(db, /if \(options\.requireDemoWorkspace && workspaceType !== 'demo'\)/);
  assert.match(db, /if \(!isReceptionMode\(previousMode\)\)/);
  assert.match(db, /for update/);
  // The action uses the allowlist instead of rejecting demo sessions wholesale.
  assert.match(action, /canToggleDemoReceptionist\(session,/);
  assert.match(action, /requireDemoWorkspace: demoAllowed && !ownerAllowed/);
  assert.doesNotMatch(action, /isReadOnlySession/);
  assert.doesNotMatch(action, /adminSql/);
});

test('guide and receptionist toggle are shared by demo and agency preview', () => {
  const layout = read('../src/app/(client)/portal/layout.tsx');
  const shell = read('../src/components/shell/AppShell.tsx');
  // Both entries live in the same toolbar, with no demo-only branch.
  assert.match(layout, /<PortalGuide/);
  assert.match(layout, /canToggleReceptionist \? \(\s*<ReceptionistToggle/);
  assert.match(layout, /isAgencyPreview \|\| Boolean\(isDemoView\)/);
  // The banner is agency chrome: preview only, never demo.
  assert.match(layout, /const previewBanner = isAgencyPreview \?/);
  // The shell renders that toolbar on desktop and mobile alike.
  assert.match(shell, /mobile-toolbar/);
  assert.match(shell, /\{toolbar\}/);
});

test('the Today card switch is offered to demo and preview audiences, not only owners', () => {
  const overview = read('../src/components/portal/PortalOverview.tsx');
  // The home card must not exclude demo workspaces: the server action already
  // allowlists that one mutation, and the DB re-checks it under a row lock.
  assert.match(overview, /showReceptionSwitch = !previewHref && tenant\.reception_mode !== undefined/);
  assert.doesNotMatch(overview, /showReceptionSwitch =[^;]*workspace_type !== 'demo'/);
  assert.match(overview, /<ReceptionistToggle[\s\S]{0,400}?variant="card"/);
});

test('agency controls validate the handoff phone before saving', () => {
  const actions = read('../src/app/(agency)/agency/control-actions.ts');
  assert.match(actions, /isReceptionMode\(receptionRaw\)/);
  assert.match(actions, /validateReceptionChange\(/);
  // Both the workspace controls and the telephony panel go through the guard.
  assert.equal((actions.match(/validateReceptionChange\(/g) ?? []).length, 2);
  assert.match(actions, /const transferEnabled = receptionRaw === 'voice_ai' \? false/);
});

test('the UI is honest about next-call scope and missing phone numbers', () => {
  const panel = read('../src/components/agency/CallTransferControlPanel.tsx');
  assert.match(panel, /Applies to the next inbound call/);
  assert.match(panel, /handoffNeedsPhone/);
  assert.match(panel, /If the transfer cannot be placed, the caller continues with the AI/);
});

test('worker contract: human_forward only bypasses the AI on SIP and falls back to AI', () => {
  const worker = read('../../agent-worker/main.py');
  assert.match(worker, /def human_forward_ready\(/);
  assert.match(worker, /human_first = human_forward_ready\(tenant, sip_call=sip_call\)/);
  assert.match(worker, /tenant\.get\("transfer_target_phone"\) or tenant\.get\("owner_phone"\)/);
  assert.match(worker, /record_human_forward_callback/);
  assert.match(worker, /announce_human_forward_failure/);
});

test('worker transfer tool is gated on transfer_enabled and a handoff-capable mode', () => {
  const agent = read('../../agent-worker/agents/customer_agent.py');
  assert.match(agent, /transfer_enabled = bool\(self\.tenant\.get\("transfer_enabled", True\)\)/);
  assert.match(agent, /reception_mode in \("hybrid", "human_forward"\)/);
  assert.match(agent, /No owner transfer phone number configured; logged urgent owner callback\./);
});

test('web call entry points agree with the stored mode', () => {
  const token = read('../src/app/api/livekit/token/route.ts');
  assert.match(token, /reception_mode === 'human_forward' && requestedRole === 'customer'/);
  const textTurn = read('../src/lib/ai/receptionist-text-turn.ts');
  assert.match(textTurn, /reception_mode === 'human_forward'/);
});
