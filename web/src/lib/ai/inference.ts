import { routerEnabled, routerUrl, routerModel, routerOptions, routerSystemPrefix, reportCache } from './openrouter';
import { AccessToken } from 'livekit-server-sdk';
import { env } from '@/lib/env';
import type { PreprocessedEuMediaResult } from '@/lib/media/privacy-scrub';

export const DEFAULT_INFERENCE_URL =
  process.env.LIVEKIT_INFERENCE_URL?.replace(/\/$/, '') ||
  'https://agent-gateway.livekit.cloud/v1';

export const DEFAULT_INFERENCE_MODEL = routerEnabled() ? routerModel :
  process.env.INFERENCE_LLM_MODEL || 'google/gemini-2.5-flash';

export const DEFAULT_KIMI_VIDEO_MODEL =
  process.env.KIMI_VIDEO_MODEL || 'moonshotai/kimi-k3.1-pro';

export const SUBQ_BASE_URL =
  process.env.SUBQ_BASE_URL?.replace(/\/$/, '') || 'https://api.subq.ai/v1';

export const SUBQ_MODEL = process.env.SUBQ_MODEL || 'subq-savant-latest';

export type MultimodalContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
  | { type: 'video_url'; video_url: { url: string } };

let tokenCache: { token: string; expiresAt: number } | null = null;

export function isLiveKitInferenceConfigured(): boolean {
  if (routerEnabled()) return Boolean(process.env.OPENROUTER_API_KEY?.trim());
  if (process.env.SUBQ_API_KEY?.trim() || process.env.INFERENCE_API_KEY?.trim()) return true;
  const url = env.NEXT_PUBLIC_LIVEKIT_URL.trim();
  const key = env.LIVEKIT_API_KEY.trim();
  const secret = env.LIVEKIT_API_SECRET.trim();
  if (!url || !key || !secret) return false;
  if (url.includes('your-project.livekit.cloud')) return false;
  if (key === 'devkey' && secret === 'secret' && url.includes('localhost')) return false;
  return true;
}

export async function inferenceToken(): Promise<string> {
  const customKey = process.env.INFERENCE_API_KEY?.trim();
  if (customKey) return customKey;
  const now = Date.now();
  if (tokenCache && tokenCache.expiresAt - 60_000 > now) return tokenCache.token;

  const accessToken = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    identity: 'omni-web-ai',
    ttl: 600,
  });
  accessToken.addInferenceGrant({ perform: true });
  const token = await accessToken.toJwt();
  tokenCache = { token, expiresAt: now + 600_000 };
  return token;
}

export class InferenceError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'InferenceError';
  }
}

export type EuZdrRoutingErrorCode =
  | 'MISSING_EU_ZDR_CONFIG'
  | 'UNAPPROVED_PROVIDER'
  | 'NON_EU_REGION'
  | 'REGION_ENDPOINT_MISMATCH'
  | 'MISSING_ZDR_ATTESTATION'
  | 'STATEFUL_ROUTE_FORBIDDEN'
  | 'UNSAFE_OUTBOUND_MEDIA'
  | 'UPSTREAM_EU_PROVIDER_ERROR';

export class EuZdrRoutingError extends InferenceError {
  constructor(
    readonly code: EuZdrRoutingErrorCode,
    message: string,
    status?: number,
  ) {
    super(message, status);
    this.name = 'EuZdrRoutingError';
  }
}

export type ApprovedEuProviderId =
  | 'aws_bedrock_eu'
  | 'google_vertex_eu'
  | 'openai_eu_residency'
  | 'mistral_eu'
  | 'scaleway_eu'
  | 'self_hosted_eu';

export interface EuZdrAttestation {
  zdrContractRef: string;
  trainingOptOutVerified: boolean;
  abuseLogRetentionDays: number;
  statefulStorageDisabled: boolean;
  dpaLocationVerified: boolean;
  verifiedAt?: string;
}

export interface EuZdrInferencePolicyConfig {
  provider: ApprovedEuProviderId | string;
  region: string;
  deploymentId: string;
  model: string;
  baseUrl: string;
  apiKey?: string;
  zdrAttestation: EuZdrAttestation;
}

export interface EuZdrRouteProof {
  provider: ApprovedEuProviderId;
  region: string;
  deploymentId: string;
  model: string;
  routeUrl: string;
  zdrContractRef: string;
  abuseLogRetentionDays: 0;
  store: false;
  fallbackAttempted: false;
}

export interface EuZdrResolvedRoute {
  provider: ApprovedEuProviderId;
  region: string;
  deploymentId: string;
  model: string;
  baseUrl: string;
  routeUrl: string;
  zdrContractRef: string;
  abuseLogRetentionDays: 0;
  fallbackAllowed: false;
  getToken: () => Promise<string>;
}

const APPROVED_EU_PROVIDERS = new Set<ApprovedEuProviderId>([
  'aws_bedrock_eu',
  'google_vertex_eu',
  'openai_eu_residency',
  'mistral_eu',
  'scaleway_eu',
  'self_hosted_eu',
]);

const BEDROCK_EU_REGIONS = new Set([
  'eu-central-1',
  'eu-central-2',
  'eu-west-1',
  'eu-west-2',
  'eu-west-3',
  'eu-north-1',
  'eu-south-1',
  'eu-south-2',
]);

const VERTEX_EU_REGIONS = new Set([
  'europe-west1',
  'europe-west2',
  'europe-west3',
  'europe-west4',
  'europe-west6',
  'europe-west8',
  'europe-west9',
  'europe-north1',
  'europe-central2',
  'europe-southwest1',
]);

const SCALEWAY_EU_REGIONS = new Set(['fr-par', 'nl-ams', 'pl-waw', 'paris-eu']);

const GENERIC_NON_EU_HOSTS = new Set([
  'openrouter.ai',
  'api.moonshot.ai',
  'api.openai.com',
  'api.anthropic.com',
  'api.deepseek.com',
  'api.groq.com',
  'generativelanguage.googleapis.com',
  'agent-gateway.livekit.cloud',
  'global-aiplatform.googleapis.com',
]);

const BARE_FLAG_VALUES = new Set(['true', 'false', '1', '0', 'yes', 'no', 'eu', 'zdr', 'enabled']);

export function loadEuZdrConfigFromEnv(): EuZdrInferencePolicyConfig | null {
  const provider = process.env.AI_INSPECTION_EU_PROVIDER?.trim();
  const region = process.env.AI_INSPECTION_EU_REGION?.trim();
  const deploymentId = process.env.AI_INSPECTION_EU_DEPLOYMENT?.trim();
  const model = process.env.AI_INSPECTION_EU_MODEL?.trim();
  const baseUrl = process.env.AI_INSPECTION_EU_BASE_URL?.trim();
  const apiKey = process.env.AI_INSPECTION_EU_API_KEY?.trim();
  const zdrContractRef = process.env.AI_INSPECTION_ZDR_CONTRACT_REF?.trim();
  const retentionRaw = process.env.AI_INSPECTION_ZDR_ABUSE_RETENTION_DAYS?.trim();
  const trainingDisabled = process.env.AI_INSPECTION_ZDR_TRAINING_DISABLED?.trim() === 'true';
  const statefulDisabled = process.env.AI_INSPECTION_ZDR_STATEFUL_DISABLED?.trim() === 'true';
  const dpaVerified = process.env.AI_INSPECTION_ZDR_DPA_VERIFIED?.trim() === 'true';

  if (!provider || !region || !deploymentId || !model || !baseUrl || !zdrContractRef) {
    return null;
  }

  const parsedRetention = retentionRaw === undefined ? Number.NaN : Number(retentionRaw);

  return {
    provider,
    region,
    deploymentId,
    model,
    baseUrl,
    apiKey,
    zdrAttestation: {
      zdrContractRef,
      trainingOptOutVerified: trainingDisabled,
      abuseLogRetentionDays: parsedRetention,
      statefulStorageDisabled: statefulDisabled,
      dpaLocationVerified: dpaVerified,
    },
  };
}

export function assertEuZdrInferencePolicy(
  config?: EuZdrInferencePolicyConfig | null,
): EuZdrResolvedRoute {
  if (!config) {
    throw new EuZdrRoutingError(
      'MISSING_EU_ZDR_CONFIG',
      'Fail-closed: EU+ZDR multimodal inspection policy is not configured (refusing generic endpoint fallback).',
    );
  }

  if (!APPROVED_EU_PROVIDERS.has(config.provider as ApprovedEuProviderId)) {
    throw new EuZdrRoutingError(
      'UNAPPROVED_PROVIDER',
      `Fail-closed: provider "${config.provider}" is not an approved EU+ZDR inspection provider.`,
    );
  }
  const provider = config.provider as ApprovedEuProviderId;

  const region = config.region.trim().toLowerCase();
  const deploymentId = config.deploymentId.trim();
  const model = config.model.trim();
  const rawBaseUrl = config.baseUrl.trim().replace(/\/$/, '');

  if (!region || !deploymentId || !model || !rawBaseUrl) {
    throw new EuZdrRoutingError(
      'MISSING_EU_ZDR_CONFIG',
      'Fail-closed: provider, region, deploymentId, model, and baseUrl must all be pinned.',
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawBaseUrl);
  } catch {
    throw new EuZdrRoutingError(
      'REGION_ENDPOINT_MISMATCH',
      `Fail-closed: baseUrl "${rawBaseUrl}" is not a valid URL.`,
    );
  }

  const hostname = parsedUrl.hostname.toLowerCase();
  const isLoopback = hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1';

  if (parsedUrl.protocol !== 'https:' && !(provider === 'self_hosted_eu' && isLoopback && parsedUrl.protocol === 'http:')) {
    throw new EuZdrRoutingError(
      'REGION_ENDPOINT_MISMATCH',
      'Fail-closed: EU+ZDR inference endpoint must use HTTPS.',
    );
  }

  if (GENERIC_NON_EU_HOSTS.has(hostname)) {
    throw new EuZdrRoutingError(
      'UNAPPROVED_PROVIDER',
      `Fail-closed: endpoint host "${hostname}" is a generic or non-EU host and is strictly forbidden for inspection.`,
    );
  }

  if (/\/(?:files|assistants|threads|batches)(?:\/|$)/i.test(parsedUrl.pathname)) {
    throw new EuZdrRoutingError(
      'STATEFUL_ROUTE_FORBIDDEN',
      `Fail-closed: stateful path "${parsedUrl.pathname}" violates Zero Data Retention.`,
    );
  }

  // Reject US / global cross-region inference prefixes
  if (/^(?:us|ap|global)[./-]/i.test(deploymentId) || /^(?:us|ap|global)\./i.test(model)) {
    throw new EuZdrRoutingError(
      'NON_EU_REGION',
      `Fail-closed: cross-region non-EU/global profile "${deploymentId}" / "${model}" is forbidden.`,
    );
  }

  // Provider-specific pinning & region consistency verification
  if (provider === 'aws_bedrock_eu') {
    if (!BEDROCK_EU_REGIONS.has(region)) {
      throw new EuZdrRoutingError(
        'NON_EU_REGION',
        `Fail-closed: Bedrock region "${region}" is not an EU region.`,
      );
    }
    const bedrockMatch = hostname.match(/^bedrock-runtime\.([a-z0-9-]+)\.amazonaws\.com$/);
    if (!bedrockMatch && !hostname.includes(region)) {
      throw new EuZdrRoutingError(
        'REGION_ENDPOINT_MISMATCH',
        `Fail-closed: Bedrock host "${hostname}" must match pinned EU region "${region}".`,
      );
    }
    if (bedrockMatch && bedrockMatch[1] !== region) {
      throw new EuZdrRoutingError(
        'REGION_ENDPOINT_MISMATCH',
        `Fail-closed: Bedrock endpoint region "${bedrockMatch[1]}" mismatches declared region "${region}".`,
      );
    }
  } else if (provider === 'google_vertex_eu') {
    if (!VERTEX_EU_REGIONS.has(region)) {
      throw new EuZdrRoutingError(
        'NON_EU_REGION',
        `Fail-closed: Vertex AI region "${region}" is not an EU region.`,
      );
    }
    const vertexMatch = hostname.match(/^([a-z0-9-]+)-aiplatform\.googleapis\.com$/);
    if (!vertexMatch || vertexMatch[1] !== region) {
      throw new EuZdrRoutingError(
        'REGION_ENDPOINT_MISMATCH',
        `Fail-closed: Vertex AI host "${hostname}" must match pinned EU region "${region}".`,
      );
    }
    if (/\/locations\/(?!europe-)[a-z0-9-]+/i.test(deploymentId) || /\/locations\/(?!europe-)[a-z0-9-]+/i.test(parsedUrl.pathname)) {
      throw new EuZdrRoutingError(
        'NON_EU_REGION',
        'Fail-closed: Vertex AI deployment/path references a non-EU location.',
      );
    }
  } else if (provider === 'openai_eu_residency') {
    if (!/^eu(?:rope)?(?:[-_].+)?$/i.test(region)) {
      throw new EuZdrRoutingError(
        'NON_EU_REGION',
        `Fail-closed: OpenAI EU Residency requires EU region, got "${region}".`,
      );
    }
    if (hostname !== 'eu.api.openai.com') {
      throw new EuZdrRoutingError(
        'REGION_ENDPOINT_MISMATCH',
        `Fail-closed: OpenAI EU Residency must pin host "eu.api.openai.com", got "${hostname}".`,
      );
    }
  } else if (provider === 'mistral_eu') {
    if (!/^(?:eu|eu-west-fr|paris-eu|europe-[a-z0-9-]+)$/i.test(region)) {
      throw new EuZdrRoutingError(
        'NON_EU_REGION',
        `Fail-closed: Mistral EU requires an EU region, got "${region}".`,
      );
    }
    if (hostname !== 'api.mistral.ai') {
      throw new EuZdrRoutingError(
        'REGION_ENDPOINT_MISMATCH',
        `Fail-closed: Mistral EU must pin host "api.mistral.ai", got "${hostname}".`,
      );
    }
  } else if (provider === 'scaleway_eu') {
    if (!SCALEWAY_EU_REGIONS.has(region)) {
      throw new EuZdrRoutingError(
        'NON_EU_REGION',
        `Fail-closed: Scaleway EU region "${region}" is not an approved EU datacenter.`,
      );
    }
    if (!/(?:\.scw\.cloud|\.scaleway\.ai)$/i.test(hostname)) {
      throw new EuZdrRoutingError(
        'REGION_ENDPOINT_MISMATCH',
        `Fail-closed: Scaleway EU must pin a *.scw.cloud or *.scaleway.ai host, got "${hostname}".`,
      );
    }
  } else if (provider === 'self_hosted_eu') {
    if (!/^(?:eu|europe|eea|dk|se|no|fi|de|nl|fr|ie)(?:[-_][a-z0-9-]+)?$/i.test(region)) {
      throw new EuZdrRoutingError(
        'NON_EU_REGION',
        `Fail-closed: self-hosted EU endpoint must declare an EU/EEA region, got "${region}".`,
      );
    }
    if (/(?:^|\.)(?:us|ap|sa|ca)-(?:east|west|south|north|central)/i.test(hostname)) {
      throw new EuZdrRoutingError(
        'REGION_ENDPOINT_MISMATCH',
        `Fail-closed: self-hosted hostname "${hostname}" indicates a non-EU cloud region.`,
      );
    }
  }

  // ZDR Attestation verification (bare boolean env flags are NEVER sufficient)
  const att = config.zdrAttestation;
  const contractRef = att?.zdrContractRef?.trim() ?? '';
  if (
    !att ||
    contractRef.length < 6 ||
    BARE_FLAG_VALUES.has(contractRef.toLowerCase()) ||
    att.trainingOptOutVerified !== true ||
    att.abuseLogRetentionDays !== 0 ||
    att.statefulStorageDisabled !== true ||
    att.dpaLocationVerified !== true
  ) {
    throw new EuZdrRoutingError(
      'MISSING_ZDR_ATTESTATION',
      'Fail-closed: contractual Zero Data Retention attestation (contract ref, 0-day retention, no training, stateless storage, DPA location) is incomplete or invalid.',
    );
  }

  const apiKey = config.apiKey?.trim() ?? '';
  if (!apiKey && !(provider === 'self_hosted_eu' && isLoopback)) {
    throw new EuZdrRoutingError(
      'MISSING_EU_ZDR_CONFIG',
      `Fail-closed: API credential missing for pinned EU+ZDR provider "${provider}".`,
    );
  }

  const routeUrl = `${rawBaseUrl}/chat/completions`;

  return {
    provider,
    region,
    deploymentId,
    model,
    baseUrl: rawBaseUrl,
    routeUrl,
    zdrContractRef: contractRef,
    abuseLogRetentionDays: 0,
    fallbackAllowed: false,
    getToken: async () => apiKey,
  };
}

export function hasEuZdrMultimodalProviderConfigured(
  config?: EuZdrInferencePolicyConfig | null,
): boolean {
  try {
    assertEuZdrInferencePolicy(config ?? loadEuZdrConfigFromEnv());
    return true;
  } catch {
    return false;
  }
}

/** Accepts strict JSON, or JSON wrapped in a markdown fence by a chat model. */
export function parseJsonObject(text: string): unknown {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        throw new InferenceError('The model returned malformed JSON.');
      }
    }
    throw new InferenceError('The model did not return valid JSON.');
  }
}


function assertOutboundContentPartsAreScrubbed(
  contentParts: MultimodalContentPart[],
  preprocessedMedia?: PreprocessedEuMediaResult,
): void {
  for (const part of contentParts) {
    if (part.type === 'video_url') {
      throw new EuZdrRoutingError(
        'UNSAFE_OUTBOUND_MEDIA',
        'Fail-closed: raw video_url dispatch is forbidden; only EU-scrubbed audio-free image keyframes may be transmitted.',
      );
    }
    if (part.type === 'image_url') {
      const url = part.image_url?.url ?? '';
      if (!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(url)) {
        throw new EuZdrRoutingError(
          'UNSAFE_OUTBOUND_MEDIA',
          'Fail-closed: outbound image_url must be a scrubbed JPEG/PNG/WebP data URI produced by EU preprocessing.',
        );
      }
    }
  }

  if (preprocessedMedia) {
    if (
      preprocessedMedia.euPrivacyVerified !== true ||
      preprocessedMedia.audit.verifiedMetadataRemoved !== true ||
      preprocessedMedia.audit.audioStreamCount !== 0 ||
      preprocessedMedia.sanitizedOcr.rawTextRetained !== false
    ) {
      throw new EuZdrRoutingError(
        'UNSAFE_OUTBOUND_MEDIA',
        'Fail-closed: preprocessed media failed EU privacy verification invariants.',
      );
    }
  }
}

export async function inferenceEuZdrMultimodalJson({
  system,
  contentParts,
  preprocessedMedia,
  model,
  maxTokens = 1400,
  temperature = 0.2,
  timeoutMs = 55_000,
  euZdrPolicy,
  fetchFn = fetch,
}: {
  system: string;
  contentParts: MultimodalContentPart[];
  preprocessedMedia?: PreprocessedEuMediaResult;
  model?: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  euZdrPolicy?: EuZdrInferencePolicyConfig | null;
  fetchFn?: typeof fetch;
}): Promise<{ payload: unknown; model: string; routeProof: EuZdrRouteProof }> {
  // Strictly enforce EU+ZDR pinning before touching any network transport.
  const route = assertEuZdrInferencePolicy(euZdrPolicy ?? loadEuZdrConfigFromEnv());
  assertOutboundContentPartsAreScrubbed(contentParts, preprocessedMedia);

  const targetModel = model || route.model;
  if (model && model !== route.model && /^(?:us|ap|global)\./i.test(model)) {
    throw new EuZdrRoutingError(
      'NON_EU_REGION',
      `Fail-closed: requested model "${model}" violates EU pinning.`,
    );
  }

  const token = await route.getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'NORDIC-OMNI-EU-ZDR/1.0',
    'X-NordicOmni-Data-Residency': 'eu-strict',
    'X-NordicOmni-EU-Region': route.region,
    'X-NordicOmni-Zero-Data-Retention': 'true',
    'X-NordicOmni-ZDR-Contract': route.zdrContractRef,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetchFn(route.routeUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: targetModel,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: contentParts },
        ],
        response_format: { type: 'json_object' },
        max_tokens: maxTokens,
        temperature,
        store: false,
      }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
  } catch (err: unknown) {
    throw new EuZdrRoutingError(
      'UPSTREAM_EU_PROVIDER_ERROR',
      `Fail-closed: pinned EU+ZDR endpoint "${route.provider}" (${route.region}) failed; generic fallback is disabled (${err instanceof Error ? err.message : 'network error'}).`,
    );
  }

  if (!response.ok) {
    await response.text().catch(() => '');
    throw new EuZdrRoutingError(
      'UPSTREAM_EU_PROVIDER_ERROR',
      `Fail-closed: pinned EU+ZDR endpoint "${route.provider}" (${route.region}) returned HTTP ${response.status}; generic fallback is disabled.`,
      response.status,
    );
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new EuZdrRoutingError(
      'UPSTREAM_EU_PROVIDER_ERROR',
      'EU+ZDR multimodal inference returned no content.',
    );
  }

  return {
    payload: parseJsonObject(content),
    model: targetModel,
    routeProof: {
      provider: route.provider,
      region: route.region,
      deploymentId: route.deploymentId,
      model: targetModel,
      routeUrl: route.routeUrl,
      zdrContractRef: route.zdrContractRef,
      abuseLogRetentionDays: 0,
      store: false,
      fallbackAttempted: false,
    },
  };
}


export type SubqReasoningEffort = 'low' | 'medium' | 'high' | 'max';

/** Keep quote reasoning separate from the general chat and voice defaults. */
export function quoteInferenceOptions(message: string, quoteTask = false) {
  if (!quoteTask && !/\b(?:quot(?:e|es|ing|ation|ations)|estimat\w*|tilbud\w*|overslag\w*|pris(?:overslag|beregning|liste|sætning)\w*|kalkulation\w*|vat|moms|markup|margin|costing|unit price|timepris|dækningsbidrag)\b/i.test(message)) return {};
  return { reasoningEffort: 'max' as const, maxTokens: 16_384, timeoutMs: 60_000 };
}

function resolveReasoningEffort(explicit?: SubqReasoningEffort): SubqReasoningEffort {
  if (explicit) return explicit;
  const fromEnv = process.env.SUBQ_REASONING_EFFORT?.trim().toLowerCase();
  return fromEnv === 'medium' || fromEnv === 'high' || fromEnv === 'max' ? fromEnv : 'low';
}

export async function inferenceJson({
  system,
  user,
  model = DEFAULT_INFERENCE_MODEL,
  maxTokens = 1600,
  temperature = 0.2,
  timeoutMs = 45_000,
  subqSchema,
  reasoningEffort,
  attempts = 2,
}: {
  system: string;
  user: string;
  model?: string;
  maxTokens?: number | null;
  temperature?: number;
  timeoutMs?: number | null;
  subqSchema?: { name: string; schema: Record<string, unknown> };
  reasoningEffort?: SubqReasoningEffort;
  attempts?: 1 | 2;
}): Promise<unknown> {
  let lastError: unknown;

  const routed = routerEnabled();
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (routed && !key) throw new InferenceError('OpenRouter is not configured.');
  const subqKey = routed ? undefined : process.env.SUBQ_API_KEY?.trim();
  if (subqSchema && !routed && !subqKey) throw new InferenceError('SubQ is not configured.');
  const targetUrl = routed ? routerUrl : subqKey ? SUBQ_BASE_URL : DEFAULT_INFERENCE_URL;
  const targetModel = routed ? routerModel : subqKey && model === DEFAULT_INFERENCE_MODEL ? SUBQ_MODEL : model;
  const authToken = routed ? key : subqKey || (await inferenceToken());

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(`${targetUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
          'User-Agent': 'NORDIC-OMNI/1.0',
        },
        body: JSON.stringify({
          model: targetModel,
          messages: [
            { role: 'system', content: routed ? routerSystemPrefix(system) : system },
            { role: 'user', content: user },
          ],
          ...(subqSchema
            ? {
                response_format: { type: 'json_schema', json_schema: { ...subqSchema, strict: true } },
              }
            : { response_format: { type: 'json_object' } }),
          ...(maxTokens === null ? {} : { max_tokens: routed ? Math.max(8192, maxTokens) : maxTokens }),
          ...(routed ? routerOptions : subqKey ? { temperature: 1, reasoning_effort: resolveReasoningEffort(reasoningEffort) } : { temperature }),
        }),
        signal: timeoutMs === null ? undefined : AbortSignal.timeout(timeoutMs),
        cache: 'no-store',
      });

      if (!response.ok) {
        await response.text().catch(() => '');
        throw new InferenceError(
          `Inference request failed (${response.status})`,
          response.status,
        );
      }

      const payload = (await response.json()) as {
        usage?: unknown;
        choices?: Array<{ message?: { content?: string } }>;
      };
      if (routed) reportCache(payload.usage);
      const content = payload.choices?.[0]?.message?.content;
      if (!content) throw new InferenceError('Inference returned no content.');
      return parseJsonObject(content);
    } catch (error) {
      lastError = error;
      if (attempts === 1 && error instanceof Error && error.name === 'TimeoutError') {
        throw new InferenceError('Inference timed out', 504);
      }
      if (attempt + 1 < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
    }
  }

  if (lastError instanceof InferenceError) throw lastError;
  throw new InferenceError('Inference is unavailable.');
}
