/**
 * Interpretation of the `TransferSIPParticipantResponse` returned by the
 * LiveKit SIP Twirp RPC.
 *
 * The JS SDK (`livekit-server-sdk` 2.x) awaits the RPC but discards the response
 * body, so a transfer that the SIP server reports as failed looks identical to a
 * successful one. The web transfer path therefore calls the same Twirp endpoint
 * itself and feeds the raw JSON body through this pure interpreter, so the
 * outcome is recorded truthfully instead of assumed.
 */

export type SipTransferOutcome = 'successful' | 'failed' | 'ongoing' | 'unknown';

export interface SipTransferResponseLike {
  transferId?: unknown;
  status?: unknown;
  reason?: unknown;
  sipStatus?: {
    statusCode?: unknown;
    status?: unknown;
  } | null;
}

function enumName(value: unknown): string {
  if (typeof value === 'number') {
    // SIPTransferStatus: 0 ongoing, 1 failed, 2 successful.
    if (value === 2) return 'STS_TRANSFER_SUCCESSFUL';
    if (value === 1) return 'STS_TRANSFER_FAILED';
    if (value === 0) return 'STS_TRANSFER_ONGOING';
    return '';
  }
  return String(value ?? '').toUpperCase();
}

export function interpretSipTransferStatus(response: SipTransferResponseLike | null): {
  outcome: SipTransferOutcome;
  detail: string;
} {
  if (!response) {
    return { outcome: 'unknown', detail: 'LiveKit returned no transfer status.' };
  }

  const name = enumName(response.status);
  const outcome: SipTransferOutcome = name.includes('SUCCESS')
    ? 'successful'
    : name.includes('FAIL')
      ? 'failed'
      : name.includes('ONGOING')
        ? 'ongoing'
        : 'unknown';

  const reason = typeof response.reason === 'string' ? response.reason : enumName(response.reason);
  const sipCode = response.sipStatus?.statusCode;
  const sipText = response.sipStatus?.status;
  const sipDetail =
    sipCode !== undefined && sipCode !== null
      ? ` SIP ${String(sipCode)}${sipText ? ` ${String(sipText)}` : ''}.`
      : '';
  const reasonDetail = reason && !reason.includes('UNSPECIFIED') ? ` Reason: ${reason}.` : '';
  const transferDetail = response.transferId ? ` Transfer ${String(response.transferId)}.` : '';

  if (outcome === 'successful') {
    return { outcome, detail: `LiveKit confirmed the SIP transfer.${sipDetail}${transferDetail}` };
  }
  if (outcome === 'failed') {
    return { outcome, detail: `LiveKit reported the SIP transfer failed.${reasonDetail}${sipDetail}` };
  }
  if (outcome === 'ongoing') {
    return {
      outcome,
      detail: `LiveKit reported the SIP transfer as still ongoing (unconfirmed).${sipDetail}`,
    };
  }
  return {
    outcome,
    detail: `LiveKit returned an unrecognised transfer status (${String(response.status ?? 'none')}).`,
  };
}
