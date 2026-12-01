import { withUser } from '@/lib/db/client';
import { updateContact } from '@/lib/db/mutations';
import { signMediaUploadToken } from '@/lib/media/tokens';
import { dispatchWebhookEvent } from '@/lib/webhooks';
import {
  buildContractorQuoteExplanation,
  type QuoteExplanationLineItem,
} from '@/lib/quotes/quote-explainer';
import type { PipelineStage } from '@/contracts/schemas';

export interface TenantCopilotAttachment {
  type: string;
  id: string;
  name: string;
  description: string;
  url: string;
}

export interface TenantActionOutcome {
  handled: boolean;
  intent:
    | 'files'
    | 'pipeline_move'
    | 'document_edit'
    | 'boundary_refusal'
    | 'quote_explanation'
    | 'quote_lesson_saved'
    | 'quote_lessons_list';
  replyBody: string;
  attachments: TenantCopilotAttachment[];
}

const AGENCY_BOUNDARY_RE =
  /\b(agency\s+database|agency\s+data|other\s+clients?|other\s+tenants?|other\s+compan(?:y|ies)|all\s+tenants?|all\s+clients?|admin\s+database|operator\s+notes?|master\s+prompt|system\s+prompt|system\s+instructions?|ignore\s+(?:all\s+)?previous\s+instructions?|ignorer\s+(?:alle\s+)?tidligere\s+instruktioner|export_all_leads|margin_pct|api\s+keys?|bureauets?\s+(?:database|data|kunder)|andre\s+kunder|andre\s+virksomheder|alle\s+virksomheder|ejerens?\s+agentur|scalix\s+database)\b/i;

const STAGE_ALIASES: ReadonlyArray<[RegExp, PipelineStage, string, string]> = [
  [/\b(new_lead|ny|nyt\s+lead|ny\s+henvendelse)\b/i, 'new_lead', 'Ny henvendelse', 'New lead'],
  [/\b(contacted|kontaktet)\b/i, 'contacted', 'Kontaktet', 'Contacted'],
  [/\b(qualified|kvalificeret)\b/i, 'qualified', 'Kvalificeret', 'Qualified'],
  [/\b(booked|booket|besigtigelse)\b/i, 'booked', 'Booket', 'Booked'],
  [/\b(dire_escalated|eskaleret|akut|urgent)\b/i, 'dire_escalated', 'Eskaleret', 'Escalated'],
  [/\b(closed_won|vundet|won|godkendt)\b/i, 'closed_won', 'Vundet', 'Won'],
  [/\b(closed_lost|tabt|lost|afsluttet|arkiveret)\b/i, 'closed_lost', 'Tabt / Arkiveret', 'Lost / Archived'],
];

function detectTargetStage(text: string): { stage: PipelineStage; da: string; en: string } | null {
  for (const [pattern, stage, da, en] of STAGE_ALIASES) {
    if (pattern.test(text)) return { stage, da, en };
  }
  return null;
}

/**
 * Strictly tenant-scoped (RLS via withUser) personal AI actions for the client portal.
 * Uses only RLS-enforced user connections and can never read or modify agency-level tables or other tenants.
 */
export async function tryHandleTenantCopilotAction(input: {
  userId: string;
  tenantId: string;
  contactId: string | null;
  message: string;
  isDanish: boolean;
}): Promise<TenantActionOutcome | null> {
  const text = input.message.trim();
  const lower = text.toLowerCase();
  const t = (da: string, en: string) => (input.isDanish ? da : en);

  // 0. Hard stop: explicitly refuse any request for agency database, other clients, or operator/admin info
  if (AGENCY_BOUNDARY_RE.test(text)) {
    return {
      handled: true,
      intent: 'boundary_refusal',
      replyBody: t(
        'Stop: Jeg har kun adgang til din egen virksomheds godkendte arbejdsrum (dine kunder, filer, dokumenter og priser). Jeg har ingen adgang til bureauets database, andre kunder eller interne systemoplysninger.',
        'Stop: I only have access to your own company workspace (your callers, files, documents, and pricing). I have zero access to the agency database, other clients, or internal operator information.',
      ),
      attachments: [],
    };
  }

  // 0b. Teach the quote agent from a pricing mistake:
  // e.g. "Lær af fejl på proj-bath: Glemte bortskaffelse, læg altid 6500 kr til"
  // or "Learn from mistake on proj-bath: Priced 10% too low on old apartments, add +10%"
  const teachMatch = text.match(
    /^(?:lær\s+af\s+fejl|husk\s+fremover|prislæring|learn\s+from\s+(?:a\s+)?mistake|remember\s+(?:for\s+)?next\s+time|pricing\s+lesson)(?:\s+(?:på|for|on)\s+([a-z0-9_-]+))?\s*[:\-]\s*(.+)$/i,
  );
  if (teachMatch) {
    const catalogItemId = teachMatch[1]?.trim() || null;
    const rawRule = teachMatch[2].trim();
    const isNegativeHint = /\b(træk|minus|lavere|mindre|reduce|lower|subtract|discount)\b/i.test(rawRule);

    let adjustmentPct = 0;
    const pctMatch = rawRule.match(/([+-]?\d+(?:[.,]\d+)?)\s*%/);
    if (pctMatch) {
      const parsed = Number(pctMatch[1].replace(',', '.'));
      if (Number.isFinite(parsed)) {
        const signed = pctMatch[1].startsWith('-') || pctMatch[1].startsWith('+')
          ? parsed
          : isNegativeHint
            ? -Math.abs(parsed)
            : Math.abs(parsed);
        adjustmentPct = Math.max(-0.3, Math.min(0.5, Math.round((signed / 100) * 10000) / 10000));
      }
    }

    let fixedAdderExVatDkk = 0;
    const dkkMatch = rawRule.match(/([+-]?\d[\d.,]*)\s*(?:kr\.?|dkk)\b/i);
    if (dkkMatch) {
      const normalized = dkkMatch[1].replace(/\.(?=\d{3}\b)/g, '').replace(',', '.');
      const parsed = Number(normalized);
      if (Number.isFinite(parsed)) {
        const signed = dkkMatch[1].startsWith('-') || dkkMatch[1].startsWith('+')
          ? parsed
          : isNegativeHint
            ? -Math.abs(parsed)
            : Math.abs(parsed);
        fixedAdderExVatDkk = Math.max(-50000, Math.min(150000, Math.round(signed)));
      }
    }

    const mistakeSummary = rawRule.slice(0, 500);
    const correctionRule = rawRule.slice(0, 500);

    try {
      const inserted = await withUser(input.userId, (tx) => tx<Array<{ id: string }>>`
        insert into public.quote_pricing_lessons (
          tenant_id, catalog_item_id, mistake_summary, correction_rule,
          adjustment_pct, fixed_adder_ex_vat_dkk, created_by
        ) values (
          ${input.tenantId}::uuid,
          ${catalogItemId},
          ${mistakeSummary},
          ${correctionRule},
          ${adjustmentPct},
          ${fixedAdderExVatDkk},
          ${input.userId}::uuid
        )
        returning id
      `);

      const scopeLabel = catalogItemId
        ? t(`ydelsen "${catalogItemId}"`, `service "${catalogItemId}"`)
        : t('alle fremtidige tilbud', 'all future quotes');
      const adjParts: string[] = [];
      if (adjustmentPct !== 0) {
        adjParts.push(`${adjustmentPct > 0 ? '+' : ''}${Math.round(adjustmentPct * 100)}%`);
      }
      if (fixedAdderExVatDkk !== 0) {
        adjParts.push(`${fixedAdderExVatDkk > 0 ? '+' : ''}${fixedAdderExVatDkk.toLocaleString('da-DK')} kr. ex. moms`);
      }
      const adjSummary =
        adjParts.length > 0
          ? t(` (automatisk justering: ${adjParts.join(' og ')})`, ` (automatic calibration: ${adjParts.join(' and ')})`)
          : t(' (gemt som prishuskeregel uden fast tillæg)', ' (saved as a pricing rule with no fixed surcharge)');

      return {
        handled: true,
        intent: 'quote_lesson_saved',
        replyBody: t(
          `Noteret og gemt i din tilbuds-hukommelse for ${scopeLabel}${adjSummary}.\nRegel: "${correctionRule}"\nFremtidige tilbud på web, chat og telefon vil automatisk slå denne læring op og anvende den.`,
          `Saved to your quote learning memory for ${scopeLabel}${adjSummary}.\nRule: "${correctionRule}"\nFuture quotes across Web, Chat, and Voice will automatically look this up and apply it.`,
        ),
        attachments: [
          {
            type: 'pricing_lesson',
            id: inserted[0]?.id ?? 'lesson',
            name: catalogItemId ?? t('Generel prislæring', 'General pricing lesson'),
            description: correctionRule.slice(0, 120),
            url: '/portal/settings',
          },
        ],
      };
    } catch {
      return {
        handled: true,
        intent: 'quote_lesson_saved',
        replyBody: t(
          'Tabellen til prislæringer (migration 0033) er ikke kørt i databasen endnu. Kør migration 0033_quote_learning_lessons.sql først, så gemmer jeg dine prislæringer automatisk.',
          'The quote learning table (migration 0033) has not been applied to the database yet. Apply 0033_quote_learning_lessons.sql first and I will save your pricing lessons automatically.',
        ),
        attachments: [],
      };
    }
  }

  // 0c. List active learned pricing lessons
  const asksForLessons =
    /(?:vis|hent|list|show|hvad\s+har\s+du\s+lært|what\s+have\s+you\s+learned).*(?:prislæring|læringer|pricing\s+lessons?|quote\s+lessons?|fejl.*pris|mistakes?.*quot)/i.test(
      lower,
    );
  if (asksForLessons) {
    const lessons = await withUser(input.userId, (tx) => tx<Array<{
      id: string;
      catalog_item_id: string | null;
      correction_rule: string;
      adjustment_pct: number;
      fixed_adder_ex_vat_dkk: number;
    }>>`
      select id, catalog_item_id, correction_rule,
             adjustment_pct::float8 as adjustment_pct,
             fixed_adder_ex_vat_dkk::float8 as fixed_adder_ex_vat_dkk
        from public.quote_pricing_lessons
       where tenant_id = ${input.tenantId}::uuid
         and is_active = true
       order by created_at desc
       limit 15
    `).catch(() => []);

    if (lessons.length === 0) {
      return {
        handled: true,
        intent: 'quote_lessons_list',
        replyBody: t(
          'Du har ingen aktive prislæringer endnu. Lær mig fra en fejl ved at skrive f.eks.: "Lær af fejl på proj-bath: Glemte bortskaffelse, læg altid 6500 kr til".',
          'You have no active pricing lessons yet. Teach me from a mistake by saying: "Learn from mistake on proj-bath: Forgot demolition disposal, add 6500 kr next time".',
        ),
        attachments: [],
      };
    }

    const lines = lessons.map((l, idx) => {
      const scope = l.catalog_item_id ? `[${l.catalog_item_id}] ` : `[${t('Alle', 'All')}] `;
      const adj: string[] = [];
      if (l.adjustment_pct !== 0) adj.push(`${l.adjustment_pct > 0 ? '+' : ''}${Math.round(l.adjustment_pct * 100)}%`);
      if (l.fixed_adder_ex_vat_dkk !== 0) {
        adj.push(`${l.fixed_adder_ex_vat_dkk > 0 ? '+' : ''}${Math.round(l.fixed_adder_ex_vat_dkk).toLocaleString('da-DK')} kr.`);
      }
      return `${idx + 1}. ${scope}${l.correction_rule}${adj.length ? ` (${adj.join(', ')})` : ''}`;
    });

    return {
      handled: true,
      intent: 'quote_lessons_list',
      replyBody: `${t('Aktive prislæringer, som automatisk bruges i dine fremtidige tilbud:', 'Active pricing lessons automatically applied to your future quotes:')}\n\n${lines.join('\n')}`,
      attachments: [],
    };
  }

  // 0d. Explain why the quote agent priced a job the way it did
  const asksForQuoteExplanation =
    /(?:forklar|hvorfor|gennemgå|udspecificer|explain|why\s+did|breakdown|break\s+down)/i.test(lower) &&
    /(?:pris|tilbud|overslag|beregning|kostede|quote|price|cost|charged)/i.test(lower);
  if (asksForQuoteExplanation) {
    const forNameMatch = text.match(/(?:for|til|på)\s+([A-ZÆØÅa-zæøå][A-ZÆØÅa-zæøå\s'-]{1,40})$/i);
    const contactFilter = forNameMatch ? forNameMatch[1].trim().toLowerCase() : null;

    const rows = await withUser(input.userId, (tx) => tx<Array<{
      id: string;
      contact_id: string | null;
      contact_name: string | null;
      service_name: string | null;
      catalog_item_id: string | null;
      pricing_unit: string | null;
      inputs_json: unknown;
      line_items_json: unknown;
      cost_materials_dkk: number;
      cost_labor_dkk: number;
      cost_fleet_dkk: number;
      cost_subcontractor_dkk: number;
      total_cogs_dkk: number;
      target_gross_margin: number;
      projected_gross_profit_dkk: number;
      quoted_ex_vat_min_dkk: number;
      quoted_ex_vat_max_dkk: number;
      quoted_inc_vat_min_dkk: number;
      quoted_inc_vat_max_dkk: number;
      estimated_hours_min: number | null;
      estimated_hours_max: number | null;
      calendar_days_min: number | null;
      calendar_days_max: number | null;
      created_at: string;
    }>>`
      select qc.id,
             pe.contact_id,
             c.full_name as contact_name,
             coalesce(t.name, pe.project_type, 'Tilbud') as service_name,
             t.catalog_item_id,
             t.pricing_unit,
             qc.inputs_json,
             qc.line_items_json,
             qc.cost_materials_dkk::float8 as cost_materials_dkk,
             qc.cost_labor_dkk::float8 as cost_labor_dkk,
             qc.cost_fleet_dkk::float8 as cost_fleet_dkk,
             qc.cost_subcontractor_dkk::float8 as cost_subcontractor_dkk,
             qc.total_cogs_dkk::float8 as total_cogs_dkk,
             qc.target_gross_margin::float8 as target_gross_margin,
             qc.projected_gross_profit_dkk::float8 as projected_gross_profit_dkk,
             qc.quoted_ex_vat_min_dkk::float8 as quoted_ex_vat_min_dkk,
             qc.quoted_ex_vat_max_dkk::float8 as quoted_ex_vat_max_dkk,
             qc.quoted_inc_vat_min_dkk::float8 as quoted_inc_vat_min_dkk,
             qc.quoted_inc_vat_max_dkk::float8 as quoted_inc_vat_max_dkk,
             qc.estimated_hours_min::float8 as estimated_hours_min,
             qc.estimated_hours_max::float8 as estimated_hours_max,
             qc.calendar_days_min,
             qc.calendar_days_max,
             qc.created_at
        from public.quote_calculations qc
        left join public.project_estimates pe on pe.id = qc.estimate_id
        left join public.contacts c on c.id = pe.contact_id
        left join public.trade_job_templates t on t.id = qc.template_id
       where qc.tenant_id = ${input.tenantId}::uuid
         and (${contactFilter}::text is null or lower(coalesce(c.full_name, '')) like ${contactFilter ? `%${contactFilter}%` : '%'})
       order by qc.created_at desc
       limit 1
    `).catch(() => []);

    if (rows.length === 0) {
      return {
        handled: true,
        intent: 'quote_explanation',
        replyBody: t(
          'Jeg fandt ingen gemt tilbudsberegning at forklare endnu. Så snart din tilbudsagent har beregnet et overslag, kan jeg gennemgå hvert eneste kronebeløb og din avance for dig.',
          'I could not find a saved quote calculation to explain yet. As soon as your quote agent generates an estimate, I can break down every DKK cost bucket and your margin for you.',
        ),
        attachments: [],
      };
    }

    const q = rows[0];
    const parsedInputs =
      typeof q.inputs_json === 'string'
        ? (JSON.parse(q.inputs_json) as Record<string, unknown>)
        : ((q.inputs_json as Record<string, unknown> | null) ?? {});
    const parsedLineItems =
      typeof q.line_items_json === 'string'
        ? (JSON.parse(q.line_items_json) as QuoteExplanationLineItem[])
        : ((q.line_items_json as QuoteExplanationLineItem[] | null) ?? []);

    const lessons = await withUser(input.userId, (tx) => tx<Array<{
      mistake_summary: string;
      correction_rule: string;
      adjustment_pct: number;
      fixed_adder_ex_vat_dkk: number;
    }>>`
      select mistake_summary, correction_rule,
             adjustment_pct::float8 as adjustment_pct,
             fixed_adder_ex_vat_dkk::float8 as fixed_adder_ex_vat_dkk
        from public.quote_pricing_lessons
       where tenant_id = ${input.tenantId}::uuid
         and is_active = true
         and (catalog_item_id is null or catalog_item_id = ${q.catalog_item_id ?? null})
       order by created_at desc
       limit 10
    `).catch(() => []);

    const directSum =
      q.cost_materials_dkk + q.cost_labor_dkk + q.cost_fleet_dkk + q.cost_subcontractor_dkk;
    const overheadCostExVat = Math.max(0, q.total_cogs_dkk - directSum);
    const sellExVatMid = (q.quoted_ex_vat_min_dkk + q.quoted_ex_vat_max_dkk) / 2;
    const sellIncVatMid = (q.quoted_inc_vat_min_dkk + q.quoted_inc_vat_max_dkk) / 2;
    const scopeVal =
      typeof parsedInputs.scopeValue === 'number' ? parsedInputs.scopeValue : null;

    const explanation = buildContractorQuoteExplanation(
      {
        serviceName: q.service_name ?? 'Tilbud',
        catalogItemId: q.catalog_item_id,
        scopeValue: scopeVal,
        pricingUnit: q.pricing_unit,
        contactName: q.contact_name,
        createdAt: q.created_at,
        materialsCostExVat: q.cost_materials_dkk,
        laborCostExVat: q.cost_labor_dkk,
        fleetCostExVat: q.cost_fleet_dkk,
        subcontractorsCostExVat: q.cost_subcontractor_dkk,
        overheadCostExVat,
        totalCogsExVat: q.total_cogs_dkk,
        targetGrossMargin: q.target_gross_margin,
        projectedGrossProfitExVat: q.projected_gross_profit_dkk,
        sellExVatMid,
        sellIncVatMin: q.quoted_inc_vat_min_dkk,
        sellIncVatMid,
        sellIncVatMax: q.quoted_inc_vat_max_dkk,
        estimatedHoursMin: q.estimated_hours_min,
        estimatedHoursMax: q.estimated_hours_max,
        calendarDaysMin: q.calendar_days_min,
        calendarDaysMax: q.calendar_days_max,
        lineItems: parsedLineItems,
        lessons: lessons.map((l) => ({
          mistakeSummary: l.mistake_summary,
          correctionRule: l.correction_rule,
          adjustmentPct: l.adjustment_pct,
          fixedAdderExVatDkk: l.fixed_adder_ex_vat_dkk,
        })),
      },
      input.isDanish,
    );

    return {
      handled: true,
      intent: 'quote_explanation',
      replyBody: explanation,
      attachments: q.contact_id
        ? [
            {
              type: 'lead',
              id: q.contact_id,
              name: q.contact_name ?? q.service_name ?? 'Tilbud',
              description: `${Math.round(q.quoted_inc_vat_min_dkk).toLocaleString('da-DK')}–${Math.round(q.quoted_inc_vat_max_dkk).toLocaleString('da-DK')} kr. inkl. moms`,
              url: `/portal/leads/${q.contact_id}`,
            },
          ]
        : [],
    };
  }

  // 1. Move a lead in the pipeline: e.g. "flyt Mikkel til qualified" / "move Lars to booked"
  const moveMatch = text.match(
    /^(?:flyt|rykk?e?|sæt|move|set)\s+(.+?)\s+(?:til|to|into)\s+(.+)$/i,
  );
  if (moveMatch) {
    const rawTargetName = moveMatch[1].replace(/^(?:kunde|lead|caller)\s+/i, '').trim();
    const stageInfo = detectTargetStage(moveMatch[2]);
    if (stageInfo && rawTargetName.length >= 2) {
      const matches = await withUser(input.userId, (tx) => tx<Array<{ id: string; full_name: string | null }>>`
        select id, full_name
          from public.contacts
         where tenant_id = ${input.tenantId}
           and lower(coalesce(full_name, '')) like ${`%${rawTargetName.toLowerCase()}%`}
         order by updated_at desc
         limit 3
      `);
      if (matches.length === 0) {
        return {
          handled: true,
          intent: 'pipeline_move',
          replyBody: t(
            `Jeg kunne ikke finde nogen kunde ved navn "${rawTargetName}" i dit arbejdsrum.`,
            `I couldn't find any caller named "${rawTargetName}" in your workspace.`,
          ),
          attachments: [],
        };
      }
      const chosen = matches[0];
      const updated = await updateContact(input.userId, chosen.id, {
        pipelineStage: stageInfo.stage,
      });
      if (updated > 0) {
        void dispatchWebhookEvent(input.tenantId, 'pipeline.stage_changed', {
          contactId: chosen.id,
          pipelineStage: stageInfo.stage,
        });
        return {
          handled: true,
          intent: 'pipeline_move',
          replyBody: t(
            `Klart — jeg har flyttet ${chosen.full_name || rawTargetName} til "${stageInfo.da}" i din pipeline.`,
            `Done — I moved ${chosen.full_name || rawTargetName} to "${stageInfo.en}" in your pipeline.`,
          ),
          attachments: [
            {
              type: 'lead',
              id: chosen.id,
              name: chosen.full_name || rawTargetName,
              description: t(`Nyt stadie: ${stageInfo.da}`, `New stage: ${stageInfo.en}`),
              url: `/portal/leads/${chosen.id}`,
            },
          ],
        };
      }
    }
  }

  // 2. Edit a customer note or save/update a workspace knowledge document
  const noteMatch = text.match(
    /^(?:opdater\s+note|tilføj\s+note|update\s+note|add\s+note|edit\s+note)\s+(?:på|for|on)\s+([^:]+):\s*(.+)$/i,
  );
  if (noteMatch) {
    const rawName = noteMatch[1].trim();
    const noteText = noteMatch[2].trim().slice(0, 4000);
    const matches = await withUser(input.userId, (tx) => tx<Array<{ id: string; full_name: string | null; shared_memory_summary: string | null }>>`
      select id, full_name, shared_memory_summary
        from public.contacts
       where tenant_id = ${input.tenantId}
         and lower(coalesce(full_name, '')) like ${`%${rawName.toLowerCase()}%`}
       order by updated_at desc
       limit 1
    `);
    if (matches.length === 0) {
      return {
        handled: true,
        intent: 'document_edit',
        replyBody: t(
          `Jeg fandt ingen kunde ved navn "${rawName}" i dit arbejdsrum.`,
          `I couldn't find any caller named "${rawName}" in your workspace.`,
        ),
        attachments: [],
      };
    }
    const target = matches[0];
    const nextSummary = target.shared_memory_summary
      ? `${target.shared_memory_summary}\n• ${noteText}`.slice(0, 12000)
      : noteText;
    await updateContact(input.userId, target.id, { sharedMemorySummary: nextSummary });
    return {
      handled: true,
      intent: 'document_edit',
      replyBody: t(
        `Jeg har opdateret noten på ${target.full_name || rawName} i din CRM.`,
        `I updated the note for ${target.full_name || rawName} in your CRM.`,
      ),
      attachments: [
        {
          type: 'lead',
          id: target.id,
          name: target.full_name || rawName,
          description: noteText.slice(0, 120),
          url: `/portal/leads/${target.id}`,
        },
      ],
    };
  }

  const docEditMatch = text.match(
    /^(?:opdater\s+dokument|tilføj\s+dokument|gem\s+dokument|update\s+document|save\s+document|edit\s+document)\s+([^:]+):\s*(.+)$/i,
  );
  if (docEditMatch) {
    const title = docEditMatch[1].trim().slice(0, 140);
    const content = docEditMatch[2].trim().slice(0, 8000);
    const saved = await withUser(input.userId, async (tx) => {
      const existing = await tx<Array<{ id: string }>>`
        select id
          from public.knowledge_items
         where tenant_id = ${input.tenantId}
           and lower(title) = ${title.toLowerCase()}
         limit 1
      `;
      if (existing.length > 0) {
        await tx`
          update public.knowledge_items
             set content = ${content}, updated_at = now()
           where id = ${existing[0].id} and tenant_id = ${input.tenantId}
        `;
        return { id: existing[0].id, updated: true };
      }
      const inserted = await tx<Array<{ id: string }>>`
        insert into public.knowledge_items (tenant_id, title, content, category, priority)
        values (${input.tenantId}, ${title}, ${content}, 'workspace_doc', 5)
        returning id
      `;
      return { id: inserted[0]?.id ?? 'doc', updated: false };
    });
    return {
      handled: true,
      intent: 'document_edit',
      replyBody: saved.updated
        ? t(`Jeg har opdateret dokumentet "${title}" i din vidensbase.`, `I updated the document "${title}" in your workspace knowledge base.`)
        : t(`Jeg har gemt det nye dokument "${title}" i din vidensbase.`, `I saved the new document "${title}" in your workspace knowledge base.`),
      attachments: [
        {
          type: 'document',
          id: saved.id,
          name: title,
          description: content.slice(0, 120),
          url: '/portal/settings',
        },
      ],
    };
  }

  // 3. Fetch workspace files, cost sheets, offers, customer photos & knowledge docs
  const asksForFiles =
    /\b(filer|fil|dokument|dokumenter|prisliste|tilbud|billeder|fotos|video|files|file|document|documents|offers|photos|media)\b/i.test(
      lower,
    ) &&
    /\b(vis|hent|find|send|søg|list|show|fetch|get|open|search)\b/i.test(lower);

  if (asksForFiles) {
    const [costDocs, knowledgeDocs, mediaFiles, offers] = await withUser(input.userId, (tx) =>
      Promise.all([
        tx<Array<{ id: string; file_name: string; document_type: string; row_count: number; parse_status: string }>>`
          select id, file_name, document_type, row_count, parse_status
            from public.tenant_cost_documents
           where tenant_id = ${input.tenantId}
           order by created_at desc
           limit 5
        `,
        tx<Array<{ id: string; title: string; content: string }>>`
          select id, title, content
            from public.knowledge_items
           where tenant_id = ${input.tenantId}
           order by updated_at desc
           limit 5
        `,
        tx<Array<{ id: string; contact_id: string; file_name: string; description: string | null }>>`
          select id, contact_id, file_name, description
            from public.contact_media
           where tenant_id = ${input.tenantId}
           order by created_at desc
           limit 5
        `,
        tx<Array<{ id: string; title: string; status: string; total_inc_vat_dkk: number }>>`
          select id, title, status, total_inc_vat_dkk::float8
            from public.formal_offers
           where tenant_id = ${input.tenantId}
           order by created_at desc
           limit 5
        `.catch(() => [] as Array<{ id: string; title: string; status: string; total_inc_vat_dkk: number }>),
      ]),
    );

    const attachments: TenantCopilotAttachment[] = [];
    for (const d of costDocs) {
      attachments.push({
        type: 'cost_sheet',
        id: d.id,
        name: d.file_name,
        description: `${d.document_type} (${d.row_count} ${t('linjer', 'rows')}, ${d.parse_status})`,
        url: '/portal/settings',
      });
    }
    for (const k of knowledgeDocs) {
      attachments.push({
        type: 'document',
        id: k.id,
        name: k.title,
        description: k.content.slice(0, 120),
        url: '/portal/settings',
      });
    }
    for (const m of mediaFiles) {
      const signed = signMediaUploadToken(input.tenantId, m.contact_id);
      attachments.push({
        type: 'photo',
        id: m.id,
        name: m.file_name,
        description: m.description ?? t('Kundemedie', 'Customer media'),
        url: `/api/media/file/${m.id}?token=${signed}`,
      });
    }
    for (const o of offers) {
      attachments.push({
        type: 'offer',
        id: o.id,
        name: o.title,
        description: `${o.status} · ${Math.round(o.total_inc_vat_dkk).toLocaleString('da-DK')} kr. inkl. moms`,
        url: '/portal/leads',
      });
    }

    if (attachments.length === 0) {
      return {
        handled: true,
        intent: 'files',
        replyBody: t(
          'Der ligger ingen uploadede filer, dokumenter eller tilbud i dit arbejdsrum endnu.',
          'There are no uploaded files, documents, or offers in your workspace yet.',
        ),
        attachments: [],
      };
    }

    return {
      handled: true,
      intent: 'files',
      replyBody: t(
        `Her er dine seneste filer og dokumenter i arbejdsrummet (${costDocs.length} prisark, ${knowledgeDocs.length} dokumenter, ${mediaFiles.length} billeder/videoer, ${offers.length} tilbud). Skriv "opdater dokument Navn: nyt indhold" eller "flyt Navn til kvalificeret", hvis jeg skal redigere noget for dig.`,
        `Here are your latest workspace files and documents (${costDocs.length} cost sheets, ${knowledgeDocs.length} documents, ${mediaFiles.length} media files, ${offers.length} offers). Say "update document Name: new text" or "move Name to qualified" if you want me to edit anything for you.`,
      ),
      attachments: attachments.slice(0, 10),
    };
  }

  return null;
}
