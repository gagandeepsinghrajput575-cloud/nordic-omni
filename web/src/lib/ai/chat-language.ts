/**
 * Pure chat language detection shared by the server turn handler and the
 * browser widget client. It must stay dependency-free so a client component
 * can import it without pulling in node-only modules.
 */

export const DANISH_LANGUAGE_SIGNAL_RE =
  /[æøåÆØÅ]|\b(?:hej|tak|gerne|badeværelse|køkken|besigtigelse|tilbud|pris|overslag|lejlighed|hus|postnummer|fliser|tag|jeg|vi|kan|vil|skal|ikke|hvad|hvor|med|for|på|om|til|fra|er|har|det|den|der)\b/gi;

export const ENGLISH_LANGUAGE_SIGNAL_RE =
  /\b(?:hello|hi|thanks|thank|please|bathroom|kitchen|roof|quote|estimate|visit|inspection|budget|tiles|postcode|measured|sure|would|rather|move|sink|island|footprint|gutters|sheets|unknown|grey|gray|want|need|keep|reuse|plumbing|area|square|meters|metres|can|could|the|this|that|with|from|what|when|where|have|not|yes|no|do|does|did|you|your|is|are|was|were|it|its|my|me|we|us|our|they|them|their|will|should|like|just|get|got|make|made|cover|covered|open|close|time|today|tomorrow|week|month|address|phone|name|send|booking|appointment|leak|fire|burst|pipe|smoke|flood|flooding|water|damage|emergency|shock|electric|sparks|alarm)\b/gi;

export function detectActiveChatLanguage(text: string, fallbackLanguage = 'da'): 'da' | 'en' {
  const trimmed = text.trim();
  if (!trimmed) {
    return fallbackLanguage.toLowerCase().startsWith('en') ? 'en' : 'da';
  }
  const daMatches = trimmed.match(DANISH_LANGUAGE_SIGNAL_RE)?.length ?? 0;
  const enMatches = trimmed.match(ENGLISH_LANGUAGE_SIGNAL_RE)?.length ?? 0;
  const hasDanishChars = /[æøåÆØÅ]/.test(trimmed);
  if (enMatches >= 2 && enMatches > daMatches && !hasDanishChars) return 'en';
  if (daMatches >= 2 && daMatches > enMatches) return 'da';
  if (hasDanishChars && daMatches >= enMatches) return 'da';
  if (enMatches > 0 && daMatches === 0) return 'en';
  return fallbackLanguage.toLowerCase().startsWith('en') ? 'en' : 'da';
}
