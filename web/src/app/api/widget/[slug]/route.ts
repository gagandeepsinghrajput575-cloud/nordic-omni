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
  getTenantBySlugRecord,
  listRecentContactMediaInspectionsRecord,
  recordChatEstimate,
  requestChatInspection,
  resolvePublicVisitorContactRecord,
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

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const limiter = new FixedWindowRateLimiter(30, 5 * 60_000);

const WidgetBodySchema = z.object({
  visitorId: z.string().trim().min(6).max(80),
  message: z.string().trim().min(1).max(700),
  phoneNumber: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().email().max(200).optional().nullable(),
  fullName: z.string().trim().max(120).optional().nullable(),
  preferredChannel: z
    .enum(['web_chat', 'sms', 'messenger', 'whatsapp', 'instagram', 'email'])
    .optional(),
  language: z.enum(['da', 'en']).optional(),
});

function getClientIp(request: NextRequest): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    '127.0.0.1'
  );
}

function extractPhoneFromMessage(text: string): string | null {
  const intl = text.match(/(?:\+|00)\d{1,3}[\s.-]?(?:\d[\s.-]?){7,12}/);
  if (intl) return intl[0];
  const dkLocal = text.match(/\b(?:\d{2}[\s.-]?){4}\b/);
  if (dkLocal) {
    const digits = dkLocal[0].replace(/\D/g, '');
    if (digits.length === 8 && !/^19\d{2}|20\d{2}/.test(digits)) {
      return `+45${digits}`;
    }
  }
  return null;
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
      briefing: `Akut eller sikkerhedskritisk henvendelse fra hjemmeside-chat: ${text.slice(0, 500)}`,
    };
  }
  if (/(menneske|rigtig person|chef|ejer|tale med en person|ikke tale med en ai|human|real person|manager|owner)/i.test(text)) {
    return { reason: 'human_requested', briefing: `Kunden beder om en person i website-chat: ${text.slice(0, 500)}` };
  }
  if (/(elendig|skandal|sur|vred|rasende|advokat|lawyer|sue|klage)/i.test(text)) {
    return { reason: 'angry_customer', briefing: `Kunden er vred eller truer med klage i website-chat: ${text.slice(0, 500)}` };
  }
  return null;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const cleanSlug = slug.trim().toLowerCase();
  if (!/^[a-z0-9-]{2,80}$/.test(cleanSlug)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const clientIp = getClientIp(request);
  if (!limiter.allow(`widget:${cleanSlug}:${clientIp}`)) {
    return NextResponse.json(
      { error: 'Too many messages. Try again shortly.' },
      { status: 429, headers: { 'Retry-After': '300' } },
    );
  }

  const parsed = WidgetBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Write a short message first.' }, { status: 400 });
  }

  const tenant = await getTenantBySlugRecord(cleanSlug);
  if (!tenant || !tenant.id) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const tenantId = String(tenant.id);
  const defaultLang: 'da' | 'en' = String(tenant.default_language ?? 'da')
    .toLowerCase()
    .startsWith('en')
    ? 'en'
    : 'da';
  const detectedPhone = parsed.data.phoneNumber || extractPhoneFromMessage(parsed.data.message);

  const resolved = await resolvePublicVisitorContactRecord({
    tenantId,
    visitorKey: parsed.data.visitorId,
    phoneNumber: detectedPhone,
    email: parsed.data.email ?? null,
    fullName: parsed.data.fullName ?? null,
    preferredChannel: parsed.data.preferredChannel ?? 'web_chat',
    language: parsed.data.language ?? defaultLang,
  });

  const contactId = resolved.contactId;
  const context = await loadChatContext(contactId);
  if (!context || context.tenant.status !== 'active') {
    return NextResponse.json({ error: 'Chat unavailable' }, { status: 404 });
  }

  const text = parsed.data.message;
  const inbound = await appendChatMessage({
    tenantId: context.tenant.id,
    contactId,
    channel: 'web_chat',
    direction: 'inbound',
    sender: 'customer',
    content: text,
    metadata: {
      source: 'website_widget',
      preferredChannel: resolved.preferredChannel,
      linkedExistingPhoneContact: resolved.linkedExistingPhoneContact,
    },
  });

  const isDanish = (parsed.data.language ?? context.contact.preferred_language).startsWith('da');

  if (context.tenant.reception_mode === 'human_forward') {
    return NextResponse.json({
      ok: true,
      handedOver: true,
      reply: null,
      notice: isDanish
        ? 'Kontoret håndterer henvendelser personligt. Ring gerne til hovednummeret.'
        : 'This office handles inquiries personally. Please call the main number.',
      message: inbound,
      linkedToCallMemory: resolved.linkedExistingPhoneContact,
    });
  }

  if (!context.contact.ai_auto_reply_enabled) {
    return NextResponse.json({
      ok: true,
      handedOver: true,
      reply: null,
      notice: isDanish
        ? 'Kontoret har overtaget denne samtale. Din besked er gemt.'
        : 'The office has taken over this conversation. Your message is saved.',
      message: inbound,
      linkedToCallMemory: resolved.linkedExistingPhoneContact,
    });
  }

  // Loads up to 12 recent cross-channel messages (including prior phone calls)
  // strictly server-side into the AI prompt; raw prior transcripts are never
  // dumped onto the public widget screen unverified.
  const history = await loadChatMessages(context.tenant.id, contactId, 12);
  const hasPriorAiTurn = history.some((m) => m.sender === 'ai');
  const acceptanceIntent = detectCustomerAcceptanceIntent(text);
  const result = await generateChatTurn(context, history);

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
      }).catch(() => null);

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
      source: 'website_widget',
      preferredChannel: resolved.preferredChannel,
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
    linkedToCallMemory: resolved.linkedExistingPhoneContact,
    preferredChannel: resolved.preferredChannel,
    hasPhoneOnFile: Boolean(resolved.phoneNumber),
  });
}
