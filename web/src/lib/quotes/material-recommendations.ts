export type MaterialTier = 'budget' | 'standard' | 'premium';

export interface PublicMaterialRecommendation {
  tier: MaterialTier;
  tierLabelDa: string;
  tierLabelEn: string;
  recommended?: boolean;
  brandsAndSpecsDa: string;
  brandsAndSpecsEn: string;
  bestForDa: string;
  bestForEn: string;
  lifespanNoteDa: string;
  lifespanNoteEn: string;
  relativePriceNoteDa: string;
  relativePriceNoteEn: string;
}

export interface ContractorMaterialRecommendation extends PublicMaterialRecommendation {
  contractorTipDa: string;
  contractorTipEn: string;
}

interface TradeMaterialProfile {
  match: RegExp;
  tiers: [
    ContractorMaterialRecommendation,
    ContractorMaterialRecommendation,
    ContractorMaterialRecommendation,
  ];
}

const TRADE_MATERIAL_PROFILES: ReadonlyArray<TradeMaterialProfile> = [
  {
    match: /(?:badeværelse|vådrum|flis|bathroom|wetroom|bath)/i,
    tiers: [
      {
        tier: 'budget',
        tierLabelDa: 'Basis',
        tierLabelEn: 'Budget',
        brandsAndSpecsDa: 'Standard 30×60 cm keramikfliser, Ifö Spira toilet, Grohe Start armaturer og godkendt Lip/Alfix vådrumsmembran.',
        brandsAndSpecsEn: 'Standard 30×60 cm ceramic tiles, Ifö Spira toilet, Grohe Start fixtures, and approved Lip/Alfix wetroom membrane.',
        bestForDa: 'Udlejningsbolig, gæstetoilet eller stramt budget med fokus på fuld lovlig vådrumssikring.',
        bestForEn: 'Rental property, guest bath, or tight budget while keeping full Danish wetroom compliance.',
        lifespanNoteDa: '15–20 års holdbarhed med nem vedligeholdelse.',
        lifespanNoteEn: '15–20 year lifespan with easy maintenance.',
        relativePriceNoteDa: 'Ca. -10 til -15 % lavere materialepris end standard.',
        relativePriceNoteEn: 'Approx. 10–15% lower material cost than standard.',
        contractorTipDa: 'Brug altid MK-godkendt vådrumssystem (Lip/Alfix/Mira) — spar aldrig på membranen.',
        contractorTipEn: 'Always keep MK-approved wetroom membrane (Lip/Alfix/Mira); never cut corners on waterproofing.',
      },
      {
        tier: 'standard',
        tierLabelDa: 'Standard (Anbefalet)',
        tierLabelEn: 'Standard (Recommended)',
        recommended: true,
        brandsAndSpecsDa: '60×60 cm gennemfarvede porcelænsfliser, Geberit indbygningscisterne, Hansgrohe armaturer, Unidrain linjeafløb og Alfix/Lip vådrumssystem.',
        brandsAndSpecsEn: '60×60 cm porcelain tiles, Geberit concealed cistern, Hansgrohe mixers, Unidrain linear drain, and Alfix/Lip wetroom system.',
        bestForDa: 'De fleste danske helårsboliger — stærk balance mellem udseende, gensalgsværdi og holdbarhed.',
        bestForEn: 'Most Danish homes — best balance of clean look, resale value, and long-term reliability.',
        lifespanNoteDa: '20–30+ års holdbarhed og reservedele nemt tilgængelige i Danmark.',
        lifespanNoteEn: '20–30+ year lifespan with spare parts readily available in Denmark.',
        relativePriceNoteDa: 'Basisniveauet i det viste prisspænd.',
        relativePriceNoteEn: 'Baseline used in the indicated price range.',
        contractorTipDa: 'Nemmeste pakke at skaffe hurtigt hos AO/Lemvigh-Müller/Stark med minimal reklamationsrisiko.',
        contractorTipEn: 'Easiest kit to source quickly from AO/Lemvigh-Müller/Stark with minimal callback risk.',
      },
      {
        tier: 'premium',
        tierLabelDa: 'Premium',
        tierLabelEn: 'Premium',
        brandsAndSpecsDa: 'Storformat italienske fliser (60×120+), Vola eller Dornbracht armaturer, specialtilpasset snedkermøbel, gulvvarme-styring og epoxyfuge.',
        brandsAndSpecsEn: 'Large-format Italian tiles (60×120+), Vola or Dornbracht fixtures, custom vanity, smart floor-heating control, and epoxy grout.',
        bestForDa: 'Arkitekttegnede hjem og renoveringer, hvor finish og detaljer er førsteprioritet.',
        bestForEn: 'Design-led homes where architectural finish and tactile details come first.',
        lifespanNoteDa: '30+ års levetid; kræver typisk længere leveringstid (2–5 uger).',
        lifespanNoteEn: '30+ year lifespan; typically requires 2–5 weeks extra lead time.',
        relativePriceNoteDa: 'Ca. +20 til +40 % højere materiale- og montagetid.',
        relativePriceNoteEn: 'Approx. +20–40% higher material and installation time.',
        contractorTipDa: 'Husk ekstra skæretid til storformatfliser og bestil Vola/specialmøbler før nedrivning starter.',
        contractorTipEn: 'Factor extra cutting time for large-format tiles and order Vola/custom millwork before demo.',
      },
    ],
  },
  {
    match: /(?:vvs|rør|varme|varmepumpe|fjernvarme|kedel|plumb|pipe|boiler|heat)/i,
    tiers: [
      {
        tier: 'budget',
        tierLabelDa: 'Basis',
        tierLabelEn: 'Budget',
        brandsAndSpecsDa: 'Standard PEX/kobber-fittings, Grohe/Oras basisarmaturer og enkel styring.',
        brandsAndSpecsEn: 'Standard PEX/copper fittings, Grohe/Oras base fixtures, and simple controls.',
        bestForDa: 'Hurtig udskiftning, mindre reparationer eller bryggers/kælder.',
        bestForEn: 'Fast replacements, utility rooms, or straightforward repairs.',
        lifespanNoteDa: '10–15 års forventet driftstid.',
        lifespanNoteEn: '10–15 year expected service life.',
        relativePriceNoteDa: 'Laveste startpris.',
        relativePriceNoteEn: 'Lowest upfront cost.',
        contractorTipDa: 'Kontrollér altid VA-godkendelse på alle drikkevandsdele i Danmark.',
        contractorTipEn: 'Always verify Danish VA approval on potable water components.',
      },
      {
        tier: 'standard',
        tierLabelDa: 'Standard (Anbefalet)',
        tierLabelEn: 'Standard (Recommended)',
        recommended: true,
        brandsAndSpecsDa: 'VA-godkendte Uponor/Wavin rør, Danfoss ventiler/termostater, Grundfos cirkulationspumpe og Hansgrohe/Grohe mellemklasse.',
        brandsAndSpecsEn: 'VA-approved Uponor/Wavin piping, Danfoss valves/thermostats, Grundfos circulator pump, and mid-tier Hansgrohe/Grohe.',
        bestForDa: 'Høj driftssikkerhed, lavt energiforbrug og fuld adgang til danske reservedele.',
        bestForEn: 'High reliability, low energy consumption, and easy Danish spare-parts availability.',
        lifespanNoteDa: '15–25 års driftssikker levetid.',
        lifespanNoteEn: '15–25 year reliable operating life.',
        relativePriceNoteDa: 'Basisniveauet i det viste prisspænd.',
        relativePriceNoteEn: 'Baseline used in the indicated price range.',
        contractorTipDa: 'Grundfos + Danfoss sparer kunden strøm/varme og er det nemmeste at servicere fremover.',
        contractorTipEn: 'Grundfos + Danfoss saves energy for the homeowner and is easiest to service long-term.',
      },
      {
        tier: 'premium',
        tierLabelDa: 'Premium',
        tierLabelEn: 'Premium',
        brandsAndSpecsDa: 'Danfoss Ally / smart zonestyring, Quooker kogende vandhane, Bosch/Vaillant topmodel varmepumpe og støjsvage rørsystemer.',
        brandsAndSpecsEn: 'Danfoss Ally smart zoning, Quooker boiling-water tap, top-tier Bosch/Vaillant heat pump, and acoustic piping.',
        bestForDa: 'Maksimal komfort, laveste varmeregning og app-styring af hele boligen.',
        bestForEn: 'Maximum comfort, lowest heating bills, and whole-home smart control.',
        lifespanNoteDa: '20–25+ år med højeste energieffektivitet (A+++).',
        lifespanNoteEn: '20–25+ years with top A+++ energy efficiency.',
        relativePriceNoteDa: 'Ca. +20 til +35 % over standard.',
        relativePriceNoteEn: 'Approx. +20–35% above standard.',
        contractorTipDa: 'Gode upsell-argumenter: lavere el-/varmeregning og støjsvag drift.',
        contractorTipEn: 'Strong upsell points: lower utility bills and quieter operation.',
      },
    ],
  },
  {
    match: /(?:mal|maling|spartel|væg|facade|paint|plaster|wall)/i,
    tiers: [
      {
        tier: 'budget',
        tierLabelDa: 'Basis',
        tierLabelEn: 'Budget',
        brandsAndSpecsDa: 'Standard glans 5–10 vægmaling (f.eks. Beck & Jørgensen / Flügger basis) med pletspartling.',
        brandsAndSpecsEn: 'Standard sheen 5–10 wall paint (e.g. Beck & Jørgensen / Flügger base) with spot filling.',
        bestForDa: 'Fraflytning, hurtig opfriskning eller sekundære rum.',
        bestForEn: 'Move-out refresh or secondary rooms.',
        lifespanNoteDa: '4–6 år før genopfriskning.',
        lifespanNoteEn: '4–6 years before refresh.',
        relativePriceNoteDa: 'Ca. -10 til -15 % lavere end standard.',
        relativePriceNoteEn: 'Approx. 10–15% below standard.',
        contractorTipDa: 'Husk at aftale skriftligt at fuldspartling/filt ikke er inkluderet i basis.',
        contractorTipEn: 'Clarify in writing that full skimming/fiberglass felt is excluded in budget tier.',
      },
      {
        tier: 'standard',
        tierLabelDa: 'Standard (Anbefalet)',
        tierLabelEn: 'Standard (Recommended)',
        recommended: true,
        brandsAndSpecsDa: 'Flügger Flutex Pro eller Jotun Lady (svanemærket), vaskbar glans 5/10, inkl. grundig slibning og 2× dækkende lag.',
        brandsAndSpecsEn: 'Flügger Flutex Pro or Jotun Lady (Nordic Swan ecolabel), washable sheen 5/10, with prep sanding and 2 full coats.',
        bestForDa: 'Stuer, børneværelser og køkken-alrum hvor vægge skal kunne tørres af uden skjolder.',
        bestForEn: 'Living rooms, kids rooms, and kitchens where walls need to wipe clean without marks.',
        lifespanNoteDa: '8–10+ år med flot, ensartet overflade.',
        lifespanNoteEn: '8–10+ years with a smooth, uniform finish.',
        relativePriceNoteDa: 'Basisniveauet i det viste prisspænd.',
        relativePriceNoteEn: 'Baseline used in the indicated price range.',
        contractorTipDa: 'Svanemærket maling uden stærk lugt er et stort plus for danske børnefamilier.',
        contractorTipEn: 'Nordic Swan low-VOC paint is a big selling point for Danish families.',
      },
      {
        tier: 'premium',
        tierLabelDa: 'Premium',
        tierLabelEn: 'Premium',
        brandsAndSpecsDa: 'Fuldspartling + forankringsgrunder + opsætning af glasfilt og 2× Jotun Lady Pure Color / Flügger Dekso ultra-mat og ekstremt slidstærk.',
        brandsAndSpecsEn: 'Full skim coat + primer + fiberglass felt + 2× Jotun Lady Pure Color / Flügger Dekso ultra-matte high-durability finish.',
        bestForDa: 'Ældre vægge, dybe farver og maksimal slidstyrke med helt glat arkitektfinish.',
        bestForEn: 'Older walls, deep colors, and ultra-smooth architectural durability.',
        lifespanNoteDa: '12+ år; modstår ridser og afvaskning i travle rum.',
        lifespanNoteEn: '12+ years; resists scuffs and scrubbing in high-traffic rooms.',
        relativePriceNoteDa: 'Ca. +25 til +40 % pga. fuldspartling, filt og toplak.',
        relativePriceNoteEn: 'Approx. +25–40% due to skim coating, felt, and premium topcoat.',
        contractorTipDa: 'Vis kunden forskellen på lysindfald med fuldspartlet filt vs. malet savsmuldstapet.',
        contractorTipEn: 'Explain how raking daylight looks on skimmed felt vs. painted woodchip wallpaper.',
      },
    ],
  },
  {
    match: /(?:tag|roof|kvist|tagpap|tegl|undertag)/i,
    tiers: [
      {
        tier: 'budget',
        tierLabelDa: 'Basis',
        tierLabelEn: 'Budget',
        brandsAndSpecsDa: 'Betontagsten (f.eks. B&C / Monier) eller 1-lags/standard tagpap med godkendt undertag.',
        brandsAndSpecsEn: 'Concrete roof tiles (e.g. Monier) or standard roofing felt with approved underlay.',
        bestForDa: 'Solid, prisvenlig tagløsning til standard parcelhus.',
        bestForEn: 'Solid, cost-effective roof solution for standard detached homes.',
        lifespanNoteDa: '30–40 års forventet levetid.',
        lifespanNoteEn: '30–40 year expected lifespan.',
        relativePriceNoteDa: 'Ca. -10 til -20 % under tegl.',
        relativePriceNoteEn: 'Approx. 10–20% below clay tiles.',
        contractorTipDa: 'Husk altid at tjekke byggeår for asbest/eternit (før 1990 kræver autoriseret asbestfirma).',
        contractorTipEn: 'Always check building year for pre-1990 asbestos/eternit (requires authorized contractor in Denmark).',
      },
      {
        tier: 'standard',
        tierLabelDa: 'Standard (Anbefalet)',
        tierLabelEn: 'Standard (Recommended)',
        recommended: true,
        brandsAndSpecsDa: 'Dansk/tysk vingetegl (f.eks. Monier/Wienerberger) eller 2-lags SBS tagpap (Icopal/Phønix) + fast undertag og Rockwool efterisolering.',
        brandsAndSpecsEn: 'Clay tiles (Monier/Wienerberger) or 2-layer SBS bitumen felt (Icopal/Phønix) + rigid underlay and Rockwool insulation upgrade.',
        bestForDa: 'Lang levetid i dansk blæst og regn samt stærk energiforbedring.',
        bestForEn: 'Long lifespan in Danish wind/rain plus strong insulation upgrade.',
        lifespanNoteDa: '40–60+ års levetid.',
        lifespanNoteEn: '40–60+ year lifespan.',
        relativePriceNoteDa: 'Basisniveauet i det viste prisspænd.',
        relativePriceNoteEn: 'Baseline used in the indicated price range.',
        contractorTipDa: 'Kombinér gerne tagskifte med 300 mm loftisolering (BR18-krav ved rentabilitet).',
        contractorTipEn: 'Pair reroofing with 300 mm attic insulation where required/cost-effective under BR18.',
      },
      {
        tier: 'premium',
        tierLabelDa: 'Premium',
        tierLabelEn: 'Premium',
        brandsAndSpecsDa: 'Glaseret/engoberet tegl eller naturskifer, zinktagrender/inddækninger (Rheinzink), Velux ovenlys og fuld klimaskærms-isolering.',
        brandsAndSpecsEn: 'Glazed/engobed clay tiles or natural slate, Rheinzink gutters/flashings, Velux skylights, and full envelope insulation.',
        bestForDa: 'Patriciervillaer, kystnære boliger og maksimal arkitektonisk holdbarhed.',
        bestForEn: 'Classic villas, coastal homes, and maximum architectural longevity.',
        lifespanNoteDa: '60–80+ års levetid med minimal vedligeholdelse.',
        lifespanNoteEn: '60–80+ year lifespan with minimal upkeep.',
        relativePriceNoteDa: 'Ca. +25 til +45 % over standard.',
        relativePriceNoteEn: 'Approx. +25–45% above standard.',
        contractorTipDa: 'Zinkinddækninger holder markant bedre i dansk kystklima end standard stål.',
        contractorTipEn: 'Zinc flashings last far longer than painted steel in Danish coastal climates.',
      },
    ],
  },
  {
    match: /(?:køkken|gulv|tømrer|snedker|træ|terrasse|vindue|kitchen|floor|carpenter|wood|window)/i,
    tiers: [
      {
        tier: 'budget',
        tierLabelDa: 'Basis',
        tierLabelEn: 'Budget',
        brandsAndSpecsDa: 'Slidstærkt laminat-/klikgulv eller standard modul-elementer (f.eks. IKEA/HTH basis) med laminatbordplade.',
        brandsAndSpecsEn: 'Durable click laminate flooring or modular units (IKEA/HTH base) with laminate countertop.',
        bestForDa: 'Hurtig opgradering med pænt resultat og lav materialeregning.',
        bestForEn: 'Fast upgrade with a clean finish and low material spend.',
        lifespanNoteDa: '10–15 års normal brug.',
        lifespanNoteEn: '10–15 years of normal use.',
        relativePriceNoteDa: 'Ca. -15 % under standard.',
        relativePriceNoteEn: 'Approx. 15% below standard.',
        contractorTipDa: 'Aftal tydeligt hvem der leverer og bærer elementer ind, så montagetiden holder.',
        contractorTipEn: 'Clarify delivery & carry-in responsibility up front so labor hours stay accurate.',
      },
      {
        tier: 'standard',
        tierLabelDa: 'Standard (Anbefalet)',
        tierLabelEn: 'Standard (Recommended)',
        recommended: true,
        brandsAndSpecsDa: 'Lamelparket i eg (f.eks. Tarkett/Kährs/Junckers), dansk mellemkøkken (HTH/Svane/Kvik) med komposit- eller massiv træbordplade, eller Rationel/Velfac 3-lags vinduer.',
        brandsAndSpecsEn: 'Engineered oak flooring (Tarkett/Kährs/Junckers), Danish mid-tier kitchen (HTH/Svane/Kvik) with composite/solid wood top, or Rationel/Velfac triple-glazed windows.',
        bestForDa: 'Høj daglig slidstyrke, tidløst nordisk look og god værdiforøgelse på boligen.',
        bestForEn: 'High daily durability, timeless Nordic look, and strong home value boost.',
        lifespanNoteDa: '20–30+ år (trægulve kan slibes 2–3 gange).',
        lifespanNoteEn: '20–30+ years (oak floors can be resanded 2–3 times).',
        relativePriceNoteDa: 'Basisniveauet i det viste prisspænd.',
        relativePriceNoteEn: 'Baseline used in the indicated price range.',
        contractorTipDa: 'Rationel/Velfac og Tarkett/Junckers har høj kundetillid i Danmark og stabile leverancer.',
        contractorTipEn: 'Rationel/Velfac and Tarkett/Junckers carry high Danish trust and reliable supply.',
      },
      {
        tier: 'premium',
        tierLabelDa: 'Premium',
        tierLabelEn: 'Premium',
        brandsAndSpecsDa: 'Massivt sildebensparket i eg, snedkerkøkken med natursten/Dekton bordplade, skjulte greb og specialtilpassede lister.',
        brandsAndSpecsEn: 'Solid oak herringbone parquet, bespoke joinery kitchen with natural stone/Dekton countertop, and custom trim.',
        bestForDa: 'Skræddersyet finish og langvarig arkitektkvalitet.',
        bestForEn: 'Bespoke architectural finish built to last decades.',
        lifespanNoteDa: '35–50+ års levetid.',
        lifespanNoteEn: '35–50+ year lifespan.',
        relativePriceNoteDa: 'Ca. +25 til +45 % over standard.',
        relativePriceNoteEn: 'Approx. +25–45% above standard.',
        contractorTipDa: 'Husk akklimatisering af massivt trægulv (min. 48–72 timer i rummet) i tidsplanen.',
        contractorTipEn: 'Build 48–72h wood acclimatization into the calendar days for solid parquet.',
      },
    ],
  },
  {
    match: /(?:el|elektriker|tavle|ladeboks|stikkontakt|belysning|electric|panel|charger)/i,
    tiers: [
      {
        tier: 'budget',
        tierLabelDa: 'Basis',
        tierLabelEn: 'Budget',
        brandsAndSpecsDa: 'Standard LK Fuga kontakter i hvid, godkendt HPFI/gruppeafbrydere (Schneider/ABB) og basis LED-spots.',
        brandsAndSpecsEn: 'Standard white LK Fuga switches, certified RCD/breakers (Schneider/ABB), and basic LED downlights.',
        bestForDa: 'Sikker, lovlig el-installation til lavest mulige materialepris.',
        bestForEn: 'Safe, code-compliant electrical work at the lowest material spend.',
        lifespanNoteDa: '15–20+ år.',
        lifespanNoteEn: '15–20+ years.',
        relativePriceNoteDa: 'Ca. -10 % under standard.',
        relativePriceNoteEn: 'Approx. 10% below standard.',
        contractorTipDa: 'LK Fuga er dansk standard og sparer tid i eksisterende dåser.',
        contractorTipEn: 'LK Fuga is Danish standard and saves labor in existing wall boxes.',
      },
      {
        tier: 'standard',
        tierLabelDa: 'Standard (Anbefalet)',
        tierLabelEn: 'Standard (Recommended)',
        recommended: true,
        brandsAndSpecsDa: 'LK Fuga Air/Soft rammer, Schneider/Hager eltavle med overspændingsbeskyttelse og dæmpbare kvalitets-LED spots (SG Armaturen / Nordlux Pro).',
        brandsAndSpecsEn: 'LK Fuga Air/Soft frames, Schneider/Hager breaker panel with surge protection, and dimmable SG Armaturen / Nordlux Pro LEDs.',
        bestForDa: 'Moderne dansk boligstandard med god lyskvalitet og høj sikkerhed.',
        bestForEn: 'Modern Danish residential standard with great light quality and surge safety.',
        lifespanNoteDa: '20–25+ år.',
        lifespanNoteEn: '20–25+ years.',
        relativePriceNoteDa: 'Basisniveauet i det viste prisspænd.',
        relativePriceNoteEn: 'Baseline used in the indicated price range.',
        contractorTipDa: 'Overspændingsbeskyttelse i ny tavle er et nemt sikkerhedsargument over for kunden.',
        contractorTipEn: 'Surge protection in a new panel is an easy, high-trust safety upgrade.',
      },
      {
        tier: 'premium',
        tierLabelDa: 'Premium',
        tierLabelEn: 'Premium',
        brandsAndSpecsDa: 'LK Wiser / Zigbee smart-home styring, indbygget ladeboks med lastbalancering (Easee/Zaptec) og arkitektonisk belysning.',
        brandsAndSpecsEn: 'LK Wiser / Zigbee smart-home controls, load-balanced EV charger (Easee/Zaptec), and architectural lighting.',
        bestForDa: 'Fuld app-/scenestyring, elbil-parat bolig og energiovervågning.',
        bestForEn: 'Full app/scene lighting control, EV-ready home, and energy monitoring.',
        lifespanNoteDa: '20+ år med fremtidssikret styring.',
        lifespanNoteEn: '20+ years with future-ready smart control.',
        relativePriceNoteDa: 'Ca. +20 til +35 % over standard.',
        relativePriceNoteEn: 'Approx. +20–35% above standard.',
        contractorTipDa: 'Zaptec/Easee med lastbalancering undgår dyr opgradering af hovedsikring.',
        contractorTipEn: 'Dynamic load balancing often avoids an expensive utility main-fuse upgrade.',
      },
    ],
  },
];

const FALLBACK_TIERS: [
  ContractorMaterialRecommendation,
  ContractorMaterialRecommendation,
  ContractorMaterialRecommendation,
] = [
  {
    tier: 'budget',
    tierLabelDa: 'Basis',
    tierLabelEn: 'Budget',
    brandsAndSpecsDa: 'Gennemtestede standardmaterialer fra danske byggemarkeder/grossister med fokus på funktion og pris.',
    brandsAndSpecsEn: 'Proven standard materials from Danish trade suppliers focused on function and budget.',
    bestForDa: 'Mindre opgaver, udlejning eller stramt budget.',
    bestForEn: 'Smaller projects, rentals, or tight budgets.',
    lifespanNoteDa: 'God daglig holdbarhed til prisen.',
    lifespanNoteEn: 'Solid everyday durability for the price.',
    relativePriceNoteDa: 'Ca. -10 til -15 % under standard.',
    relativePriceNoteEn: 'Approx. 10–15% below standard.',
    contractorTipDa: 'Brug stadig godkendte danske mærkevarer på skjulte dele for at undgå reklamationer.',
    contractorTipEn: 'Keep certified trade brands for concealed work to avoid callbacks.',
  },
  {
    tier: 'standard',
    tierLabelDa: 'Standard (Anbefalet)',
    tierLabelEn: 'Standard (Recommended)',
    recommended: true,
    brandsAndSpecsDa: 'Anerkendte danske håndværkermærker (Stark / XL-BYG / AO pro-sortiment) med dokumenteret kvalitet og garanti.',
    brandsAndSpecsEn: 'Recognized Danish trade-grade brands (Stark / XL-BYG / AO pro range) with documented quality and warranty.',
    bestForDa: 'Bedste balance mellem pris, levetid og flot finish i helårsboliger.',
    bestForEn: 'Best balance of price, longevity, and clean finish for family homes.',
    lifespanNoteDa: 'Lang levetid og nem adgang til reservedele i Danmark.',
    lifespanNoteEn: 'Long lifespan with easy spare-parts availability in Denmark.',
    relativePriceNoteDa: 'Basisniveauet i det viste prisspænd.',
    relativePriceNoteEn: 'Baseline used in the indicated price range.',
    contractorTipDa: 'Størstedelen af kunder vælger denne pakke — hurtig levering og færrest overraskelser.',
    contractorTipEn: 'Most homeowners pick this tier — fast supply and fewest surprises.',
  },
  {
    tier: 'premium',
    tierLabelDa: 'Premium',
    tierLabelEn: 'Premium',
    brandsAndSpecsDa: 'Design- og specialmaterialer med ekstra slidstyrke, arkitektfinish og forlænget leverandørgaranti.',
    brandsAndSpecsEn: 'Architectural and bespoke materials with extra durability, elevated finish, and extended warranty.',
    bestForDa: 'Boliger hvor udtryk, detaljer og maksimal levetid er vigtigst.',
    bestForEn: 'Homes where aesthetics, detail, and maximum lifespan come first.',
    lifespanNoteDa: 'Højeste levetid; beregn ekstra leveringstid på specialvarer.',
    lifespanNoteEn: 'Longest lifespan; allow extra lead time for special-order items.',
    relativePriceNoteDa: 'Ca. +20 til +35 % over standard.',
    relativePriceNoteEn: 'Approx. +20–35% above standard.',
    contractorTipDa: 'Bestil specialmaterialer først efter underskrevet skriftligt tilbud.',
    contractorTipEn: 'Order special-order materials only after signed written offer acceptance.',
  },
];

export function getContractorMaterialRecommendations(
  serviceOrTrade: string,
): ContractorMaterialRecommendation[] {
  const clean = serviceOrTrade.trim();
  const matched = TRADE_MATERIAL_PROFILES.find((profile) => profile.match.test(clean));
  return matched ? [...matched.tiers] : [...FALLBACK_TIERS];
}

/**
 * Returns public-safe material recommendations for homeowners (strips internal
 * contractor tips and never exposes COGS or margins).
 */
export function getPublicMaterialRecommendations(
  serviceOrTrade: string,
): PublicMaterialRecommendation[] {
  return getContractorMaterialRecommendations(serviceOrTrade).map((item) => ({
    tier: item.tier,
    tierLabelDa: item.tierLabelDa,
    tierLabelEn: item.tierLabelEn,
    ...(item.recommended ? { recommended: true } : {}),
    brandsAndSpecsDa: item.brandsAndSpecsDa,
    brandsAndSpecsEn: item.brandsAndSpecsEn,
    bestForDa: item.bestForDa,
    bestForEn: item.bestForEn,
    lifespanNoteDa: item.lifespanNoteDa,
    lifespanNoteEn: item.lifespanNoteEn,
    relativePriceNoteDa: item.relativePriceNoteDa,
    relativePriceNoteEn: item.relativePriceNoteEn,
  }));
}
