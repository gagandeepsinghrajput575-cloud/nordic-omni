type OwnerAssistantTurn =
  | 'opener'
  | 'daytime_toggle'
  | 'after_hours'
  | 'visit_filter'
  | 'quote_volume'
  | 'job_value_reviews'
  | 'pricing_offer'
  | 'contact_capture'
  | 'submitted';

interface OwnerAssistantDossier {
  daytimeHandling: string | null;
  afterHoursHandling: string | null;
  visitFilterRule: string | null;
  quoteVolumeAndInput: string | null;
  adminHoursPerWeek: string | null;
  typicalJobValue: string | null;
  reviewWorkflow: string | null;
  objectionsRaised: string[];
  negotiationAttempts: number;
  proposedPriceDkk: number;
  negotiated: boolean;
  requestCall?: boolean;
}

interface AssistantReply {
  nextTurn: OwnerAssistantTurn;
  text: string;
  chips: string[];
  dossier: OwnerAssistantDossier;
  readyToSubmit?: boolean;
  faqAnswered?: string;
}

import {
  EUR_TO_DKK,
  OFFER_FULL_MONTHLY_DKK,
  OFFER_FULL_MONTHLY_EUR,
  OFFER_PREPAID_3M_DKK,
  OFFER_RECEPTIONIST_ONLY_DKK,
} from './offer-pricing';

export const STANDARD_PRICE_DKK = OFFER_FULL_MONTHLY_DKK;
export const HARD_FLOOR_PRICE_DKK = 2400;

export function createInitialDossier(): OwnerAssistantDossier {
  return {
    daytimeHandling: null,
    afterHoursHandling: null,
    visitFilterRule: null,
    quoteVolumeAndInput: null,
    adminHoursPerWeek: null,
    typicalJobValue: null,
    reviewWorkflow: null,
    objectionsRaised: [],
    negotiationAttempts: 0,
    proposedPriceDkk: STANDARD_PRICE_DKK,
    negotiated: false,
  };
}

/**
 * Generates trade-specific 1-tap sample prompt chips for /showcase/[slug]
 * strictly from the tenant's real configured catalog services (never hardcoding
 * unrelated trades like roof cleaning for a carpenter or plumber).
 */
export function buildShowcasePromptChips(
  services: string[],
  language: 'da' | 'en',
): Array<[string, string]> {
  const clean = services
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length <= 60)
    .slice(0, 2);

  if (language === 'da') {
    const dynamic: Array<[string, string]> = clean.map((service) => [
      service,
      `Jeg vil gerne høre om ${service.toLowerCase()}`,
    ]);
    if (dynamic.length === 0) {
      dynamic.push(['Prisoverslag', 'Kan I give et uforpligtende prisoverslag på en opgave?']);
      dynamic.push(['Book besøg', 'Jeg vil gerne aftale en tid til besigtigelse']);
    } else if (dynamic.length === 1) {
      dynamic.push(['Book besøg', 'Jeg vil gerne aftale en tid til besigtigelse']);
    }
    dynamic.push(['Åbningstider?', 'Hvornår har I åbent?']);
    return dynamic;
  }

  const dynamicEn: Array<[string, string]> = clean.map((service) => [
    service,
    `I would like a quote for ${service.toLowerCase()}`,
  ]);
  if (dynamicEn.length === 0) {
    dynamicEn.push(['Project estimate', 'Can you give me a rough estimate for a project?']);
    dynamicEn.push(['Book site visit', 'I would like to schedule a site inspection']);
  } else if (dynamicEn.length === 1) {
    dynamicEn.push(['Book site visit', 'I would like to schedule a site inspection']);
  }
  dynamicEn.push(['Opening hours?', 'What are your opening hours?']);
  return dynamicEn;
}

export function buildPlaygroundPresets(
  greeting: string,
  services: string[],
  language: 'da' | 'en',
): string[] {
  const firstService = services.map((s) => s.trim()).find(Boolean);
  if (language === 'da') {
    return [
      greeting,
      firstService
        ? `Hvad koster det cirka at få lavet ${firstService.toLowerCase()}?`
        : 'Hvad koster et typisk projekt hos jer?',
      'Jeg vil gerne bestille en tid i næste uge.',
    ];
  }
  return [
    greeting,
    firstService
      ? `Roughly how much does ${firstService.toLowerCase()} cost?`
      : 'Roughly how much does a typical project cost?',
    'I would like to book an appointment next week.',
  ];
}

function isExplicitQuestion(input: string): boolean {
  const trimmed = input.trim();
  if (trimmed.includes('?')) return true;
  return /^(what|how|do i|can i|is this|is it|will it|does it|why|where|when|tell me|explain|are you)\b/i.test(
    trimmed,
  );
}

export function matchInterruptFaq(
  input: string,
  companyName: string,
): { topic: string; answer: string } | null {
  const q = input.toLowerCase();

  if (/\bgdpr\b|privacy|data|legal|recording|optag/i.test(q)) {
    return {
      topic: 'gdpr_compliance',
      answer:
        'Everything is built for EU and Danish B2B workflows. Callers are informed automatically when call recording is enabled, customer data stays strictly inside your private workspace, and nothing is ever sold or shared.',
    };
  }
  if (/\+45|number|forward|port|sim|carrier|telefonnummer/i.test(q)) {
    return {
      topic: 'plus45_call_forwarding',
      answer:
        'You keep your exact existing +45 business number—no porting or new SIM required. During onboarding we connect standard conditional forwarding so calls only route to the AI when you are busy, unanswered, or after hours.',
    };
  }
  if (/toggle|turn off|disable|control|myself|answer myself/i.test(q)) {
    return {
      topic: 'ai_toggle_off',
      answer:
        'You stay 100% in control. Inside your private app you can flip the AI toggle off anytime you are free so calls ring straight to your phone, then switch it back on when you are on site or after 16:00.',
    };
  }
  if (/google business|gbp|before and after|photos|profile|rank|maps/i.test(q)) {
    return {
      topic: 'gbp_management',
      answer:
        `We also handle ${companyName}'s Google Business Profile upkeep for you. You just drop before-and-after job photos into your app, our team keeps your profile active, and finished jobs trigger the auto-copy Google review link.`,
    };
  }
  if (/setup|how long|technical|learn|complicated|onboard/i.test(q)) {
    return {
      topic: 'setup_time',
      answer:
        'You do not have to learn a complicated tool. Any change you want—hours, prices, or rules—you just tell your assistant in plain words like talking to a real person on your team, and our technicians monitor everything behind the scenes.',
    };
  }
  if (/photo|guess|accurate|margin|mistake|wrong price/i.test(q)) {
    return {
      topic: 'quote_accuracy',
      answer:
        'It never guesses a quote from a homeowner photo alone. You first speak your pricing rules into the app (confirming every number before it saves), and after a site inspection you simply speak, write, or snap a photo of your measurements for an itemized VAT quote to approve.',
    };
  }
  if (/skydo|invoice|pay|card|stripe|faktura/i.test(q)) {
    return {
      topic: 'billing_skydo',
      answer:
        'No credit card form or self-serve checkout needed. Once Gagan reviews and approves your setup, we send a straightforward B2B invoice with Skydo bank transfer details.',
    };
  }
  return null;
}

function getTurnPromptAndChips(
  turn: OwnerAssistantTurn,
  companyName: string,
  dossier: OwnerAssistantDossier,
): { text: string; chips: string[] } {
  switch (turn) {
    case 'opener':
      return {
        text: `Quick heads-up on the quoting part you just saw: even if a homeowner sends photos, our system won't guess an accurate quote from pictures alone — it needs your real pricing rules and site measurements first so your margins stay protected. Want to map how this would fit ${companyName} in 5 quick questions, or ask me anything first?`,
        chips: ['Map my setup (5 quick Qs)', 'How does voice pricing work?'],
      };
    case 'daytime_toggle':
      return {
        text: "Let's map your rules so it fits how you actually work. During the day, who picks up when the phone rings — and would you want the AI on full-time or only when you flip it ON?",
        chips: ['Just me — flip ON when busy', 'Me + crew — always ON', 'Office handles some'],
      };
    case 'after_hours':
      return {
        text: 'Next up is the 16:00 cutoff. When homeowners call or message after 16:00 or on weekends, what happens today?',
        chips: ['Voicemail after 16:00', 'I reply in evenings', 'Missed until morning'],
      };
    case 'visit_filter':
      return {
        text: "To save you from burning 40 minutes driving to dead-end inspections, what's the #1 reason a job isn't worth your drive so we can build your filter?",
        chips: ['Too small / low budget', 'Outside driving radius', 'Wrong job type'],
      };
    case 'quote_volume':
      return {
        text: 'Roughly how many hours a week are you losing to evening quotes or callbacks — and after a site visit, would you rather send measurements by voice note in the van or a photo of your notes?',
        chips: ['2–4 hrs/wk · voice note', '5–8 hrs/wk · photo of notes', '10+ hrs/wk · mix of both'],
      };
    case 'job_value_reviews':
      return {
        text: `Just to sanity-check if this pays for itself for ${companyName}: what's a typical residential job worth to you, and how are you collecting Google reviews right now?`,
        chips: ['15k–35k DKK · rarely ask', '35k–80k DKK · rarely ask', '80k+ DKK · manual links'],
      };
    case 'pricing_offer': {
      const hoursClause = dossier.adminHoursPerWeek
        ? `saving ${dossier.adminHoursPerWeek} of admin`
        : 'cutting out evening admin';
      const jobClause = dossier.typicalJobValue
        ? `catching just one extra ${dossier.typicalJobValue} job every couple of months`
        : 'catching just one extra residential job every couple of months';
      return {
        text: `Here is your setup mapped for ${companyName}: private phone app with AI Toggle, 24/7 post-16:00 Danish receptionist + visit filter, post-inspection voice/photo VAT quoting, and hands-off Google Business Profile + auto-copy reviews. Even conservatively — ${hoursClause} and ${jobClause} — the standard setup is ${OFFER_FULL_MONTHLY_EUR} EUR/month (${STANDARD_PRICE_DKK.toLocaleString('en-US')} DKK; billed via B2B invoice + Skydo transfer after Gagan's approval). Does that work for you?`,
        chips: ['Looks good — send to Gagan', 'Budget feels a bit tight', 'Can we start smaller?'],
      };
    }
    case 'contact_capture':
      return {
        text: `Great — I'll save this summary at ${dossier.proposedPriceDkk.toLocaleString('en-US')} DKK/month for Gagan's review queue so he can glance over and approve it. How should he send your approval and invoice details?`,
        chips: ['SMS is fastest', 'Email is best', 'Quick 5-min call first'],
      };
    case 'submitted':
      return {
        text: `Saved — your ${companyName} setup summary at ${dossier.proposedPriceDkk.toLocaleString('en-US')} DKK/month is in Gagan's agency review queue. Feel free to ask any other question anytime.`,
        chips: [],
      };
  }
}

export function advanceOwnerAssistant(
  currentTurn: OwnerAssistantTurn,
  userMessage: string,
  companyName: string,
  prevDossier: OwnerAssistantDossier,
): AssistantReply {
  const input = userMessage.trim();
  const dossier: OwnerAssistantDossier = {
    ...prevDossier,
    objectionsRaised: [...prevDossier.objectionsRaised],
  };

  // Global interrupt-and-resume check ONLY for genuine questions (never hijacking normal answers)
  if (currentTurn !== 'contact_capture' && currentTurn !== 'submitted' && isExplicitQuestion(input)) {
    const isExplicitStart = /map my setup|start|yes|sure|ok|let'?s go|sounds good/i.test(input);
    if (!isExplicitStart) {
      const faq = matchInterruptFaq(input, companyName);
      if (faq) {
        if (!dossier.objectionsRaised.includes(faq.topic)) {
          dossier.objectionsRaised.push(faq.topic);
        }
        const resumeTurn: OwnerAssistantTurn =
          currentTurn === 'opener' ? 'daytime_toggle' : currentTurn;
        const resume = getTurnPromptAndChips(resumeTurn, companyName, dossier);
        return {
          nextTurn: resumeTurn,
          text: `${faq.answer} ${resume.text}`,
          chips: resume.chips,
          dossier,
          faqAnswered: faq.topic,
        };
      }
    }
  }

  switch (currentTurn) {
    case 'opener': {
      const next = getTurnPromptAndChips('daytime_toggle', companyName, dossier);
      return { nextTurn: 'daytime_toggle', text: next.text, chips: next.chips, dossier };
    }

    case 'daytime_toggle': {
      dossier.daytimeHandling = input;
      const bridge = /flip|busy|just me/i.test(input)
        ? 'Perfect — we put the AI Toggle ON/OFF front and center in your phone app so calls route straight to you whenever you are free.'
        : 'Got it — your 24/7 Danish receptionist handles site-hour overflow while keeping the AI Toggle one tap away whenever you want calls direct.';
      const next = getTurnPromptAndChips('after_hours', companyName, dossier);
      return { nextTurn: 'after_hours', text: `${bridge} ${next.text}`, chips: next.chips, dossier };
    }

    case 'after_hours': {
      dossier.afterHoursHandling = input;
      const bridge =
        'We set it to switch on automatically at 16:00 so evening callers get an instant Danish response and land neatly in your morning pipeline.';
      const next = getTurnPromptAndChips('visit_filter', companyName, dossier);
      return { nextTurn: 'visit_filter', text: `${bridge} ${next.text}`, chips: next.chips, dossier };
    }

    case 'visit_filter': {
      dossier.visitFilterRule = input;
      const bridge =
        'Locked in — we program that exact rule into instant qualification so unsuitable jobs are filtered politely before you ever get in the van.';
      const next = getTurnPromptAndChips('quote_volume', companyName, dossier);
      return { nextTurn: 'quote_volume', text: `${bridge} ${next.text}`, chips: next.chips, dossier };
    }

    case 'quote_volume': {
      dossier.quoteVolumeAndInput = input;
      const hoursMatch = input.match(/(\d+\s*[–-]\s*\d+\s*hrs\/wk|\d+\+?\s*hrs?\/?w?k?)/i);
      dossier.adminHoursPerWeek = hoursMatch ? hoursMatch[0] : null;
      const bridge =
        'That drops straight into your private app — update pricing rules by voice (always confirmed before saving) and turn site notes into a Danish-VAT quote in minutes.';
      const next = getTurnPromptAndChips('job_value_reviews', companyName, dossier);
      return { nextTurn: 'job_value_reviews', text: `${bridge} ${next.text}`, chips: next.chips, dossier };
    }

    case 'job_value_reviews': {
      const valueMatch = input.match(/(\d+k\s*[–-]\s*\d+k\s*dkk|\d+k\+?\s*dkk)/i);
      dossier.typicalJobValue = valueMatch ? valueMatch[0] : null;
      dossier.reviewWorkflow = input;
      const next = getTurnPromptAndChips('pricing_offer', companyName, dossier);
      return { nextTurn: 'pricing_offer', text: next.text, chips: next.chips, dossier };
    }

    case 'pricing_offer': {
      const lower = input.toLowerCase();
      if (/^request a call$/i.test(input)) {
        dossier.requestCall = true;
        return { nextTurn: 'contact_capture', text: "Leave your preferred contact details and I'll save a request for Gagan to call you. This does not commit you to a purchase.", chips: [], dossier, readyToSubmit: true };
      }
      if (/\b(no|not interested|not now|no thanks|nej|not ready)\b/i.test(lower)) {
        return { nextTurn: 'pricing_offer', text: "No problem. We can leave it here, or I can answer a question if you prefer.", chips: ['I have a question', 'Looks good — send to Gagan'], dossier };
      }
      if (/\b(call|speak|talk|ring|phone|opkald|ringe)\b/i.test(lower)) {
        return { nextTurn: 'pricing_offer', text: "Of course. If you'd like Gagan to contact you, select the option below and leave your details. Nothing is approved until you decide.", chips: ['Request a call', 'Not now'], dossier };
      }
      // Only numbers with a currency are money. Bare counts ("3-4 timer",
      // "140 m²") are not lowballs, and the canonical offer amounts never are.
      const dkkAmounts = [...lower.matchAll(/(\d{1,3}(?:[.,]\d{3})+|\d+)\s*(?:kr\b|kroner\b|dkk\b)/g)]
        .map((match) => Number(match[1].replace(/[.,]/g, '')));
      const eurAmounts = [...lower.matchAll(/(?:€|eur\b)\s*(\d{1,3}(?:[.,]\d{3})*|\d+)|(\d{1,3}(?:[.,]\d{3})*|\d+)\s*(?:€|eur\b)/g)]
        .map((match) => Number(String(match[1] ?? match[2]).replace(/[.,]/g, '')));
      const approvedAmounts = [OFFER_FULL_MONTHLY_DKK, OFFER_PREPAID_3M_DKK, OFFER_RECEPTIONIST_ONLY_DKK];
      const isBelowFloor = (dkk: number) =>
        dkk > 0 && dkk < HARD_FLOOR_PRICE_DKK && !approvedAmounts.includes(dkk);
      const asksBelowFloor = dkkAmounts.some(isBelowFloor)
        || eurAmounts.some((eur) => isBelowFloor(Math.round(eur * EUR_TO_DKK)));
      const wantsLowerPrice =
        /tight|expensive|too much|discount|cheaper|lower|negotiate|smaller|budget/i.test(lower);
      const isAcceptance =
        /\b(yes|approve|submit|looks good|deal|go ahead|accept|sounds good|move forward|ok|keep full)\b/i.test(
          lower,
        ) && !wantsLowerPrice && !asksBelowFloor;

      if (isAcceptance) {
        const next = getTurnPromptAndChips('contact_capture', companyName, dossier);
        return {
          nextTurn: 'contact_capture',
          text: next.text,
          chips: next.chips,
          dossier,
          readyToSubmit: true,
        };
      }

      if (asksBelowFloor) {
        dossier.negotiationAttempts += 1;
        dossier.proposedPriceDkk = HARD_FLOOR_PRICE_DKK;
        dossier.negotiated = true;
        return {
          nextTurn: 'pricing_offer',
          text: `${HARD_FLOOR_PRICE_DKK.toLocaleString('en-US')} DKK/month is the lowest we can run a custom setup at. I can submit ${HARD_FLOOR_PRICE_DKK.toLocaleString('en-US')} DKK/month as a starter-rate approval for Gagan to review — want me to save that for him?`,
          chips: [`Yes — submit ${HARD_FLOOR_PRICE_DKK.toLocaleString('en-US')} DKK/mo to Gagan`, 'Ask a question first'],
          dossier,
        };
      }

      if (wantsLowerPrice && dossier.negotiationAttempts === 0) {
        dossier.negotiationAttempts = 1;
        return {
          nextTurn: 'pricing_offer',
          text: `Fair enough — is it the ${STANDARD_PRICE_DKK.toLocaleString('en-US')} DKK monthly budget that feels tight right now, or are there parts of the setup you'd rather leave out to start?`,
          chips: ['Monthly budget feels tight', `Keep full setup at ${STANDARD_PRICE_DKK.toLocaleString('en-US')} DKK`],
          dossier,
        };
      }

      if (wantsLowerPrice && dossier.negotiationAttempts >= 1) {
        dossier.negotiationAttempts += 1;
        dossier.proposedPriceDkk = HARD_FLOOR_PRICE_DKK;
        dossier.negotiated = true;
        return {
          nextTurn: 'pricing_offer',
          text: `Got it. I can put this forward at ${HARD_FLOOR_PRICE_DKK.toLocaleString('en-US')} DKK/month as a starter setup for Gagan to review and approve so you can get live without stretching the budget. If Gagan approves ${HARD_FLOOR_PRICE_DKK.toLocaleString('en-US')} DKK/month, are you good to move forward?`,
          chips: [`Yes — submit ${HARD_FLOOR_PRICE_DKK.toLocaleString('en-US')} DKK/mo to Gagan`, 'I need a quick 5-min call first'],
          dossier,
        };
      }

      return {
        nextTurn: 'pricing_offer',
        text: "Would you like to send this for review, ask a question, or leave it for now?",
        chips: ['Looks good — send to Gagan', 'I have a question', 'Not now'],
        dossier,
      };
    }

    case 'contact_capture':
      return {
        nextTurn: 'contact_capture',
        text: 'Enter your preferred phone number or email below and tap Save for Gagan so I can store your setup dossier right away.',
        chips: [],
        dossier,
        readyToSubmit: true,
      };

    case 'submitted': {
      const faq = matchInterruptFaq(input, companyName);
      return {
        nextTurn: 'submitted',
        text:
          faq?.answer ??
          `Your ${companyName} dossier at ${dossier.proposedPriceDkk.toLocaleString('en-US')} DKK/month is saved in Gagan's agency review queue.`,
        chips: [],
        dossier,
      };
    }
  }
}

export function enforcePricingFloor(priceDkk: number): number {
  const rounded = Math.round(priceDkk);
  if (!Number.isFinite(rounded) || rounded < HARD_FLOOR_PRICE_DKK) {
    throw new Error(`Price ${priceDkk} is below the ${HARD_FLOOR_PRICE_DKK} DKK hard floor`);
  }
  return rounded;
}
