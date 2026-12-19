import { receptionistQuestions, receptionistTopics } from '@/lib/receptionist-onboarding';

const prospectSetupIndexes = [0, 1, 3] as const;

export const prospectSetupQuestions = prospectSetupIndexes.map((index) => receptionistQuestions[index]);

/** Positional slot keys for the three prospect setup answers. */
export const prospectSetupSlotKeys = ['jobs', 'area', 'preVisit'] as const;
export type ProspectSetupSlotKey = (typeof prospectSetupSlotKeys)[number];

export function describeProspectSetup(answers: string[]) {
  return prospectSetupIndexes.map((index, position) => ({
    topic: receptionistTopics[index][1],
    answer: answers[position] ?? '',
  }));
}

/**
 * The one setup question to ask next, or null when there is nothing left to
 * ask. Answered slots (including the positional empty markers left by a skip)
 * and skipped or declined slots are never asked again.
 */
export function nextProspectSetupQuestion(
  setupAnswers: readonly string[],
  options: { skippedKeys?: readonly string[]; declined?: boolean; language?: 'da' | 'en' } = {},
) {
  if (options.declined) return null;
  const skipped = new Set(options.skippedKeys ?? []);
  const language = options.language ?? 'da';
  for (let index = 0; index < prospectSetupQuestions.length; index += 1) {
    // Every stored position is resolved: a real answer, or an empty marker left
    // when the prospect skipped ahead. Never ask it again.
    if (index < setupAnswers.length) continue;
    const key = prospectSetupSlotKeys[index];
    if (skipped.has(key)) continue;
    return {
      step: index + 1,
      total: prospectSetupQuestions.length,
      key,
      question: prospectSetupQuestions[index][language === 'da' ? 0 : 1],
    };
  }
  return null;
}

/**
 * Store a captured answer at its slot position, keeping earlier positions
 * aligned. Empty strings mark a slot that was skipped, so a later answer is
 * never mistaken for an earlier topic or asked again.
 */
export function placeProspectSetupAnswer(current: readonly string[], index: number, value: string): string[] {
  if (index < 0 || index >= prospectSetupQuestions.length) return [...current];
  const next = [...current];
  while (next.length < index) next.push('');
  next[index] = value;
  return next;
}
