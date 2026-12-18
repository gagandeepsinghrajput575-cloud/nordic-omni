/**
 * Plain-language explanations for the jargon that appears around the portal.
 * Definitions are drafted in Danish and English so a <Term> badge can always
 * show both, with Danish first.
 */
export const GLOSSARY = {
  pipeline: {
    term: 'Pipeline',
    da: 'Tavlen over alle kunder og hvor langt hver sag er i forløbet.',
    en: 'The board of every caller and how far each case has progressed.',
  },
  lead: {
    term: 'Lead',
    da: 'En henvendelse fra en kunde, som endnu ikke er en aftale.',
    en: 'An enquiry from a caller that is not a job yet.',
  },
  caller: {
    term: 'Caller',
    da: 'Personen der ringer ind - kunden bag en sag.',
    en: 'The person who called in - the customer behind a case.',
  },
  workspace: {
    term: 'Workspace',
    da: 'Virksomhedens eget lukkede område; alle kunder, opkald og indstillinger hører til ét arbejdsrum.',
    en: "A company's private space; every caller, call and setting belongs to one workspace.",
  },
  offer: {
    term: 'Offer',
    da: 'En pris eller et løfte du sender til kunden, ofte med gyldighedsdato.',
    en: 'A priced offer you send the customer, often with an expiry date.',
  },
  estimate: {
    term: 'Estimate',
    da: 'Et foreløbigt prisestimat - ikke bindende, men et pejlemærke.',
    en: 'A preliminary price estimate - not binding, just a ballpark.',
  },
  inspection: {
    term: 'Inspection',
    da: 'Et fysisk besøg på adressen for at se opgaven, før der gives pris.',
    en: 'A physical visit to the address to see the job before pricing.',
  },
  escalation: {
    term: 'Escalation',
    da: 'En sag der kræver et menneske med det samme - fx akut skade eller en frustreret kunde.',
    en: 'A case that needs a human right away - an emergency or an upset caller.',
  },
  stage: {
    term: 'Stage',
    da: 'Hvor i forløbet en sag er: ny, kontaktet, kvalificeret, booket, akut, vundet eller tabt.',
    en: 'Where a case sits: new, contacted, qualified, booked, emergency, won or lost.',
  },
  receptionist: {
    term: 'AI receptionist',
    da: "AI-receptionisten svarer på opkald, samler oplysninger og giver besked videre, når det haster. I testrummet her kan du prøve den uden at ringe op eller gemme noget.",
    en: 'The AI receptionist answers calls, gathers details and passes a message on when it matters. In the test room here you can try it without calling out or saving anything.',
  },
  aiAssistant: {
    term: 'AI assistant',
    da: 'Din chat med assistenten, hvor du opsætter regler og får hjælp til opgaver.',
    en: 'Your chat with the assistant where you set rules and get help with tasks.',
  },
  knowledgeBase: {
    term: 'Knowledge base',
    da: 'De oplysninger assistenten har lært om din virksomhed, og som den bruger i samtaler.',
    en: 'What the assistant has learned about your business and uses in conversations.',
  },
} as const;

export type GlossaryKey = keyof typeof GLOSSARY;
