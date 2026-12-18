import { routerEnabled } from './openrouter';
import { inferenceJson, isLiveKitInferenceConfigured, quoteInferenceOptions } from '@/lib/ai/inference';

export interface WebResearchSource {
  title: string;
  url: string;
  snippet: string;
}

export interface WebResearchResult {
  ok: boolean;
  provider: 'tavily' | 'brave' | 'gemini_grounding' | 'direct_url' | 'unconfigured';
  query: string;
  summary: string;
  keyFindings: string[];
  recommendedAction: string;
  sources: WebResearchSource[];
  suggestedKnowledgeTitle: string;
  suggestedKnowledgeContent: string;
  error?: string;
}

export function isLiveWebSearchConfigured(): boolean {
  return Boolean(
    process.env.TAVILY_API_KEY?.trim() ||
      process.env.BRAVE_SEARCH_API_KEY?.trim() ||
      (!routerEnabled() && process.env.GEMINI_API_KEY?.trim()),
  );
}

function isBlockedResearchHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (host.includes(':')) return true;
  const parts = host.split('.');
  if (parts.length === 4 && parts.every((p) => /^\d+$/.test(p))) {
    const a = Number(parts[0]);
    const b = Number(parts[1]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

export function assertSafePublicResearchUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS public URLs are allowed for research.');
  }
  if (isBlockedResearchHost(parsed.hostname)) {
    throw new Error('Private or internal network URLs are blocked.');
  }
  return parsed;
}

function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

async function searchWithTavily(query: string, apiKey: string): Promise<WebResearchSource[]> {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      search_depth: 'basic',
      max_results: 5,
      include_answer: false,
    }),
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Tavily search failed (${res.status})`);
  const data = (await res.json()) as {
    results?: Array<{ title?: string; url?: string; content?: string }>;
  };
  return (data.results ?? [])
    .filter((r) => r.url && r.title)
    .slice(0, 5)
    .map((r) => ({
      title: String(r.title).slice(0, 140),
      url: String(r.url),
      snippet: String(r.content ?? '').slice(0, 600),
    }));
}

async function searchWithBrave(query: string, apiKey: string): Promise<WebResearchSource[]> {
  const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=5`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'X-Subscription-Token': apiKey,
    },
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Brave search failed (${res.status})`);
  const data = (await res.json()) as {
    web?: { results?: Array<{ title?: string; url?: string; description?: string }> };
  };
  return (data.web?.results ?? [])
    .filter((r) => r.url && r.title)
    .slice(0, 5)
    .map((r) => ({
      title: String(r.title).slice(0, 140),
      url: String(r.url),
      snippet: String(r.description ?? '').slice(0, 600),
    }));
}

async function searchWithGeminiGrounding(
  query: string,
  apiKey: string,
  isDanish: boolean,
): Promise<{ answer: string; sources: WebResearchSource[] }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: isDanish
                ? `Undersøg dette grundigt på nettet med fokus på Danmark (priser i DKK, materialer, BR18/regler eller leverandører): ${query}. Giv et kort, konkret og faktabaseret svar.`
                : `Research this thoroughly online with focus on Denmark (DKK prices, trade materials, BR18/regulations, or suppliers): ${query}. Give a concise, factual, actionable summary.`,
            },
          ],
        },
      ],
      tools: [{ google_search: {} }],
    }),
    signal: AbortSignal.timeout(22_000),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Gemini search grounding failed (${res.status})`);
  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      groundingMetadata?: {
        groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
      };
    }>;
  };
  const candidate = data.candidates?.[0];
  const answer = (candidate?.content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join('\n')
    .trim();
  const sources: WebResearchSource[] = (candidate?.groundingMetadata?.groundingChunks ?? [])
    .filter((c) => c.web?.uri)
    .slice(0, 5)
    .map((c) => ({
      title: String(c.web?.title || c.web?.uri || 'Source').slice(0, 140),
      url: String(c.web?.uri),
      snippet: '',
    }));
  return { answer, sources };
}

async function fetchDirectPublicUrl(rawUrl: string): Promise<WebResearchSource> {
  const safeUrl = assertSafePublicResearchUrl(rawUrl);
  const res = await fetch(safeUrl.toString(), {
    headers: {
      Accept: 'text/html,text/plain;q=0.9',
    },
    signal: AbortSignal.timeout(12_000),
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Could not fetch URL (HTTP ${res.status})`);
  }
  const raw = (await res.text()).slice(0, 120_000);
  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripHtmlToPlainText(titleMatch[1]).slice(0, 140) : safeUrl.hostname;
  const text = stripHtmlToPlainText(raw).slice(0, 3500);
  return {
    title,
    url: safeUrl.toString(),
    snippet: text,
  };
}

export async function runLiveWebResearch(input: {
  query: string;
  directUrl?: string | null;
  isDanish: boolean;
  tenantName?: string;
  quoteTask?: boolean;
}): Promise<WebResearchResult> {
  const cleanQuery = input.query.trim().slice(0, 400);
  const tavilyKey = process.env.TAVILY_API_KEY?.trim();
  const braveKey = process.env.BRAVE_SEARCH_API_KEY?.trim();
  const geminiKey = routerEnabled() ? undefined : process.env.GEMINI_API_KEY?.trim();

  let provider: WebResearchResult['provider'] = 'unconfigured';
  let sources: WebResearchSource[] = [];
  let rawGroundedAnswer = '';

  try {
    if (input.directUrl) {
      provider = 'direct_url';
      const page = await fetchDirectPublicUrl(input.directUrl);
      sources = [page];
    } else if (tavilyKey) {
      provider = 'tavily';
      sources = await searchWithTavily(cleanQuery, tavilyKey);
    } else if (braveKey) {
      provider = 'brave';
      sources = await searchWithBrave(cleanQuery, braveKey);
    } else if (geminiKey) {
      provider = 'gemini_grounding';
      const grounded = await searchWithGeminiGrounding(cleanQuery, geminiKey, input.isDanish);
      rawGroundedAnswer = grounded.answer;
      sources = grounded.sources;
    } else {
      return {
        ok: false,
        provider: 'unconfigured',
        query: cleanQuery,
        summary: input.isDanish
          ? 'Live internetsøgning er ikke forbundet endnu. Tilføj TAVILY_API_KEY eller BRAVE_SEARCH_API_KEY i miljøvariablerne — eller indsæt et direkte https://-link fra f.eks. Stark, AO eller BR18, så læser og gemmer jeg det for dig.'
          : 'Live web search is not connected yet. Add TAVILY_API_KEY or BRAVE_SEARCH_API_KEY in your environment variables — or paste a direct https:// supplier/regulation link and I will read, reason over, and save it for you.',
        keyFindings: [],
        recommendedAction: '',
        sources: [],
        suggestedKnowledgeTitle: '',
        suggestedKnowledgeContent: '',
        error: 'WEB_SEARCH_PROVIDER_UNCONFIGURED',
      };
    }
  } catch (err) {
    return {
      ok: false,
      provider,
      query: cleanQuery,
      summary: input.isDanish
        ? `Internetsøgningen fejlede: ${err instanceof Error ? err.message : 'ukendt fejl'}.`
        : `Live web research failed: ${err instanceof Error ? err.message : 'unknown error'}.`,
      keyFindings: [],
      recommendedAction: '',
      sources: [],
      suggestedKnowledgeTitle: '',
      suggestedKnowledgeContent: '',
      error: err instanceof Error ? err.message : 'RESEARCH_FAILED',
    };
  }

  const sourcesText = sources
    .map((s, idx) => `[${idx + 1}] ${s.title} (${s.url})\n${s.snippet}`)
    .join('\n\n')
    .slice(0, 6000);

  if (isLiveKitInferenceConfigured() && (sourcesText || rawGroundedAnswer)) {
    try {
      const reasoned = (await inferenceJson({
        system:
          `You are a sharp Danish construction & trades research analyst for ${input.tenantName || 'a Danish contractor'}.\n` +
          `Reason strictly from the retrieved live web sources below. Never invent prices, URLs, or regulations not present in the sources.\n` +
          `Return ONLY JSON: { "summary": string, "keyFindings": string[], "recommendedAction": string, "suggestedKnowledgeTitle": string, "suggestedKnowledgeContent": string }.\n` +
          `Write in ${input.isDanish ? 'Danish' : 'English'}. Keep summary under 120 words and keyFindings to 3-5 crisp bullets.`,
        user: `Question: ${cleanQuery}\n\nGrounded Answer:\n${rawGroundedAnswer || 'None'}\n\nLive Sources:\n${sourcesText}`,
        maxTokens: 900,
        temperature: 0.2,
        timeoutMs: 20_000,
        ...quoteInferenceOptions(cleanQuery, input.quoteTask),
      })) as Record<string, unknown>;

      const summary = String(reasoned.summary ?? rawGroundedAnswer ?? '').trim();
      const keyFindings = Array.isArray(reasoned.keyFindings)
        ? reasoned.keyFindings.map((x) => String(x).trim()).filter(Boolean).slice(0, 5)
        : [];
      const recommendedAction = String(reasoned.recommendedAction ?? '').trim();
      const suggestedKnowledgeTitle = String(
        reasoned.suggestedKnowledgeTitle ?? `Research: ${cleanQuery.slice(0, 70)}`,
      ).slice(0, 120);
      const sourceFooter = sources.map((s) => `- ${s.title}: ${s.url}`).join('\n');
      const suggestedKnowledgeContent = [
        String(reasoned.suggestedKnowledgeContent ?? summary).trim(),
        keyFindings.length ? `\nKey points:\n${keyFindings.map((k) => `• ${k}`).join('\n')}` : '',
        sourceFooter ? `\nVerified sources (${new Date().toISOString().slice(0, 10)}):\n${sourceFooter}` : '',
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 4000);

      if (summary) {
        return {
          ok: true,
          provider,
          query: cleanQuery,
          summary,
          keyFindings,
          recommendedAction,
          sources,
          suggestedKnowledgeTitle,
          suggestedKnowledgeContent,
        };
      }
    } catch {
      // Fall through to deterministic source summary below
    }
  }

  const fallbackSummary =
    rawGroundedAnswer ||
    (sources.length > 0
      ? sources.map((s) => `${s.title}: ${s.snippet.slice(0, 220)}`).join('\n')
      : input.isDanish
        ? 'Ingen relevante kilder fundet.'
        : 'No relevant sources found.');

  const sourceFooter = sources.map((s) => `- ${s.title}: ${s.url}`).join('\n');
  return {
    ok: true,
    provider,
    query: cleanQuery,
    summary: fallbackSummary.slice(0, 900),
    keyFindings: sources.slice(0, 3).map((s) => `${s.title} (${s.url})`),
    recommendedAction: input.isDanish
      ? 'Svar "Bekræft", hvis jeg skal gemme dette som en fast ressource i din vidensbase.'
      : 'Reply "Confirm" if you want me to save this as a permanent resource in your workspace knowledge base.',
    sources,
    suggestedKnowledgeTitle: `Research: ${cleanQuery.slice(0, 70)}`,
    suggestedKnowledgeContent: `${fallbackSummary.slice(0, 2500)}\n\nSources (${new Date().toISOString().slice(0, 10)}):\n${sourceFooter}`.slice(
      0,
      4000,
    ),
  };
}
