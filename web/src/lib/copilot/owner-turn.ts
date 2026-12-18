import { detectActiveChatLanguage } from '../ai/chat-language';
import { asksAboutFullPlan, fullPlanAnswer } from '../showcase/prospect-offer';
import {
  OFFER_FULL_MONTHLY_EUR,
  OFFER_PREPAID_3M_EUR,
  OFFER_RECEPTIONIST_ONLY_EUR,
  offerDa,
} from '../showcase/offer-pricing';
import { respondToClient, type CopilotContext } from './engine';
import type { CopilotReply } from '@/contracts/schemas';

export function ownerLanguage(message: string, fallback: 'da' | 'en'): CopilotContext['language'] {
  if (/\b(?:in English|på engelsk|English please)\b/i.test(message)) return 'en-US';
  if (/\b(?:in Danish|på dansk|dansk tak)\b/i.test(message)) return 'da-DK';
  const clean = message.replace(/@(?:human|team|gagan)\b/gi, '');
  // Danish names and addresses can occur in English questions.
  if (/^(?:how|what|why|which|who|when|where|could|would|please|can you|is there|do we|show me|i need|i want|price|pricing)\b/i.test(clean.trim())) return 'en-US';
  if (/^(?:hej|tak|ja|nej|hvor\w*|hvad|hvilke\w*|kan du|jeg|koster|pris\w*)\b/i.test(clean.trim())) return 'da-DK';
  return detectActiveChatLanguage(clean, fallback) === 'en' ? 'en-US' : 'da-DK';
}

export function scalixPricing(text: string, danish: boolean): string | null {
  if (asksAboutFullPlan(text)) return fullPlanAnswer(!danish);
  if (!/\b(?:scalix\s*(?:elite)?|nordic[- ]?omni|ai[- ]?receptionist(?:en)?|jeres system|your system)\b/i.test(text)
      || !/\b(?:pris\w*|koster|abonnement\w*|betaling|price\w*|pricing|cost\w*|how much|monthly fee|subscription|per month|pr\. md)\b/i.test(text)) return null;
  const amount = (eur: number) => danish ? offerDa(eur) : `€${eur.toLocaleString('en-US')}`;
  if (/(?:receptionist(?:en)? (?:alone|only|alene)|receptionist-only|(?:just|only|kun|bare) (?:the |en |an )?(?:ai[- ]?)?receptionist|uden tilbud|without quot)/i.test(text)) {
    return danish
      ? `Scalix Elite med kun AI-receptionisten koster ${amount(OFFER_RECEPTIONIST_ONLY_EUR)} om måneden uden tilbudsmodul og Google-profilstyring.`
      : `The Scalix Elite receptionist alone costs ${amount(OFFER_RECEPTIONIST_ONLY_EUR)} per month, excluding quoting and Google Business Profile management.`;
  }
  const monthly = amount(OFFER_FULL_MONTHLY_EUR);
  const prepaid = amount(OFFER_PREPAID_3M_EUR);
  return danish
    ? `Scalix Elite koster ${monthly} om måneden for hele systemet med 0 kr. i opstart og ingen binding. Betaler du tre måneder forud (${prepaid}), inkluderer vi også administration af din Google-virksomhedsprofil.`
    : `The full Scalix Elite system costs ${monthly} per month with no setup fee or lock-in. Paying for three months upfront (${prepaid}) also includes Google Business Profile management.`;
}

export function ownerFallback(ctx: CopilotContext, text: string, tagged: boolean): CopilotReply {
  const result = respondToClient(ctx, text);
  const da = ctx.language === 'da-DK';
  if (tagged) return { ...result, needsAgencyInput: true, body: da
    ? 'Jeg har markeret din besked til Scalix Elite-teamet.'
    : 'I’ve flagged your message for the Scalix Elite team.' };
  if (result.intent === 'ungrounded' || result.intent === 'delegation') return {
    ...result, needsAgencyInput: false,
    body: da ? 'Det kan jeg ikke bekræfte ud fra dine oplysninger. Skriv @human, hvis Scalix Elite-teamet skal se spørgsmålet.'
      : 'I can’t verify that from your records. Tag @human if you’d like the Scalix Elite team to review your question.',
  };
  if (result.intent === 'pricing' && !ctx.catalog.length) return { ...result, body: da
    ? 'Der er ingen priser i dit katalog endnu. Du kan tilføje dem under Indstillinger.'
    : 'Your price list is empty. You can add rates in Settings.' };
  if (result.intent === 'metrics' && [ctx.metrics.contacts,ctx.metrics.calls,ctx.metrics.pipelineDkk].every(v => v === null)) {
    return { ...result, body: da ? 'Jeg kan ikke hente statistikken lige nu. Prøv igen om lidt.' : 'I can’t load your metrics right now. Please try again shortly.' };
  }
  return result;
}

export function usableOwnerAnswer(body: string, owner: string, language: CopilotContext['language']) {
  if (!/\p{L}{2}/u.test(body)) return false;
  if (owner && body.toLowerCase().includes(owner.toLowerCase()) && /forward|ask|escalat|pass(?:ed)? on|sendt|videresend|spørg|vend[et]/i.test(body)) return false;
  const lead = body.trim().replace(/^[^\p{L}]+/u, '');
  if (language === 'en-US') return !/^(?:jeg|du|vi|det|din|dine|dit|tak|hej|her er|ja|nej|der er|kan du)\b/i.test(lead);
  return !/^(?:i|we|you|the|your|here|thanks|hello|yes|no|there)\b/i.test(lead);
}
