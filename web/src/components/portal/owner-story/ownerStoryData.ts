export type OwnerStoryActId =
  | 'owner-first'
  | 'rewind-call'
  | 'back-to-owner'
  | 'draft-quote'
  | 'handoff';

export type OwnerStoryBeatId =
  | '1.1'
  | '1.2'
  | '1.3'
  | '2.1'
  | '2.2'
  | '2.3'
  | '3.1'
  | '3.2'
  | '3.3'
  | '4.1'
  | '4.2'
  | '4.3'
  | '5.1'
  | '5.2'
  | '5.3';

export interface OwnerStoryAct {
  id: OwnerStoryActId;
  index: number;
  shortLabel: string;
  title: string;
}

export interface OwnerStoryBeat {
  id: OwnerStoryBeatId;
  actId: OwnerStoryActId;
  actIndex: number;
  beatInAct: 1 | 2 | 3;
  stepLabel: string;
  headline: string;
  caption: string;
  dualControlCue: string;
  durationMs: number;
  isRewind?: boolean;
  exampleData?: boolean;
}

export interface OwnerStoryCaseData {
  tenantName: string;
  callerName: string;
  callerPhone: string;
  address: string;
  scopeShort: string;
  screeningDetail: string;
  timeline: string;
  initialHours: number;
  adjustedHours: number;
  hourlyRate: number;
  materialArea: number;
  materialRate: number;
  disposalFee: number;
  initialSubtotal: number;
  initialVat: number;
  initialTotal: number;
  adjustedSubtotal: number;
  adjustedVat: number;
  adjustedTotal: number;
}

export function buildOwnerStoryCase(tenantName: string, isDanish: boolean): OwnerStoryCaseData {
  return {
    tenantName,
    callerName: 'Søren Lindholm',
    callerPhone: '+45 20 14 88 32',
    address: 'Birkelundvej 14, 2800 Kgs. Lyngby',
    scopeShort: isDanish
      ? 'Udskiftning af træterrasse (ca. 26 m² i lærketræ) + 2-trins trappe'
      : 'Timber deck replacement (approx. 26 m² in larch) + 2-step garden stair',
    screeningDetail: isDanish
      ? '2,2 m fri indkørsel direkte til baghaven'
      : '2.2 m clear driveway straight into the backyard',
    timeline: isDanish ? 'Ønsket udført inden juni' : 'Target completion before June',
    initialHours: 32,
    adjustedHours: 36,
    hourlyRate: 625,
    materialArea: 26,
    materialRate: 1150,
    disposalFee: 3500,
    initialSubtotal: 53400,
    initialVat: 13350,
    initialTotal: 66750,
    adjustedSubtotal: 55900,
    adjustedVat: 13975,
    adjustedTotal: 69875,
  };
}

export function buildOwnerStoryActs(isDanish: boolean): OwnerStoryAct[] {
  const t = (da: string, en: string) => (isDanish ? da : en);
  return [
    { id: 'owner-first', index: 0, shortLabel: t('1. Spørg først', '1. Ask first'), title: t('Ejeren først', 'Owner first') },
    { id: 'rewind-call', index: 1, shortLabel: t('2. Opkaldet', '2. The call'), title: t('Kort spole tilbage', 'Brief rewind') },
    { id: 'back-to-owner', index: 2, shortLabel: t('3. Overblik', '3. Summary'), title: t('Tilbage til ejeren', 'Back to owner') },
    { id: 'draft-quote', index: 3, shortLabel: t('4. Tilbud', '4. Draft quote'), title: t('Fra besøg til tilbud', 'Visit to draft quote') },
    { id: 'handoff', index: 4, shortLabel: t('5. Prøv selv', '5. Try it'), title: t('Videre til din demo', 'Try your own business') },
  ];
}

export function buildOwnerStoryBeats(tenantName: string, isDanish: boolean): OwnerStoryBeat[] {
  const t = (da: string, en: string) => (isDanish ? da : en);
  return [
    {
      id: '1.1',
      actId: 'owner-first',
      actIndex: 0,
      beatInAct: 1,
      stepLabel: t('Akt 1 · Så enkelt er det', 'Act 1 · That simple'),
      headline: t(
        'Kan du tale eller skrive en besked? Så kan du bruge appen.',
        'If you can talk or write a message, you can use this app.',
      ),
      caption: t(
        'Tal eller skriv til din assistent. Spørg om det, du vil vide, så finder den oplysningerne frem for dig.',
        'Talk or write to your assistant. Ask what you want to know, and it will pull up the details for you.',
      ),
      dualControlCue: t('Brug menuerne — eller bare spørg', 'Use the menus — or just ask'),
      durationMs: 7500,
    },
    {
      id: '1.2',
      actId: 'owner-first',
      actIndex: 0,
      beatInAct: 2,
      stepLabel: t('Akt 1 · Bare spørg direkte', 'Act 1 · Just ask'),
      headline: t('Ingen jagt gennem menuer efter en lang dag', 'No digging through menus after a long day'),
      caption: t(
        'Ejeren er lige færdig på byggepladsen og spørger med sine egne ord: "Hvem ringede, mens jeg var på opgaven?"',
        'Just off site, the owner asks in plain words: "Who called while I was on the job?"',
      ),
      dualControlCue: t('Du behøver ikke klikke ind i Kunder & Pipeline', 'No need to dig into Leads & Pipeline'),
      durationMs: 6500,
      exampleData: true,
    },
    {
      id: '1.3',
      actId: 'owner-first',
      actIndex: 0,
      beatInAct: 3,
      stepLabel: t('Akt 1 · Svaret lander i chatten', 'Act 1 · Instant answer'),
      headline: t('Assistenten finder henvendelsen frem med det samme', 'The assistant pulls up the enquiry right away'),
      caption: t(
        'Navn, adresse og opgave vises direkte i samtalen. Du kan også åbne kunden manuelt — eller blot spørge videre.',
        'Name, address, and job appear right in chat. Open the lead manually anytime — or keep talking.',
      ),
      dualControlCue: t('Åbn manuelt når du vil — eller spørg videre', 'Open manually anytime — or ask in chat'),
      durationMs: 7500,
      exampleData: true,
    },
    {
      id: '2.1',
      actId: 'rewind-call',
      actIndex: 1,
      beatInAct: 1,
      stepLabel: t('Akt 2 · Spoler tilbage til kl. 13:15', 'Act 2 · Rewinding to 13:15'),
      headline: t('To timer tidligere tog AI-receptionisten telefonen', 'Two hours earlier, the AI receptionist answered'),
      caption: t(
        `Mens du stod på opgaven, svarede receptionisten roligt på vegne af ${tenantName} — uden telefonsvarer.`,
        `While you were on site, the receptionist answered calmly for ${tenantName} — no voicemail.`,
      ),
      dualControlCue: t('Du bliver ikke forstyrret på pladsen', 'You stay uninterrupted on site'),
      durationMs: 7000,
      isRewind: true,
      exampleData: true,
    },
    {
      id: '2.2',
      actId: 'rewind-call',
      actIndex: 1,
      beatInAct: 2,
      stepLabel: t('Akt 2 · Opgave og adresse', 'Act 2 · Scope and address'),
      headline: t('Hvad skal laves, og hvor ligger opgaven', 'What needs doing and where the job is'),
      caption: t(
        'Receptionisten spørger stille og roligt ind til opgaven og adressen og skriver det rent ind i sagen.',
        'The receptionist asks what needs doing and where the property is, logging each detail cleanly.',
      ),
      dualControlCue: t('Gemmes automatisk — kan altid rettes manuelt', 'Saved automatically — editable manually anytime'),
      durationMs: 7500,
      exampleData: true,
    },
    {
      id: '2.3',
      actId: 'rewind-call',
      actIndex: 1,
      beatInAct: 3,
      stepLabel: t('Akt 2 · Kontrolspørgsmål før kørsel', 'Act 2 · Screening before driving out'),
      headline: t('Det praktiske spørgsmål, før du kører ud', 'The practical question before you drive out'),
      caption: t(
        'Receptionisten stiller det spørgsmål, du selv ville stille — og lover aldrig pris eller tid uden dig.',
        'The receptionist asks your own screening question — and never promises a price or slot without you.',
      ),
      dualControlCue: t('Ingen pris eller aftale lovet uden dig', 'No price or booking promised without you'),
      durationMs: 7500,
      exampleData: true,
    },
    {
      id: '3.1',
      actId: 'back-to-owner',
      actIndex: 2,
      beatInAct: 1,
      stepLabel: t('Akt 3 · Tilbage til kl. 15:10', 'Act 3 · Back to 15:10'),
      headline: t('Detaljen der afgør, om du vil køre ud', 'The detail that helps you decide the next step'),
      caption: t(
        'Samme henvendelse ligger klar som et kort overblik med fri adgang og tidsplan fremhævet.',
        'The same enquiry lands as a crisp summary with site access and timeline highlighted.',
      ),
      dualControlCue: t('Ring op selv — eller lad assistenten forberede svaret', 'Call yourself — or let the assistant draft it'),
      durationMs: 7500,
      exampleData: true,
    },
    {
      id: '3.2',
      actId: 'back-to-owner',
      actIndex: 2,
      beatInAct: 2,
      stepLabel: t('Akt 3 · Opfølgning i almindeligt sprog', 'Act 3 · Plain-language follow-up'),
      headline: t('Sig hvornår du kan kigge forbi — assistenten skriver udkastet', 'Say when you can visit — the assistant drafts the reply'),
      caption: t(
        'Ejeren beder assistenten foreslå en besigtigelse i morgen kl. 15:30. Udkastet er klar med det samme som kladde.',
        'The owner asks the assistant to propose a visit tomorrow at 15:30. A draft is ready immediately.',
      ),
      dualControlCue: t('Ret selv — eller bed assistenten ændre ordlyden', 'Edit manually — or ask the assistant to adjust'),
      durationMs: 7500,
      exampleData: true,
    },
    {
      id: '3.3',
      actId: 'back-to-owner',
      actIndex: 2,
      beatInAct: 3,
      stepLabel: t('Akt 3 · Ejerens godkendelse', 'Act 3 · Owner approval'),
      headline: t('Du kan gøre det selv — eller godkende assistentens forslag', 'Do it manually — or approve the assistant draft'),
      caption: t(
        'Du kan altid bruge menuerne selv, men assistenten klarer det på kommando. Intet sendes før din godkendelse.',
        'You can always use the menus yourself, or speak to the assistant. Nothing goes out without your approval.',
      ),
      dualControlCue: t('Godkendelse kræves altid før afsendelse', 'Owner approval is always required before sending'),
      durationMs: 7000,
      exampleData: true,
    },
    {
      id: '4.1',
      actId: 'draft-quote',
      actIndex: 3,
      beatInAct: 1,
      stepLabel: t('Akt 4 · Efter besigtigelsen', 'Act 4 · After the site visit'),
      headline: t('Indtal mål og omfang direkte fra bilen', 'Dictate measurements and scope right from the van'),
      caption: t(
        'Efter besøget hos Søren Lindholm indtaler ejeren 26 m² lærketerrasse, 32 tømrertimer og bortkørsel i stedet for at taste.',
        'After visiting Søren Lindholm, the owner dictates 26 m² larch deck, 32 carpenter hours, and disposal instead of typing.',
      ),
      dualControlCue: t('Opret tilbud manuelt — eller indtal det på 20 sek.', 'Build manually — or dictate it in 20 seconds'),
      durationMs: 7500,
      exampleData: true,
    },
    {
      id: '4.2',
      actId: 'draft-quote',
      actIndex: 3,
      beatInAct: 2,
      stepLabel: t('Akt 4 · Tilbudskladde med 25 % moms', 'Act 4 · Draft quote with 25% VAT'),
      headline: t('Dine gemte satser regner tilbudskladden ud', 'Your saved rates build the draft quote'),
      caption: t(
        'Assistenten bruger dine gemte priser og samler nedrivning, materialer, arbejdsløn og 25 % moms i en klar kladde.',
        'Saved company rates assemble disposal, materials, labor, and 25% VAT into a clean sample draft.',
      ),
      dualControlCue: t('Illustrative eksempeldata · Ret enhver linje selv eller med stemmen', 'Illustrative example data · Edit manually or by voice'),
      durationMs: 7500,
      exampleData: true,
    },
    {
      id: '4.3',
      actId: 'draft-quote',
      actIndex: 3,
      beatInAct: 3,
      stepLabel: t('Akt 4 · Gennemgang og godkendelse', 'Act 4 · Review and approval'),
      headline: t('Ret én detalje med stemmen — og godkend før afsendelse', 'Tweak one detail by voice — then approve before sending'),
      caption: t(
        'Ejeren tilføjer 4 timer til tilpasning ved nedløbsrør, tjekker totalen på 69.875 kr. inkl. moms og godkender tilbuddet.',
        'The owner adds 4 hours for downpipe fitting, reviews the 69,875 DKK total incl. VAT, and approves sending.',
      ),
      dualControlCue: t('Du gennemgår og godkender altid før kunden modtager noget', 'You always review and approve before the customer sees it'),
      durationMs: 7500,
      exampleData: true,
    },
    {
      id: '5.1',
      actId: 'handoff',
      actIndex: 4,
      beatInAct: 1,
      stepLabel: t('Akt 5 · Hele forløbet i én tråd', 'Act 5 · Full loop in one thread'),
      headline: t('Fra ubesvaret opkald til godkendt tilbud uden ekstra taste-arbejde', 'From missed call to approved quote without extra admin'),
      caption: t(
        'Du kan gøre det selv i appen, hvis du vil — men AI-assistenten kan gøre det for dig, bare ved at du taler eller skriver.',
        'You can do it manually anytime — or let the AI assistant handle it just by talking or writing.',
      ),
      dualControlCue: t('Menuer når du vil selv · Stemme når det skal gå stærkt', 'Menus when you want manual · Voice when you want speed'),
      durationMs: 6500,
      exampleData: true,
    },
    {
      id: '5.2',
      actId: 'handoff',
      actIndex: 4,
      beatInAct: 2,
      stepLabel: t('Akt 5 · Du beholder styringen', 'Act 5 · You stay in control'),
      headline: t('Du styrer — assistenten klarer det tunge', 'You stay in charge — the assistant does the heavy lifting'),
      caption: t(
        'Ingen tunge systemer at lære. Alle henvendelser ligger klar, og du godkender altid beskeder og tilbud først.',
        'No complex software to learn. Every enquiry stays accessible, and you always approve messages and quotes first.',
      ),
      dualControlCue: t('Fuld kontrol over hvert eneste kundesvar', 'Full control over every customer message'),
      durationMs: 6500,
    },
    {
      id: '5.3',
      actId: 'handoff',
      actIndex: 4,
      beatInAct: 3,
      stepLabel: t('Akt 5 · Prøv selv nu', 'Act 5 · Try it now'),
      headline: t('Prøv med din egen virksomhed', 'Try it with your own business'),
      caption: t(
        `Åbn live-assistenten for ${tenantName} og stil dit første spørgsmål — med stemmen eller på tastaturet.`,
        `Open the live assistant for ${tenantName} and ask your first question — by voice or keyboard.`,
      ),
      dualControlCue: t('Eksemplet ovenfor brugte eksempeldata — prøv nu live', 'The story above used example data — try it live now'),
      durationMs: 8000,
    },
  ];
}
