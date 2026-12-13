import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  insertQuoteFollowupConsentGrantRecord,
  insertQuoteFollowupRevocationRecord,
} from '@/lib/db/trusted-records';
import { env } from '@/lib/env';

export type QuoteConsentChannel = 'sms' | 'whatsapp';
export type QuoteConsentPurpose = 'quote_followup';
export type QuoteConsentAuthMechanism =
  | 'authenticated_session'
  | 'signed_customer_link'
  | 'voice_recorded_opt_in';

export const CURRENT_CONSENT_COPY_VERSION = 'dk-quote-followup-v1' as const;

export interface ConsentLinkTokenPayload {
  tenantId: string;
  contactId: string;
  purpose: QuoteConsentPurpose;
  channel: QuoteConsentChannel;
  normalizedEndpoint: string;
  copyVersion: string;
  exp: number;
}

export interface RenderedConsentCopy {
  copyVersion: string;
  contractorName: string;
  channel: QuoteConsentChannel;
  purpose: QuoteConsentPurpose;
  renderedWording: string;
  withdrawalNotice: string;
}

export interface ConsentGrantRecord {
  id: string;
  tenant_id: string;
  contact_id: string;
  purpose: QuoteConsentPurpose;
  channel: QuoteConsentChannel;
  normalized_endpoint: string;
  contractor_name: string;
  copy_version: string;
  rendered_wording: string;
  withdrawal_notice: string;
  auth_mechanism: QuoteConsentAuthMechanism;
  source: string;
  granted_at: string;
  last_used_at: string | null;
}

export interface ConsentRevocationRecord {
  id: string;
  tenant_id: string;
  contact_id: string | null;
  grant_id: string | null;
  purpose: string;
  channel: string;
  normalized_endpoint: string;
  revocation_source: string;
  reason: string;
  revoked_at: string;
}

/**
 * Exact TypeScript parity with Python services.phone.normalize_phone
 * and PostgreSQL public.normalize_consent_endpoint().
 */
export function normalizeConsentEndpoint(
  channel: QuoteConsentChannel | 'all',
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  let value = String(raw).trim();
  if (!value) return null;

  if (channel === 'sms' || channel === 'whatsapp' || channel === 'all') {
    if (value.startsWith('00')) {
      value = `+${value.slice(2)}`;
    }
    const digits = value.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) return null;
    return `+${digits}`;
  }

  return null;
}

/**
 * Server-owned Danish wording catalog for Markedsføringsloven § 10 compliance.
 * Never accepts client-invented wording.
 */
export function renderConsentWording(input: {
  contractorName: string;
  channel: QuoteConsentChannel;
  copyVersion?: string;
}): RenderedConsentCopy {
  const version = input.copyVersion ?? CURRENT_CONSENT_COPY_VERSION;
  if (version !== CURRENT_CONSENT_COPY_VERSION) {
    throw new Error(`Unsupported consent copy version: ${version}`);
  }
  const contractor = input.contractorName.trim();
  if (!contractor) {
    throw new Error('Contractor name is required to render consent wording');
  }

  const channelLabel = input.channel === 'sms' ? 'SMS' : 'WhatsApp';
  const withdrawalNotice =
    'Du kan til enhver tid gratis og øjeblikkeligt trække dit samtykke tilbage ved at svare STOP eller bruge afmeldingslinket i beskeden.';
  const renderedWording =
    `Ja, ${contractor} må sende mig opfølgende beskeder om mit prisoverslag (tilbudsopfølgning) via ${channelLabel}. ${withdrawalNotice}`;

  return {
    copyVersion: version,
    contractorName: contractor,
    channel: input.channel,
    purpose: 'quote_followup',
    renderedWording,
    withdrawalNotice,
  };
}

function signConsentData(encoded: string): string {
  return createHmac('sha256', env.SESSION_SECRET)
    .update('quote-consent:v1:')
    .update(encoded)
    .digest('hex')
    .slice(0, 32);
}

/**
 * Mint a signed customer consent link token bound to tenant, contact, purpose,
 * channel, normalized destination endpoint, and server copy version.
 */
export function signConsentLinkToken(
  input: Omit<ConsentLinkTokenPayload, 'exp' | 'channel'> & {
    /** Defaults to sms for backward compatibility with existing callers. */
    channel?: QuoteConsentChannel;
  },
  ttlSeconds = 7 * 24 * 3600,
): string {
  const channel: QuoteConsentChannel = input.channel ?? 'sms';
  const normalized = normalizeConsentEndpoint(channel, input.normalizedEndpoint);
  if (!normalized) {
    throw new Error('Cannot mint consent link token without a valid normalized phone endpoint');
  }
  if (input.copyVersion !== CURRENT_CONSENT_COPY_VERSION) {
    throw new Error('Unsupported consent copy version');
  }
  const payload: ConsentLinkTokenPayload = {
    tenantId: input.tenantId,
    contactId: input.contactId,
    purpose: input.purpose,
    channel,
    normalizedEndpoint: normalized,
    copyVersion: input.copyVersion,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = signConsentData(encoded);
  return `${encoded}.${sig}`;
}

export function verifyConsentLinkToken(token: string): ConsentLinkTokenPayload | null {
  if (typeof token !== 'string' || token.length > 2048) return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;

  const encoded = token.slice(0, dot);
  const providedSig = token.slice(dot + 1);
  if (!/^[a-zA-Z0-9_-]+$/.test(encoded)) return null;
  if (!/^[0-9a-f]{32}$/.test(providedSig)) return null;

  const expectedSig = signConsentData(encoded);
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const providedBuf = Buffer.from(providedSig, 'utf8');
  if (expectedBuf.length !== providedBuf.length || !timingSafeEqual(expectedBuf, providedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as ConsentLinkTokenPayload;
    if (
      !parsed.tenantId ||
      !parsed.contactId ||
      parsed.purpose !== 'quote_followup' ||
      (parsed.channel !== 'sms' && parsed.channel !== 'whatsapp') ||
      !parsed.normalizedEndpoint ||
      parsed.copyVersion !== CURRENT_CONSENT_COPY_VERSION ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Persist an immutable affirmative quote follow-up consent grant.
 * Always resolves contractor name and current contact phone from PostgreSQL,
 * rejecting mismatched endpoints, cross-tenant contacts, or non-affirmative calls.
 */
export async function recordQuoteFollowupConsent(input: {
  tenantId: string;
  contactId: string;
  channel: QuoteConsentChannel;
  affirmative: boolean;
  expectedEndpoint?: string | null;
  copyVersion?: string;
  authMechanism: QuoteConsentAuthMechanism;
  source: string;
  metadata?: Record<string, unknown>;
}): Promise<ConsentGrantRecord> {
  if (!input.affirmative) {
    throw new Error('Affirmative customer opt-in is required to persist consent');
  }

  const grant = await insertQuoteFollowupConsentGrantRecord({
    tenantId: input.tenantId,
    contactId: input.contactId,
    channel: input.channel,
    expectedEndpoint: input.expectedEndpoint,
    copyVersion: input.copyVersion ?? CURRENT_CONSENT_COPY_VERSION,
    authMechanism: input.authMechanism,
    source: input.source,
    metadata: input.metadata,
    normalizeEndpoint: normalizeConsentEndpoint,
    renderWording: renderConsentWording,
  });

  return grant as unknown as ConsentGrantRecord;
}

/**
 * Idempotent opt-out / STOP handler.
 * Records an immutable suppression in marketing_consent_revocations; the DB
 * trigger immediately suppresses all pending follow-ups for this tenant + endpoint.
 */
export async function revokeQuoteFollowupConsent(input: {
  tenantId: string;
  contactId?: string | null;
  endpoint?: string | null;
  channel?: QuoteConsentChannel | 'all';
  revocationSource: string;
  reason?: string;
  idempotencyKey?: string | null;
}): Promise<{ revocation: ConsentRevocationRecord; idempotentReplay: boolean }> {
  const result = await insertQuoteFollowupRevocationRecord({
    tenantId: input.tenantId,
    contactId: input.contactId,
    endpoint: input.endpoint,
    channel: input.channel ?? 'all',
    revocationSource: input.revocationSource,
    reason: input.reason,
    idempotencyKey: input.idempotencyKey,
    normalizeEndpoint: normalizeConsentEndpoint,
  });

  return {
    revocation: result.revocation as unknown as ConsentRevocationRecord,
    idempotentReplay: result.idempotentReplay,
  };
}
