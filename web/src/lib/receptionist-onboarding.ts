export const receptionistQuestions = [
  ['Hvilke opgaver tager I, og hvilke siger I nej til?', 'What jobs do you take, and which do you turn down?'],
  ['Hvilke byer eller postnumre dækker I?', 'Which towns or postcodes do you cover?'],
  ['Hvornår har I åbent, og hvad skal der ske uden for åbningstid?', 'What are your opening hours, and what should happen after hours?'],
  ['Hvad skal vi spørge om, før du beslutter dig for at køre ud?', 'What should we ask before you decide whether to visit?'],
  ['Hvad skal receptionisten sige, når nogen spørger om prisen?', 'What should the receptionist say when someone asks about pricing?'],
  ['Hvornår skal vi sende en besked til dig, f.eks. ved en akut opgave eller hvis nogen vil tale med dig?', 'When should we pass a message to you, for example for an urgent job or when someone asks for you?'],
  ['Hvordan skal receptionisten hilse på kunderne?', 'How should the receptionist greet callers?'],
  ['Hvilke oplysninger skal vi tage med i en besked til dig?', 'What information should we include in a callback message?'],
  ['Hvad må receptionisten love om besøg eller tilbagekald?', 'What can the receptionist promise about site visits or callbacks?'],
] as const;

export const receptionistTopics = [
  ['Opgaver', 'Jobs'],
  ['Køreområde', 'Service area'],
  ['Åbningstider', 'Opening hours'],
  ['Spørgsmål før besøg', 'Site visit screening'],
  ['Priser', 'Pricing'],
  ['Henvendelser til ejeren', 'Owner handoff'],
  ['Hilsen', 'Greeting'],
  ['Beskedoplysninger', 'Callback details'],
  ['Aftaler og tilbagekald', 'Bookings and callbacks'],
] as const;

export const receptionistKnowledgeTitles = receptionistTopics.map(
  ([, name]) => `Receptionist setup – ${name}`,
);

export function getSavedReceptionistAnswers(items: { title: string; content: string; is_active: boolean }[]) {
  return receptionistKnowledgeTitles.map((title) =>
    items.find((item) => item.is_active && item.title === title)?.content ?? '',
  );
}

export const portalKnowledgeHref = '/portal/settings?view=knowledge';

export const receptionistSetupKey = (slug: string) => `receptionist-onboarding:${slug}`;

export function readReceptionistSetup(slug: string): string[] | null {
  try {
    const answers: unknown = JSON.parse(sessionStorage.getItem(receptionistSetupKey(slug)) ?? 'null');
    if (Array.isArray(answers) && answers.length === receptionistQuestions.length &&
        answers.every((answer) => typeof answer === 'string' && answer.trim() && answer.length <= 400)) {
      return answers;
    }
  } catch {
    // Storage may be disabled or contain an outdated draft.
  }
  return null;
}
