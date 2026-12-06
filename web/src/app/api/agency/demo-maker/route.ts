import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { apiRequireAgency } from '@/lib/auth/guard';
import { compileBusinessBrain, type BrainSourceInput } from '@/lib/ai/brain';
import { fetchWebsiteSources } from '@/lib/ai/website';
import { approveBrainDraft, saveBrainDraft } from '@/lib/db/brain';
import { createKnowledgeItem, createTenantWithAgent, DuplicateError } from '@/lib/db/mutations';
import { slugify } from '@/lib/slug';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const RequestSchema = z.object({
  urls: z.array(z.string().trim().min(3).max(600)).min(1).max(10),
  language: z.enum(['da-DK', 'en-US']).default('da-DK'),
  notes: z.string().trim().max(4000).optional(),
});

export interface DemoMakerSiteResult {
  url: string;
  ok: boolean;
  tenantId?: string;
  name?: string;
  slug?: string;
  showcaseUrl?: string;
  clientLoginUrl?: string;
  loginEmail?: string;
  loginPassword?: string;
  knowledgeCount?: number;
  warning?: string;
  error?: string;
}

function normalizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function deriveCompanyName(url: string, pageTitle?: string): string {
  if (pageTitle) {
    const cleaned = pageTitle
      .split(/\s*[|–—·]\s*|\s+-\s+/)[0]
      ?.replace(/^(forside|home|velkommen til|welcome to)\s+/i, '')
      .trim();
    if (cleaned && cleaned.length >= 2 && cleaned.length <= 80) {
      return cleaned;
    }
  }
  const host = new URL(url).hostname.replace(/^www\./i, '').split('.')[0] || 'demo-client';
  return host
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function extractContactPhone(text: string): string {
  const plus45 = text.match(/\+45[\s.-]*(?:\d{2}[\s.-]*){4}/);
  if (plus45) {
    const digits = plus45[0].replace(/\D/g, '');
    if (digits.length === 10) return `+${digits}`;
  }
  const dkLocal = text.match(/\b([2-9]\d[\s.-]?\d{2}[\s.-]?\d{2}[\s.-]?\d{2})\b/);
  if (dkLocal) {
    const digits = dkLocal[1].replace(/\D/g, '');
    if (digits.length === 8) return `+45${digits}`;
  }
  return '+4532123456';
}

function generatePassword(): string {
  return `Demo-${randomBytes(6).toString('base64url')}`;
}

async function processSiteDemo(
  userId: string,
  rawUrl: string,
  language: 'da-DK' | 'en-US',
  notes?: string,
): Promise<DemoMakerSiteResult> {
  const normalized = normalizeUrl(rawUrl);
  if (!normalized) {
    return { url: rawUrl, ok: false, error: 'Invalid website URL.' };
  }

  let pages: Awaited<ReturnType<typeof fetchWebsiteSources>> = [];
  let scrapeWarning: string | undefined;
  try {
    pages = await fetchWebsiteSources(normalized);
  } catch (err) {
    scrapeWarning = err instanceof Error ? err.message : 'Website could not be fetched';
  }

  const combinedText = pages.map((p) => p.rawText).join('\n\n');
  const name = deriveCompanyName(normalized, pages[0]?.title);
  const baseSlug = slugify(name).slice(0, 38) || 'demo-client';
  const ownerPhone = extractContactPhone(combinedText);
  const initialPassword = generatePassword();

  let created: { id: string; slug: string } | null = null;
  let loginEmail = '';

  for (let attempt = 0; attempt < 3; attempt++) {
    const suffix = attempt === 0 ? '' : `-${randomBytes(2).toString('hex')}`;
    const slug = `${baseSlug}${suffix}`.slice(0, 48);
    loginEmail = `demo+${slug}@nordic-omni.local`;
    try {
      created = await createTenantWithAgent(userId, {
        name,
        slug,
        ownerName: `${name} Owner`,
        ownerPhone,
        ownerEmail: loginEmail,
        defaultLanguage: language,
        did: null,
        initialPassword,
      });
      break;
    } catch (err) {
      if (err instanceof DuplicateError && attempt < 2) {
        continue;
      }
      return {
        url: normalized,
        ok: false,
        name,
        error: err instanceof Error ? err.message : 'Could not create workspace.',
      };
    }
  }

  if (!created) {
    return { url: normalized, ok: false, name, error: 'Slug already exists.' };
  }

  const sources: BrainSourceInput[] = pages.map((p) => ({
    kind: p.kind,
    title: p.title,
    location: p.location,
    rawText: p.rawText,
  }));
  if (notes) {
    sources.push({ kind: 'notes', title: 'Demo notes', location: null, rawText: notes });
  }

  let knowledgeCount = 0;
  if (sources.length > 0) {
    try {
      const compilation = await compileBusinessBrain({
        tenantName: name,
        language: language.startsWith('da') ? 'da' : 'en',
        sources,
      });
      const draft = await saveBrainDraft(userId, created.id, sources, compilation);
      if (compilation.model !== 'fallback') {
        const approved = await approveBrainDraft(userId, created.id, draft.bundleId);
        knowledgeCount = approved.itemCount;
      }
    } catch {
      // Fallback below seeds raw website content if LLM brain compilation is unavailable.
    }

    if (knowledgeCount === 0) {
      for (const src of sources.slice(0, 4)) {
        const trimmed = src.rawText.trim().slice(0, 1800);
        if (!trimmed) continue;
        await createKnowledgeItem(userId, created.id, {
          title: src.title.slice(0, 120) || `${name} info`,
          content: trimmed,
          category: 'services',
          priority: 80,
        }).catch(() => null);
        knowledgeCount += 1;
      }
    }
  }

  return {
    url: normalized,
    ok: true,
    tenantId: created.id,
    name,
    slug: created.slug,
    showcaseUrl: `/showcase/${created.slug}`,
    clientLoginUrl: `/c/${created.slug}`,
    loginEmail,
    loginPassword: initialPassword,
    knowledgeCount,
    warning: scrapeWarning,
  };
}

export async function POST(request: Request): Promise<Response> {
  const session = await apiRequireAgency();
  if (!session) {
    return NextResponse.json({ error: 'Agency access required.' }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const parsed = RequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Provide at least one website URL.' },
      { status: 400 },
    );
  }

  const uniqueUrls = [...new Set(parsed.data.urls.map((u) => u.trim()).filter(Boolean))].slice(0, 10);
  const results: DemoMakerSiteResult[] = [];
  const CONCURRENCY = 4;

  for (let i = 0; i < uniqueUrls.length; i += CONCURRENCY) {
    const batch = uniqueUrls.slice(i, i + CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map((url) => processSiteDemo(session.userId, url, parsed.data.language, parsed.data.notes)),
    );
    for (let j = 0; j < settled.length; j++) {
      const outcome = settled[j];
      if (outcome.status === 'fulfilled') {
        results.push(outcome.value);
      } else {
        results.push({
          url: batch[j],
          ok: false,
          error: outcome.reason instanceof Error ? outcome.reason.message : 'Swarm task failed.',
        });
      }
    }
  }

  revalidatePath('/agency');
  revalidatePath('/agency/clients');

  return NextResponse.json({ ok: true, results });
}
