import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  appendChatMessage,
  loadChatContext,
  loadChatMessages,
  mergeContactMemory,
  updateChatContactState,
} from '@/lib/db/chat';
import {
  listRecentContactMediaInspectionsRecord,
  recordChatEstimate,
  requestChatInspection,
} from '@/lib/db/trusted-records';
import { dispatchWebhookEvent } from '@/lib/webhooks';
import {
  detectCustomerAcceptanceIntent,
  ensureChatComplianceReply,
  generateChatTurn,
} from '@/lib/ai/customer-chat';
import { recordEscalation, type EscalationReason } from '@/lib/ai/escalation';
import { calculateEstimate } from '@/lib/estimation';
import {
  applyDanishVatOnce,
  sanitizePublicEstimatePayload,
  type PublicEstimatePayload,
} from '@/lib/quotes/quote-compliance';
import { lookupDanishAddressDawa } from '@/lib/quotes/dawa-address';
import { tryCalculateTenantUnitEconomics } from '@/lib/quotes/unit-economics-engine';
import { FixedWindowRateLimiter } from '@/lib/livekit/policy';

import { getSession } from '@/lib/auth/session';
import { canUseCustomerLink } from '@/lib/auth/customer-links';

export const dynamic = 'force-dynamic';

const BodySchema = z.object({ message: z.string().trim().min(1).max(700) });
const limiter = new FixedWindowRateLimiter(20, 5 * 60_000);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function ip(request: NextRequest): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    '127.0.0.1'
  );
}

function deterministicEscalation(
  text: string,
  policy: Record<string, unknown>,
): { reason: EscalationReason; briefing: string } | null {
  const normalized = text.toLowerCase();
  const emergency = [
    ...((policy.emergency_keywords as string[] | undefined) ?? []),
    ...((policy.emergencies as string[] | undefined) ?? []),
    'brand', 'gaslæk', 'lugter af gas', 'strømstød', 'kollaps', 'ulovlig', 'sikkerhedsrisiko',
    'vandskade', 'sprunget rør', 'oversvømmelse', 'burst pipe', 'water damage', 'flooding',
    'gas leak', 'smell gas', 'electric shock',
  ].map((value) => String(value).toLowerCase());
  if (emergency.some((keyword) => keyword.length > 2 && normalized.includes(keyword))) {
    return {
      reason: 'high_value_emergency',
      briefing: `Akut eller sikkerhedskritisk henvendelse: ${text.slice(0, 500)}`,
    };
  }
  if (/(menneske|rigtig person|chef|ejer|tale med en person|ikke tale med en ai|ikke snakke med en ai|robot|chatbot|human|real person|manager|owner|stop acting like a bot)/i.test(text)) {
    return { reason: 'human_requested', briefing: `Kunden beder om en person: ${text.slice(0, 500)}` };
  }
  if (/(elendig|skandal|sur|vred|rasende|fucking|usmagelig|advokat|lawyer|sue|klage)/i.test(text)) {
    return { reason: 'angry_customer', briefing: `Kunden er vred eller truer med klage: ${text.slice(0, 500)}` };
  }
  return null;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ contactId: string }> },
) {
  const { contactId } = await params;
  if (!UUID.test(contactId)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  if (!limiter.allow(`${contactId}:${ip(request)}`)) {
    return NextResponse.json(
      { error: 'Too many messages. Try again shortly.' },
      { status: 429, headers: { 'Retry-After': '300' } },
    );
  }

  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Write a short message first.' }, { status: 400 });
  }
  const text = parsed.data.message;

  const [context, viewer] = await Promise.all([loadChatContext(contactId), getSession()]);
  if (!context || context.tenant.status !== 'active' || !canUseCustomerLink(viewer, context.tenant.id)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const inbound = await appendChatMessage({
    tenantId: context.tenant.id,
    contactId,
    channel: 'web_chat',
    direction: 'inbound',
    sender: 'customer',
    content: text,
    metadata: { source: 'public_chat' },
  });

  if (context.tenant.reception_mode === 'human_forward') {
    return NextResponse.json({ ok: true, handedOver: true, reply: null,
      notice: context.contact.preferred_language.startsWith('da') ? 'Kontoret håndterer opkald personligt. Ring til hovednummeret.' : 'This office handles calls personally. Please call the main number.', message: inbound });
  }
  if (!context.contact.ai_auto_reply_enabled) {
    return NextResponse.json({
      ok: true,
      handedOver: true,
      reply: null,
      notice:
        context.contact.preferred_language.startsWith('da')
          ? 'Kontoret har overtaget denne samtale. Din besked er gemt.'
          : 'The office has taken over this conversation. Your message is saved.',
      message: inbound,
    });
  }

  const history = await loadChatMessages(context.tenant.id, contactId, 12);
  const hasPriorAiTurn = history.some((message) => message.sender === 'ai');
  const isDanish = context.contact.preferred_language.startsWith('da');
  const acceptanceIntent = detectCustomerAcceptanceIntent(text);
  const result = await generateChatTurn(context, history);

  // An automated AI price indication or chat message can never transition to a closed/won agreement.
  if (result.stage === 'closed_won') {
    result.stage = 'qualified';
  }

  let estimateView: PublicEstimatePayload | null = null;
  let estimateId: string | null = null;

  if (result.estimate) {
    try {
      const recentMedia = await listRecentContactMediaInspectionsRecord(context.tenant.id, contactId).catch(() => []);
      const latestInspection = recentMedia[0]?.ai_inspection_json ?? null;
      const needsDawa =
        Boolean(result.estimate.followup_notes?.trim()) &&
        (!result.estimate.municipality || result.estimate.floor_number == null || !result.estimate.building_type);
      const dawa = needsDawa ? await lookupDanishAddressDawa(result.estimate.followup_notes) : null;
      const resolvedMunicipality = result.estimate.municipality ?? dawa?.municipality ?? null;
      const resolvedFloor = result.estimate.floor_number ?? dawa?.floorNumber ?? null;
      const rawBuildingType = result.estimate.building_type ?? dawa?.buildingTypeHint ?? null;
      const resolvedBuildingType: 'villa' | 'apartment' | 'unknown' | null =
        rawBuildingType === 'apartment'
          ? 'apartment'
          : rawBuildingType === 'villa' || rawBuildingType === 'townhouse'
            ? 'villa'
            : rawBuildingType
              ? 'unknown'
              : null;
      const chatAccess =
        resolvedMunicipality != null ||
        resolvedFloor != null ||
        result.estimate.has_elevator != null
          ? {
              municipality: resolvedMunicipality,
              floorNumber: resolvedFloor,
              hasElevator: result.estimate.has_elevator ?? null,
            }
          : null;
      const unitEconomics = await tryCalculateTenantUnitEconomics(context.tenant.id, {
        catalogItemId: result.estimate.catalog_item_id,
        scopeValue: result.estimate.square_meters ?? latestInspection?.estimated_scope_value ?? null,
        isEmergency: Boolean(latestInspection?.active_emergency_detected),
        propertyAgeYear: result.estimate.property_age_year ?? null,
        buildingType: resolvedBuildingType,
        workScopeType: result.estimate.work_scope_type ?? null,
        finishTier: result.estimate.finish_tier ?? null,
        materialsSuppliedBy: result.estimate.materials_supplied_by ?? null,
        access: chatAccess,
        videoInspection: latestInspection,
        recomputeLaborFromOk25: true,
      }).catch((err) => {
        console.error('[chat] unit economics calculation failed; falling back to catalog:', err);
        return null;
      });

      const estimate = unitEconomics
        ? {
            minimum: unitEconomics.economics.sellPriceIncVatMinDkk,
            maximum: unitEconomics.economics.sellPriceIncVatMaxDkk,
            midpoint: unitEconomics.economics.sellPriceIncVatMidDkk,
            service: unitEconomics.serviceName,
            squareMeters:
              unitEconomics.pricingUnit === 'm2' || unitEconomics.pricingUnit === 'hour'
                ? unitEconomics.scopeValue
                : null,
          }
        : (() => {
            const legacy = calculateEstimate(
              context.tenant.pricing_catalog,
              result.estimate!.catalog_item_id,
              result.estimate!.square_meters,
            );
            return {
              minimum: applyDanishVatOnce(legacy.minimum, legacy.vatIncluded),
              maximum: applyDanishVatOnce(legacy.maximum, legacy.vatIncluded),
              midpoint: applyDanishVatOnce(legacy.midpoint, legacy.vatIncluded),
              service: legacy.service,
              squareMeters: legacy.squareMeters,
            };
          })();

      estimateId = await recordChatEstimate({
        tenantId: context.tenant.id,
        contactId,
        catalogItemId: result.estimate.catalog_item_id,
        projectType: result.estimate.project_type,
        scopeDetails: result.estimate.scope_details,
        squareMeters: estimate.squareMeters,
        minimum: estimate.minimum,
        maximum: estimate.maximum,
        midpoint: estimate.midpoint,
        followupNotes: result.estimate.followup_notes,
        unitEconomics,
      });

      estimateView = sanitizePublicEstimatePayload({
        service: estimate.service,
        squareMeters: estimate.squareMeters,
        minimumIncVatDkk: estimate.minimum,
        maximumIncVatDkk: estimate.maximum,
        midpointIncVatDkk: estimate.midpoint,
        ...(unitEconomics
          ? {
              estimatedHoursMin: unitEconomics.duration.estimatedHoursMin,
              estimatedHoursMax: unitEconomics.duration.estimatedHoursMax,
              calendarDaysMin: unitEconomics.duration.calendarDaysMin,
              calendarDaysMax: unitEconomics.duration.calendarDaysMax,
              contingencyMinIncVatDkk: unitEconomics.riskAndContingency.contingencyMinIncVatDkk,
              contingencyMaxIncVatDkk: unitEconomics.riskAndContingency.contingencyMaxIncVatDkk,
              inclusionsDa: unitEconomics.riskAndContingency.inclusionsDa,
              exclusionsDa: unitEconomics.riskAndContingency.exclusionsDa,
            }
          : {}),
        language: isDanish ? 'da' : 'en',
        basis: result.estimate.scope_details || estimate.service,
      });
    } catch {
      result.reply = isDanish
        ? 'Den opgave kan jeg ikke give en sikker pris på endnu. En kollega skal bekræfte den efter en kort snak om omfanget.'
        : 'I cannot give a reliable price for that yet. A colleague must confirm it after a short conversation about scope.';
    }
  }

  result.reply = ensureChatComplianceReply({
    reply: result.reply,
    isDanish,
    hasPriorAiTurn,
    businessName: context.tenant.name,
    templateA: estimateView?.templateA ?? null,
    customerAcceptanceIntent: acceptanceIntent,
  });

  let inspectionId: string | null = null;
  if (result.inspection_request) {
    inspectionId = await requestChatInspection({
      tenantId: context.tenant.id,
      contactId,
      requestedTimeText: result.inspection_request.requested_time_text,
      address: result.inspection_request.address,
      notes: result.inspection_request.notes,
    });
  }

  await mergeContactMemory(context.tenant.id, contactId, result.memory_update);
  await updateChatContactState(context.tenant.id, contactId, result.stage, result.lead_score);

  if (estimateId && estimateView) {
    void dispatchWebhookEvent(context.tenant.id, 'estimate.recorded', {
      estimateId,
      contactId,
      minimum: estimateView.minimum,
      maximum: estimateView.maximum,
      midpoint: estimateView.midpoint,
      service: estimateView.service,
    });
  }
  if (inspectionId) {
    void dispatchWebhookEvent(context.tenant.id, 'inspection.requested', {
      inspectionId,
      contactId,
      requestedTimeText: result.inspection_request?.requested_time_text ?? '',
    });
  }
  if (result.stage && result.stage !== context.contact.pipeline_stage) {
    void dispatchWebhookEvent(context.tenant.id, 'pipeline.stage_changed', {
      contactId,
      pipelineStage: result.stage,
    });
  }

  const forced = deterministicEscalation(text, context.agent.escalation_policy);
  const escalationWanted = forced ?? (result.escalation?.needed ? result.escalation : null);
  let escalationView: { status: string; delivered: boolean } | null = null;
  if (escalationWanted) {
    const outcome = await recordEscalation({
      tenant: context.tenant,
      contact: context.contact,
      channel: 'web_chat',
      reason: escalationWanted.reason,
      urgency: result.escalation?.urgency ?? (forced ? 4 : 3),
      briefing: escalationWanted.briefing,
    });
    escalationView = { status: outcome.status, delivered: outcome.delivered };
    if (forced?.reason === 'high_value_emergency') {
      await updateChatContactState(context.tenant.id, contactId, 'dire_escalated', 95);
    }
  }

  const assistant = await appendChatMessage({
    tenantId: context.tenant.id,
    contactId,
    channel: 'web_chat',
    direction: 'outbound',
    sender: 'ai',
    content: result.reply,
    metadata: {
      intent: result.intent,
      estimateId,
      inspectionId,
      escalation: escalationView,
      source: 'public_chat',
    },
  });

  return NextResponse.json({
    ok: true,
    handedOver: false,
    reply: result.reply,
    message: assistant,
    estimate: estimateView,
    inspection: inspectionId ? { recorded: true, confirmed: false } : null,
    escalation: escalationView,
    aiDisclosed: true,
    nonBindingOnly: true,
  });
}

