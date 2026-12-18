'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAgency } from '@/lib/auth/guard';
import { getTenantFacts } from '@/lib/db/queries';
import { approveBrainDraft, rejectBrainDraft, saveBrainDraft } from '@/lib/db/brain';
import { compileBusinessBrain, type BrainConflictInput, type BrainFactInput, type BrainSourceInput } from '@/lib/ai/brain';
import { crawlSite, createPublicPageFetcher } from '@/lib/ai/site-crawl';
import { normalizeSitePages } from '@/lib/ai/site-normalize';
import { extractKnowledgeFacts } from '@/lib/ai/knowledge-ledger';
import type { ActionState } from '@/lib/actions/types';

const InputSchema = z.object({
  tenantId: z.string().uuid(),
  websiteUrl: z.string().trim().max(600).optional(),
  notes: z.string().trim().max(20_000).optional(),
  gbpText: z.string().trim().max(20_000).optional(),
  documentText: z.string().trim().max(20_000).optional(),
});

export async function compileBrainAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireAgency();
  const parsed = InputSchema.safeParse({
    tenantId: formData.get('tenantId'),
    websiteUrl: String(formData.get('websiteUrl') || '').trim() || undefined,
    notes: String(formData.get('notes') || '').trim() || undefined,
    gbpText: String(formData.get('gbpText') || '').trim() || undefined,
    documentText: String(formData.get('documentText') || '').trim() || undefined,
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message || 'Invalid input.' };
  }
  const { tenantId, websiteUrl, notes, gbpText, documentText } = parsed.data;
  const tenant = await getTenantFacts(session.userId, tenantId);
  if (!tenant) return { ok: false, error: 'Workspace not found.' };

  const sources: BrainSourceInput[] = [];
  const warnings: string[] = [];
  const facts: BrainFactInput[] = [];
  const conflicts: BrainConflictInput[] = [];
  let pagesCrawled = 0;
  let factsExtracted = 0;
  let factsDropped = 0;

  if (websiteUrl) {
    if (!/^https?:\/\//i.test(websiteUrl)) {
      return { ok: false, error: 'Website URL must start with http:// or https://.' };
    }
    try {
      const crawl = await crawlSite({
        startUrl: websiteUrl,
        fetchPage: createPublicPageFetcher(),
      });
      const normalized = normalizeSitePages(crawl.pages);
      pagesCrawled = normalized.pages.length;
      if (crawl.skipped.length > 0) {
        warnings.push(`${crawl.skipped.length} page(s) could not be read (${crawl.skipped.slice(0, 3).map((entry) => entry.reason).join(', ')}).`);
      }
      if (crawl.truncated) warnings.push('The site has more pages than the crawl limit; the most relevant pages were read.');
      if (normalized.boilerplateLines.length > 0) {
        warnings.push(`${normalized.boilerplateLines.length} repeated boilerplate line(s) were removed.`);
      }
      for (const page of normalized.pages) {
        sources.push({
          kind: 'website',
          title: page.title,
          location: page.url,
          rawText: page.text,
        });
      }
      const ledger = extractKnowledgeFacts(normalized.pages);
      factsExtracted = ledger.facts.length;
      factsDropped = ledger.dropped.length + ledger.droppedPages.length;
      if (ledger.droppedPages.length > 0) {
        warnings.push(`${ledger.droppedPages.length} stale page(s) were skipped.`);
      }
      for (const fact of ledger.kept) {
        facts.push({
          category: fact.category,
          text: fact.text,
          quote: fact.quote,
          sourceUrl: fact.sourceUrl,
          confidence: fact.confidence,
        });
      }
      for (const conflict of ledger.conflicts.slice(0, 20)) {
        conflicts.push({
          topic: conflict.topic,
          values: conflict.values.map((value) => ({ text: value.text, sourceUrl: value.sourceUrl, sourceUrls: value.sourceUrls })),
        });
      }
    } catch (error) {
      warnings.push(
        `Website could not be imported: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  if (notes) {
    sources.push({
      kind: 'notes',
      title: 'Ejerens noter',
      location: null,
      rawText: notes,
    });
  }
  if (gbpText) {
    sources.push({
      kind: 'notes',
      title: 'Google Business Profile',
      location: 'https://business.google.com',
      rawText: gbpText,
    });
  }
  if (documentText) {
    sources.push({
      kind: 'file',
      title: 'Indsat dokumenttekst',
      location: null,
      rawText: documentText,
    });
  }

  if (sources.length === 0) {
    return {
      ok: false,
      error: warnings[0] || 'Add a website or paste business information first.',
    };
  }

  const compilation = await compileBusinessBrain({
    tenantName: tenant.name,
    language: tenant.default_language.startsWith('da') ? 'da' : 'en',
    sources,
    facts,
    conflicts,
    ingestion: {
      pages: pagesCrawled,
      facts: factsExtracted,
      kept: facts.length,
      dropped: factsDropped,
      conflicts: conflicts.length,
    },
  });
  if (warnings.length > 0) compilation.warnings.push(...warnings);

  await saveBrainDraft(session.userId, tenantId, sources, compilation);
  revalidatePath(`/agency/clients/${tenantId}`);
  return {
    ok: true,
    message: `Draft created from ${sources.length} source(s)${compilation.coverage ? ` with a coverage score of ${compilation.coverage.score}` : ''}. Review it before approving.`,
  };
}

export async function approveBrainAction(formData: FormData): Promise<void> {
  const session = await requireAgency();
  const tenantId = String(formData.get('tenantId') || '');
  const bundleId = String(formData.get('bundleId') || '');
  if (!tenantId || !bundleId) return;
  await approveBrainDraft(session.userId, tenantId, bundleId);
  revalidatePath(`/agency/clients/${tenantId}`);
}

export async function rejectBrainAction(formData: FormData): Promise<void> {
  const session = await requireAgency();
  const tenantId = String(formData.get('tenantId') || '');
  const bundleId = String(formData.get('bundleId') || '');
  if (!tenantId || !bundleId) return;
  await rejectBrainDraft(session.userId, tenantId, bundleId);
  revalidatePath(`/agency/clients/${tenantId}`);
}
