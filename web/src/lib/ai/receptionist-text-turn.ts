import { legacyQuantity, explicitHours } from '../estimation';
import { emergencyFee } from '../showcase/receptionist-guard';
import { receptionistFacts } from '../showcase/receptionist-facts';
import { parseRateCard } from '@/lib/pricing/rate-card';
import {
  appendChatMessage,
  ensureChatEstimateCalculation,
  estimateAskFingerprint,
  findReusableChatEstimate,
  type ChatContactContext,
  loadChatMessages,
  mergeContactMemory,
  tagChatEstimateAsk,
  updateChatContactState,
} from '@/lib/db/chat';
import {
  listRecentContactMediaInspectionsRecord,
  recordChatEstimate,
  requestChatInspection,
  upsertCustomerProjectRecord,
} from '@/lib/db/trusted-records';
import {
  buildAuthoritativeProjectMemoryNote,
  extractScopeAndRefusalsFromMessage,
  resolveEffectiveSquareMeters,
  resolveTrustedVisualScopeValue,
} from '@/lib/identity/customer-linking';
import { dispatchWebhookEvent } from '@/lib/webhooks';
import { cancelPendingFollowupsAdmin } from '@/lib/followup/sequences';
import {
  buildDeterministicEscalationTurn,
  detectActiveChatLanguage,
  detectCustomerAcceptanceIntent,
  detectDeterministicChatEscalation,
  ensureChatComplianceReply,
  generateChatTurnWithMeta,
  isLifeSafetyEmergency,
} from '@/lib/ai/customer-chat';
import { recordEscalation } from '@/lib/ai/escalation';
import { calculateEstimate, type CatalogItem } from '@/lib/estimation';
import {
  applyDanishVatOnce,
  sanitizePublicEstimatePayload,
  type PublicEstimatePayload,
} from '@/lib/quotes/quote-compliance';
import { lookupDanishAddressDawa } from '@/lib/quotes/dawa-address';
import { tryCalculateTenantUnitEconomics } from '@/lib/quotes/unit-economics-engine';

export async function handleReceptionistTextTurn({
  context: loadedContext,
  text,
  projectId = null,
  language,
  metadata,
  clientMessageId = null,
}: {
  context: ChatContactContext;
  text: string;
  projectId?: string | null;
  language?: 'da' | 'en';
  metadata: Record<string, unknown>;
  clientMessageId?: string | null;
}) {
  const activeLanguage = detectActiveChatLanguage(text, language ?? loadedContext.contact.preferred_language);
  const context = {
    ...loadedContext,
    contact: { ...loadedContext.contact, preferred_language: activeLanguage },
  };
  const contactId = context.contact.id;
  const isDanish = activeLanguage === 'da';
  const inbound = await appendChatMessage({
    tenantId: context.tenant.id,
    contactId,
    channel: 'web_chat',
    direction: 'inbound',
    sender: 'customer',
    content: text,
    metadata: clientMessageId ? { ...metadata, clientMessageId } : metadata,
  });
  // A customer reply supersedes any pending automated follow-up.
  await cancelPendingFollowupsAdmin(context.tenant.id, contactId, 'customer_replied').catch((error) => {
    console.error('[chat] failed to cancel pending follow-ups:', error);
  });

  // Resolve the active project BEFORE extracting so the parser can see the
  // existing scope (e.g. an established roof areaSource) and preserve it when
  // the customer gives a general area on a later turn.
  const projectBeforeTurn = await upsertCustomerProjectRecord({
    tenantId: context.tenant.id,
    contactId,
    projectId,
  }).catch(() => null);
  const extracted = extractScopeAndRefusalsFromMessage(
    text,
    projectBeforeTurn?.current_scope_json ?? null,
  );
  const hasScopeUpdate =
    Object.keys(extracted.patch).length > 0 || extracted.refusalsAdded.length > 0;
  const activeProject = hasScopeUpdate
    ? await upsertCustomerProjectRecord({
        tenantId: context.tenant.id,
        contactId,
        projectId: projectBeforeTurn?.id ?? projectId,
        scopePatch: extracted.patch,
        refusalsAdded: extracted.refusalsAdded,
      }).catch(() => projectBeforeTurn)
    : projectBeforeTurn;
  // The upsert is ownership-checked. Never fall back to a raw client-supplied
  // project id: it could point at another tenant's project.
  const activeProjectId = activeProject?.id ?? null;

  // Deterministic classification runs BEFORE the human-takeover returns so a
  // life-safety emergency still gets 112 guidance and an escalation record
  // even when auto-reply is off or the office forwards calls personally.
  const forced = detectDeterministicChatEscalation(text, context.agent.escalation_policy);
  const emergency = forced?.reason === 'high_value_emergency' ? forced : null;

  if (!emergency && context.tenant.reception_mode === 'human_forward') {
    return { ok: true, handedOver: true, reply: null,
      notice: isDanish ? 'Kontoret håndterer opkald personligt. Ring til hovednummeret.' : 'This office handles calls personally. Please call the main number.', message: inbound };
  }
  if (!emergency && !context.contact.ai_auto_reply_enabled) {
    return {
      ok: true,
      handedOver: true,
      reply: null,
      notice:
        isDanish
          ? 'Kontoret har overtaget denne samtale. Din besked er gemt.'
          : 'The office has taken over this conversation. Your message is saved.',
      message: inbound,
    };
  }

  // The inbound message is already written. From here on a later DB error must
  // never bubble up as a 500: a resend would duplicate the message/estimate.
  try {
  const history = await loadChatMessages(context.tenant.id, contactId, 12);
  const hasPriorAiTurn = history.some((message) => message.sender === 'ai');
  const acceptanceIntent = detectCustomerAcceptanceIntent(text);
  const projectMemoryNote = buildAuthoritativeProjectMemoryNote(activeProject);
  const effectiveContext = projectMemoryNote
    ? {
        ...context,
        contact: {
          ...context.contact,
          shared_memory_summary: [context.contact.shared_memory_summary, projectMemoryNote]
            .filter(Boolean)
            .join('\n'),
        },
      }
    : context;
  let fallbackUsed = false;
  const result = forced
    ? buildDeterministicEscalationTurn({
        reason: forced.reason,
        urgency: forced.urgency,
        briefing: forced.briefing,
        text,
        isDanish,
      })
    : await (async () => {
        const outcome = await generateChatTurnWithMeta(effectiveContext, history, activeLanguage);
        fallbackUsed = outcome.fallbackUsed;
        return outcome.result;
      })();
  // Any escalation (deterministic or LLM-detected) must clear pricing and
  // inspection payloads, exactly like the forced path.
  if (forced || result.escalation?.needed) {
    result.estimate = null;
    result.inspection_request = null;
  }

  // An automated AI price indication or chat message can never transition to a closed/won agreement.
  if (result.stage === 'closed_won') {
    result.stage = 'qualified';
  }

  const scopeReviewRequired = Boolean(
    extracted.patch.scopeReviewRequired || activeProject?.current_scope_json?.scopeReviewRequired,
  );
  const materialInspectionRequired = Boolean(
    extracted.patch.materialInspectionRequired || activeProject?.current_scope_json?.materialInspectionRequired,
  );

  if (scopeReviewRequired) {
    // Structural/plumbing layout changes (e.g. moving sink to an island) require a new scope review
    // and must not reuse the original like-for-like estimate or overwrite the saved owner draft.
    // The flag persists on the project, so it is enforced on EVERY later turn, not only the one
    // that first detected the change.
    result.estimate = null;
    if (!/(?:scope review|review|plumbing|omfang|gennemgang|flytning|vvs)/i.test(result.reply)) {
      result.reply = `${result.reply} ${isDanish ? 'Dit projekt kræver en ny gennemgang af omfanget, så vi genbruger ikke det oprindelige overslag og beholder det eksisterende udkast uændret.' : 'This project needs a new scope review, so we will not reuse the original estimate and will keep the existing draft unchanged.'}`.trim();
    }
  }

  if (materialInspectionRequired) {
    if (!/(?:inspection|inspect|sample|asbestos|besigtigelse|prøve|asbest|afklare|clarif)/i.test(result.reply)) {
      result.reply = `${result.reply} ${isDanish ? 'Materialet skal afklares ved en besigtigelse (og evt. materialeprøve), før vi kan lægge endeligt omfang fast.' : 'The material needs an on-site inspection or clarification before we can finalize the scope.'}`.trim();
    }
  }

  let estimateView: PublicEstimatePayload | null = null;
  let estimateId: string | null = null;

  if (result.estimate) {
    try {
      const recentMedia = await listRecentContactMediaInspectionsRecord(context.tenant.id, contactId).catch(() => []);
      const latestInspection = recentMedia[0]?.ai_inspection_json ?? null;
      const trustedVisualScope = resolveTrustedVisualScopeValue(latestInspection);
      const hasConfirmedNonVisualScope =
        extracted.patch.squareMeters != null ||
        activeProject?.current_scope_json?.squareMeters != null ||
        result.estimate.square_meters != null;
      const blockedLowConfidencePhotoOnly =
        !hasConfirmedNonVisualScope &&
        latestInspection?.estimated_scope_value != null &&
        trustedVisualScope == null;

      if (blockedLowConfidencePhotoOnly) {
        result.reply = isDanish
          ? 'Billedet alene er for usikkert til at fastslå arealet. Kan du bekræfte de cirka m², før jeg beregner et vejledende prisoverslag?'
          : 'The photo alone is too uncertain to confirm the area. Could you confirm the approximate square meters before I calculate a ballpark estimate?';
      } else {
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
      const effectiveSquareMeters = resolveEffectiveSquareMeters({
        extractedSquareMeters: extracted.patch.squareMeters,
        activeProjectSquareMeters: activeProject?.current_scope_json?.squareMeters,
        aiSquareMeters: result.estimate.square_meters,
        mediaSquareMeters: trustedVisualScope,
        mediaInspection: latestInspection,
      });
      // One session may ask the same pricing question repeatedly. Reuse the
      // first estimate for an identical normalized ask + scope inside the
      // window instead of inserting another row and inflating pipeline value.
      const askFingerprint = estimateAskFingerprint(text, {
        squareMeters: effectiveSquareMeters,
      });
      const reusableEstimate = await findReusableChatEstimate({
        tenantId: context.tenant.id,
        contactId,
        fingerprint: askFingerprint,
      }).catch(() => null);
      const unitEconomics = await tryCalculateTenantUnitEconomics(context.tenant.id, {
        catalogItemId: result.estimate.catalog_item_id,
        explicitHours: explicitHours(text),
        scopeValue: effectiveSquareMeters,
        isEmergency: Boolean(latestInspection?.active_emergency_detected),
        propertyAgeYear: result.estimate.property_age_year ?? null,
        buildingType: resolvedBuildingType,
        workScopeType: result.estimate.work_scope_type ?? null,
        finishTier: result.estimate.finish_tier ?? activeProject?.current_scope_json?.finishTier ?? null,
        materialsSuppliedBy: result.estimate.materials_supplied_by ?? null,
        access: chatAccess,
        videoInspection: latestInspection,
        recomputeLaborFromOk25: true,
      }).catch((err) => {
        console.error('[chat] unit economics calculation failed; falling back to catalog:', err);
        return null;
      });

      // `scopeValue` is only a m² area when the template is priced per m².
      // Hourly templates return billable hours; storing those in
      // project_estimates.square_meters / current_scope_json.squareMeters
      // poisons every later m² calculation. Hours are shown as hours instead.
      const isHourPriced = unitEconomics?.pricingUnit === 'hour';
      const estimate = unitEconomics
        ? {
            minimum: unitEconomics.economics.sellPriceIncVatMinDkk,
            maximum: unitEconomics.economics.sellPriceIncVatMaxDkk,
            midpoint: unitEconomics.economics.sellPriceIncVatMidDkk,
            service: unitEconomics.serviceName,
            squareMeters: scopeValueForSquareMeters(
              unitEconomics.pricingUnit,
              unitEconomics.scopeValue,
            ),
            estimatedHoursMin: isHourPriced ? unitEconomics.duration.estimatedHoursMin : undefined,
            estimatedHoursMax: isHourPriced ? unitEconomics.duration.estimatedHoursMax : undefined,
          }
        : (() => {
            const legacy = calculateEstimate(
              context.tenant.pricing_catalog,
              result.estimate!.catalog_item_id,
              legacyQuantity(context.tenant.pricing_catalog.find(i => i.id === result.estimate!.catalog_item_id), effectiveSquareMeters, text),
            );
            // Only area-priced items may persist a measurement.
            const legacyAreaPriced = isCatalogItemAreaPriced(
              context.tenant.pricing_catalog.find(
                (entry) => entry.id === result.estimate!.catalog_item_id,
              ),
            );
            return {
              minimum: applyDanishVatOnce(legacy.minimum, legacy.vatIncluded),
              maximum: applyDanishVatOnce(legacy.maximum, legacy.vatIncluded),
              midpoint: applyDanishVatOnce(legacy.midpoint, legacy.vatIncluded),
              service: legacy.service,
              squareMeters: scopeValueForSquareMeters(
                legacyAreaPriced ? 'm2' : null,
                legacy.squareMeters,
              ),
              estimatedHoursMin: undefined,
              estimatedHoursMax: undefined,
            };
          })();

      if (reusableEstimate) {
        // Identical re-ask: same estimate id, no new project_estimates row.
        estimateId = reusableEstimate.id;
        estimateView = sanitizePublicEstimatePayload({
          service: reusableEstimate.projectType || estimate.service,
          squareMeters: reusableEstimate.squareMeters,
          estimatedHoursMin: reusableEstimate.estimatedHoursMin ?? undefined,
          estimatedHoursMax: reusableEstimate.estimatedHoursMax ?? undefined,
          minimumIncVatDkk: reusableEstimate.minimum,
          maximumIncVatDkk: reusableEstimate.maximum,
          midpointIncVatDkk: reusableEstimate.midpoint,
          language: isDanish ? 'da' : 'en',
          basis: reusableEstimate.projectType || estimate.service,
        });
      } else {
        estimateId = await recordChatEstimate({
          tenantId: context.tenant.id,
          contactId,
          projectId: activeProjectId,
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

        await upsertCustomerProjectRecord({
          tenantId: context.tenant.id,
          contactId,
          projectId: activeProjectId,
          projectType: result.estimate.project_type,
          scopePatch: {
            projectType: result.estimate.project_type,
            squareMeters: estimate.squareMeters,
            scopeDetails: result.estimate.scope_details,
          },
        }).catch(() => null);

        if (estimateId) {
          await tagChatEstimateAsk({
            tenantId: context.tenant.id,
            contactId,
            estimateId,
            fingerprint: askFingerprint,
          }).catch(() => undefined);
          // A shown range must always have a calculation snapshot behind it.
          await ensureChatEstimateCalculation({
            tenantId: context.tenant.id,
            contactId,
            estimateId,
            projectType: result.estimate.project_type,
            scopeDetails: result.estimate.scope_details,
            squareMeters: estimate.squareMeters,
            minimumIncVatDkk: estimate.minimum,
            maximumIncVatDkk: estimate.maximum,
            midpointIncVatDkk: estimate.midpoint,
            estimatedHoursMin: estimate.estimatedHoursMin,
            estimatedHoursMax: estimate.estimatedHoursMax,
          }).catch(() => null);
        }

        estimateView = sanitizePublicEstimatePayload({
          service: estimate.service,
          squareMeters: estimate.squareMeters,
          estimatedHoursMin: estimate.estimatedHoursMin,
          estimatedHoursMax: estimate.estimatedHoursMax,
          minimumIncVatDkk: estimate.minimum,
          maximumIncVatDkk: estimate.maximum,
          midpointIncVatDkk: estimate.midpoint,
          language: isDanish ? 'da' : 'en',
          basis: estimate.service,
        });
      }
      }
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
    templateARange: estimateView
      ? { min: estimateView.minimum, max: estimateView.maximum }
      : null,
    customerAcceptanceIntent: acceptanceIntent,
    rateCard: parseRateCard(context.tenant.pricing_catalog),
  });

  // The call-out fee is appended AFTER the compliance guard: the guard treats
  // any DKK figure as unbacked prose and would otherwise replace the whole
  // message - including a 112 instruction - with a generic price refusal.
  // Life-safety emergencies never hear a fee at all.
  if (emergency && !isLifeSafetyEmergency(text)) {
    result.reply += emergencyFee(receptionistFacts({
      pricing_catalog: context.tenant.pricing_catalog,
      emergency_fee_dkk: context.agent.escalation_policy.emergency_fee_dkk,
    }), isDanish);
  }

  let inspectionId: string | null = null;
  if (result.inspection_request) {
    inspectionId = await requestChatInspection({
      tenantId: context.tenant.id,
      contactId,
      projectId: activeProjectId,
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

  const escalationWanted = forced ?? (result.escalation?.needed ? result.escalation : null);
  let escalationView: { status: string; delivered: boolean } | null = null;
  if (escalationWanted) {
    const resolvedUrgency = forced
      ? forced.urgency
      : (result.escalation?.urgency ?? 3);
    const outcome = await recordEscalation({
      tenant: context.tenant,
      contact: context.contact,
      channel: 'web_chat',
      reason: escalationWanted.reason,
      urgency: resolvedUrgency,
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
      language: activeLanguage,
      fallbackUsed,
      scopeReviewRequired,
      materialInspectionRequired,
      estimateId,
      inspectionId,
      escalation: escalationView,
      ...metadata,
    },
  });

  return {
    ok: true,
    handedOver: false,
    reply: result.reply,
    language: activeLanguage,
    fallbackUsed,
    scopeReviewRequired,
    materialInspectionRequired,
    message: assistant,
    projectId: activeProjectId,
    estimate: estimateView ? {
      minimum: estimateView.minimum,
      maximum: estimateView.maximum,
      service: estimateView.service,
      disclaimer: estimateView.disclaimer,
      // Hourly work is reported in hours, never as square meters.
      ...(estimateView.estimatedHoursMin != null
        ? {
            estimatedHoursMin: estimateView.estimatedHoursMin,
            estimatedHoursMax:
              estimateView.estimatedHoursMax ?? estimateView.estimatedHoursMin,
          }
        : {}),
    } : null,
    inspection: inspectionId ? { recorded: true, confirmed: false } : null,
    escalation: escalationView,
    aiDisclosed: true,
    nonBindingOnly: true,
  };
  } catch (error) {
    console.error('[chat] post-message processing failed after a partial write:', error);
    const fallbackReply = isDanish
      ? 'Tak for din besked. Jeg har noteret den til kontoret, som følger op.'
      : 'Thanks for your message. I have recorded it for the office to follow up.';
    const assistant = await appendChatMessage({
      tenantId: context.tenant.id,
      contactId,
      channel: 'web_chat',
      direction: 'outbound',
      sender: 'ai',
      content: fallbackReply,
      metadata: { ...metadata, fallbackUsed: true, partialWrite: true },
    }).catch(() => null);
    return {
      ok: true,
      handedOver: false,
      reply: fallbackReply,
      language: activeLanguage,
      fallbackUsed: true,
      scopeReviewRequired: false,
      materialInspectionRequired: false,
      message: assistant ?? inbound,
      projectId: activeProjectId,
      estimate: null,
      inspection: null,
      escalation: null,
      aiDisclosed: true,
      nonBindingOnly: true,
    };
  }
}

/**
 * True only when a catalog item is priced per square metre. Mirrors the model
 * inference in `calculateEstimate` so hours (per-hour items) are never mistaken
 * for a m² scope value.
 */
function isCatalogItemAreaPriced(item: CatalogItem | undefined): boolean {
  if (!item) return false;
  const unit = item.unit ?? '';
  const model =
    item.estimate_model ??
    (/kvadratmeter|m²/i.test(unit)
      ? 'per_square_meter'
      : /pr\.?\s*time|timetakst|\bhour\b/i.test(unit)
        ? 'per_hour'
        : 'fixed');
  return model === 'per_square_meter';
}

/**
 * Maps a pricing scope to a m² value only for area-priced units. Hourly (and
 * linear-meter/point) scopes must never be persisted as square meters.
 */
export function scopeValueForSquareMeters(
  pricingUnit: string | null | undefined,
  scopeValue: number | null | undefined,
): number | null {
  if (pricingUnit !== 'm2') return null;
  if (typeof scopeValue !== 'number' || !Number.isFinite(scopeValue) || scopeValue <= 0) return null;
  return scopeValue;
}
