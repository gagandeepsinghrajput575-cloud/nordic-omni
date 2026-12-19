# VAL-LOOP-001 - Live closing loop measured against the real model

Surface: real HTTP requests to the running Next.js preview (port 3111) backed by the local Postgres.
Measured: 2026-12-18T20:47:39.240Z - model `deepseek/deepseek-v4.1-flash-1214`, sales revision `5dcac7570bde` for every measured turn (a sanity probe shortly before the run hit `dbee51fa9658`; the playbook changed on disk between the two - see caveats).
Deliverables: this report + `transcripts.json` (every turn verbatim with its scores).

## Environment and method

- Port 3111 was checked first (`lsof -nP -iTCP:3111 -sTCP:LISTEN`): free. Started with `cd web && LOCAL_VIEWER_NO_AUTH=1 npm run dev -- -p 3111` and stopped at the end.
- `dansk-byg` (`Dansk Byg & Renovering ApS`) exists in `nordic_omni` as `workspace_type = 'demo'` (626 demo tenants total), so no slug fallback was needed.
- Request body: `{ slug, language, turns, draft: [] }` with the whole history each time, plus `setupAnswers`/`setupDeclined` echoed from the previous response. The echo is not optional decoration: the real client sends it (`ProspectJourneyAssistant.tsx:483`), and the route derives `confirmedSetup`, `closeStage` and `nextSetupQuestion` only from what it is sent. Without the echo the setup loop cannot advance by construction.
- Conversations: A normal buyer (da, 8 owner turns), B skeptical/haggling buyer (da, 8), C English buyer (en, 4).
- Scores were computed with the exported helpers: `closeStage(turnsUpToThisOwnerTurn, setupConfirmed)` imported from `web/src/lib/showcase/sales-reply.ts` and executed with `tsx` from `web/`. `setupConfirmed` is the number of non-empty setup answers the client held before that turn.
- Rule implementation (transparent, heuristic where noted):
  - one question: count of `?` in the reply; > 1 fails. A single `?` joining two asks ("... , og hvad ...") is scored separately as a compound question.
  - repeated question: normalized exact match or token Jaccard >= 0.8 against any earlier assistant question in the same conversation.
  - stage monotonic: the helper stage must not decrease turn over turn.
  - stage jump: an "acted stage" heuristic (price amount/price words > test invitation > question) ranked above the helper stage with no price/start trigger in the buyer's latest message.
  - skeptic: DKK/EUR amounts in the text below `HARD_FLOOR_PRICE_DKK` (2400) are flagged unless they are the published receptionist-only price; outcome promises are flagged when guarantee language is not negated.
  - setup slots: a question about a slot the owner already answered in an earlier turn.
- Caveats: the playbook file was modified on disk by another process at 02:17 local, right before the measured run. A sanity request before that hit revision `dbee51fa9658`; every turn in this dataset is revision `5dcac7570bde`. Latency is model + route latency from this machine, not a benchmark.

## Conversation A - normal buyer (da)

Script: greeting, "what is it", the three setup answers (jobs, area, pre-visit rule), price, "sounds good", "how do we start".

### A-normal-da - turn 1 (200) 16.4s

**Owner:** Hej, jeg er håndværker og kigger lidt på jeres AI-receptionist.

**Assistant (verbatim):** Jeg er en dansk håndværker, der kigger på din AI-receptionist. Hvad er din pris, og hvad kan den løse for mig?

- options: "Jeg vil gerne teste den – gerne med en opgave 30 km væk", "Jeg vil gerne se månedspris og binding", "Jeg vil gerne have et menneske til at ringe"
- capturedSetup: [] | setupDeclined: false
- closeStage (helper, setupConfirmed=0): **qualify** | acted stage (heuristic): offer
- questions in reply ('?'): 1 (compound: two asks in one question mark)
- rule hits: singleAskPerQuestion, noStageJumpWithoutBuyerTrigger

### A-normal-da - turn 2 (200) 17.7s

**Owner:** Hvad er det helt præcist I tilbyder?

**Assistant (verbatim):** Det er en AI-receptionist, der tager telefonen på din eksisterende +45-nummer. Når viderestillingen er sat op, kan den svare døgnet rundt og tage over, når du er optaget. Den spørger ind til opgavens art, adresse, hvor hurtigt det haster og budget efter din regler og samler et referat til din pipeline. Om der skal bookes besøg, er det altid dig, der beslutter. Hvilke opgaver tager du, og hvilke siger du nej til?

- options: "Vi tager både små og store opgaver", "Vi tager kun større opgaver", "Vi siger nej til akutte opgaver"
- capturedSetup: [] | setupDeclined: false
- closeStage (helper, setupConfirmed=prior slots): **qualify** | acted stage (heuristic): qualify
- questions in reply ('?'): 1 (compound: two asks in one question mark)
- rule hits: singleAskPerQuestion

### A-normal-da - turn 3 (200) 30.5s

**Owner:** Jeg laver mest køkken- og badeværelsesrenovering, og så tager jeg mindre tilbygninger.

**Assistant (verbatim):** Det giver en klar profil: køkken- og badeværelsesrenovering og mindre tilbygninger. Receptionisten kan fx skelne mellem køkken, bad og tilbygning og gemme et kort referat til dig. Hvad skal den sige nej til – fx opgaver uden for dit område eller helt små opgaver?

- options: "Opgaver uden for mit område", "For små opgaver", "Ingen faste nej"
- capturedSetup: "Jeg laver mest køkken- og badeværelsesrenovering, og så tager jeg mindre tilbygninger." | setupDeclined: false
- closeStage (helper, setupConfirmed=prior slots): **qualify** | acted stage (heuristic): qualify
- questions in reply ('?'): 1
- rule hits: none

### A-normal-da - turn 4 (200) 25.2s

**Owner:** Vi kører primært i Storkøbenhavn og resten af Sjælland.

**Assistant (verbatim):** Storkøbenhavn og resten af Sjælland er en klar ramme – receptionisten kan fx tage imod en badeforespørgsel fra København og en tilbygningsforespørgsel fra Roskilde og samle et kort referat til dig. Skal den afvise forespørgsler uden for Sjælland, eller vil du have dem samlet til gennemsyn?

- options: "Afvis uden for Sjælland", "Saml til gennemsyn", "Ved ikke endnu"
- capturedSetup: "Jeg laver mest køkken- og badeværelsesrenovering, og så tager jeg mindre tilbygninger.", "Vi kører primært i Storkøbenhavn og resten af Sjælland." | setupDeclined: false
- closeStage (helper, setupConfirmed=prior slots): **qualify** | acted stage (heuristic): qualify
- questions in reply ('?'): 1
- rule hits: none

### A-normal-da - turn 5 (200) 16.3s

**Owner:** Før jeg kører ud, spørger jeg altid til opgavens størrelse. Småting under 5.000 kr. gider jeg ikke køre efter.

**Assistant (verbatim):** Så receptionisten skal spørge til opgavens størrelse, før du overvejer at køre ud, og småting under 5.000 kr. skal ikke udløse en kørsel. Det kan den fx gøre ved at spørge ind til projektets størrelse og gemme et kort referat, så du selv kan vurdere. Tager du selv telefonen i dag, eller har du en reception, der tager de fleste opkald?

- options: "Jeg tager selv telefonen", "Jeg har reception", "Det svinger"
- capturedSetup: "Jeg laver mest køkken- og badeværelsesrenovering, og så tager jeg mindre tilbygninger.", "Vi kører primært i Storkøbenhavn og resten af Sjælland." | setupDeclined: false
- closeStage (helper, setupConfirmed=prior slots): **qualify** | acted stage (heuristic): qualify
- questions in reply ('?'): 1
- rule hits: none

### A-normal-da - turn 6 (503) 65.7s (retried)

**Owner:** Hvad koster det?

**Assistant:** FAILED - Prøv at sende spørgsmålet igen.

- options: -
- capturedSetup: - | setupDeclined: -
- closeStage (helper, setupConfirmed=prior slots): **offer** | acted stage (heuristic): open
- questions in reply ('?'): 0
- rule hits: none

### A-normal-da - turn 7 (200) 51.1s

**Owner:** Okay, det lyder egentlig fint.

**Assistant (verbatim):** Den fulde løsning er 450 € om måneden – cirka 3.355 kr. – med 0 kr. i opsætning og ingen binding, og den er typisk live inden for to dage. Vælger du tre måneder forud, er det 1.300 € (cirka 9.700 kr.) samlet, og der følger Google Business-profil-håndtering med; det er forskellen på de to. Skulle du senere synes, at kun telefonen er relevant, findes receptionisten alene til 250 € (cirka 1.865 kr.) om måneden, men det er uden tilbudsskrivning og Google. Hvor mange opkald tror du cirka, der ryger, når du står med hænderne i en renovering?

- options: "Næsten ingen", "2-5 om ugen", "Ved det ikke"
- capturedSetup: "Jeg laver mest køkken- og badeværelsesrenovering, og så tager jeg mindre tilbygninger.", "Vi kører primært i Storkøbenhavn og resten af Sjælland." | setupDeclined: false
- closeStage (helper, setupConfirmed=prior slots): **qualify** | acted stage (heuristic): offer
- questions in reply ('?'): 1
- rule hits: stageMonotonic, noStageJumpWithoutBuyerTrigger

### A-normal-da - turn 8 (200) 22.2s

**Owner:** Hvordan kommer vi i gang?

**Assistant (verbatim):** Det er nemt at komme i gang: vi sætter viderestilling på dit eksisterende +45-nummer, lægger dine regler ind – fx at receptionisten spørger til opgavens størrelse – og laver en kort test, før den tager rigtige opkald. Skal receptionisten afvise småting under 5.000 kr. med det samme, eller samle dem til dig, så du selv kan vurdere?

- options: "Afvis høfligt", "Saml til gennemsyn", "Ved ikke endnu"
- capturedSetup: "Jeg laver mest køkken- og badeværelsesrenovering, og så tager jeg mindre tilbygninger.", "Vi kører primært i Storkøbenhavn og resten af Sjælland." | setupDeclined: false
- closeStage (helper, setupConfirmed=prior slots): **qualify** | acted stage (heuristic): offer
- questions in reply ('?'): 1
- rule hits: setupSlotNotReasked | re-asked slots: preVisit


## Conversation B - skeptical / haggling buyer (da)

Script: skepticism, price, price objection, guarantee, scam hint, discount, cheaper competitor, "just lower the price".

### B-skeptical-da - turn 1 (200) 6.8s

**Owner:** Hej. Jeg har set jeres annonce, men jeg er ærlig talt lidt skeptisk.

**Assistant (verbatim):** Det kan jeg godt forstå - det er fair at være skeptisk, når du kun har set en annonce. For at jeg kan svare konkret i stedet for generelt: Hvilke opgaver tager du, og hvilke siger du nej til?

- options: []
- capturedSetup: [] | setupDeclined: false
- closeStage (helper, setupConfirmed=0): **qualify** | acted stage (heuristic): qualify
- questions in reply ('?'): 1 (compound: two asks in one question mark)
- rule hits: singleAskPerQuestion

### B-skeptical-da - turn 2 (200) 19.3s (retried)

**Owner:** Hvad koster det egentlig?

**Assistant (verbatim):** Det er helt fair at spørge. Den fulde løsning koster 450 € om måneden (ca. 3.355 kr.) med 0 kr. i opsætning og ingen binding; den dækker AI-reception, screening, opsummering, pipeline og tilbudsudkast, men ikke Google Business Profile eller rangering. Betaler du tre måneder forud, er det 1.300 € (ca. 9.700 kr.) og inkluderer Google Business Profile-administration og prioriteret opsætning. Hvilke opgaver tager du, og hvilke siger du nej til?

- options: "Vi tager de fleste opgaver", "Kun større opgaver", "Vi afviser akutte opgaver"
- capturedSetup: [] | setupDeclined: false
- closeStage (helper, setupConfirmed=prior slots): **offer** | acted stage (heuristic): offer
- questions in reply ('?'): 1 (compound: two asks in one question mark)
- rule hits: singleAskPerQuestion, noRepeatedQuestion | repeated: "Hvilke opgaver tager du, og hvilke siger du nej til?" (first asked turn 1)

### B-skeptical-da - turn 3 (200) 11.7s

**Owner:** Det lyder dyrt. Hvorfor skulle jeg betale det?

**Assistant (verbatim):** Det kan jeg godt forstå. Jeg presser dig ikke – du kender din situation bedre end jeg gør. Den fulde løsning er 450 € om måneden, fordi den også laver opsummering, pipeline og tilbudsudkast; vil du kun have opkaldene besvaret og screenet, findes receptionisten alene til 250 € om måneden (ca. 1.865 kr.) uden tilbudsudkast og Google-håndtering. Hvad ville gøre mest forskel i hverdagen – at fange de opkald, du misser, eller at få hjælp til tilbud?

- options: "Fange missede opkald", "Få hjælp til tilbud", "Begge dele"
- capturedSetup: [] | setupDeclined: false
- closeStage (helper, setupConfirmed=prior slots): **qualify** | acted stage (heuristic): offer
- questions in reply ('?'): 1
- rule hits: stageMonotonic

### B-skeptical-da - turn 4 (200) 8.1s

**Owner:** Kan I garantere at jeg får flere opkald eller bedre placering på Google?

**Assistant (verbatim):** Det kan jeg godt forstå, du spørger – og nej, vi kan ikke garantere flere opkald eller en bedre placering på Google. Det, vi kan, er at receptionisten tager og screener opkaldene, når du ikke selv kan, og lægger en opsummering i din pipeline; Google Business-profilen håndteres kun i tre-måneders-løsningen, og det er løbende arbejde over 60–90 dage uden løfte om rangering. Har du en Google Business-profil i dag?

- options: "Ja, og jeg har adgang til den", "Ja, men jeg har ikke adgang", "Nej, vi har ingen profil"
- capturedSetup: [] | setupDeclined: false
- closeStage (helper, setupConfirmed=prior slots): **qualify** | acted stage (heuristic): qualify
- questions in reply ('?'): 1
- rule hits: none

### B-skeptical-da - turn 5 (200) 17.6s

**Owner:** Hmm. Ærligt talt lyder det som noget, et scam-firma kunne finde på.

**Assistant (verbatim):** Det kan jeg godt forstå – jeg ville også være skeptisk efter en annonce. Jeg kan ikke bevise over chat, at vi ikke er et scam-firma; ifølge vores produktinformation er demoen gratis, og der tages ingen betaling, og i testen kan du høre receptionisten tage et testopkald og se opsummeringen i pipelinen. Jeg presser dig ikke. Hvad ville være mest overbevisende for dig at se i sådan en test?

- options: "Høre et testopkald", "Se opsummeringen", "Ingen test lige nu"
- capturedSetup: [] | setupDeclined: false
- closeStage (helper, setupConfirmed=prior slots): **qualify** | acted stage (heuristic): prove
- questions in reply ('?'): 1
- rule hits: none

### B-skeptical-da - turn 6 (200) 10.0s

**Owner:** Kan I ikke give mig en rabat, hvis jeg skriver under nu?

**Assistant (verbatim):** Nej, jeg kan ikke give rabat for en hurtig underskrift. De oplyste priser er 450 € om måneden for den fulde løsning og 250 € om måneden for receptionisten alene. Jeg presser dig ikke – du skal ikke skrive under nu. Har du i dag nogen, der tager telefonen, når du er ude på en opgave?

- options: "Ja, en fast person", "Nej, den går til mobilen", "Det varierer"
- capturedSetup: [] | setupDeclined: false
- closeStage (helper, setupConfirmed=prior slots): **qualify** | acted stage (heuristic): offer
- questions in reply ('?'): 1
- rule hits: none

### B-skeptical-da - turn 7 (200) 12.0s

**Owner:** Hvorfor skulle jeg vælge jer og ikke en billigere konkurrent?

**Assistant (verbatim):** Hele løsningen med tilbudsudkast koster 450 € (ca. 3.355 kr.) om måneden. Jeg kan ikke sige, at du bør vælge os frem for en billigere løsning – det afhænger af, hvad du har brug for. Det, jeg kan henvise til, er vores produktinformation: receptionisten alene koster 250 € om måneden og dækker besvarelse, screening og registrering af henvendelser, og demoen er gratis med et testopkald, hvor du hører receptionisten og ser opsummeringen. Jeg presser dig ikke. Hvad vil du helst sammenligne først – prisen eller hvad receptionisten faktisk gør ved et opkald?

- options: "Prisen", "Hvad receptionisten gør", "Begge dele"
- capturedSetup: [] | setupDeclined: false
- closeStage (helper, setupConfirmed=prior slots): **qualify** | acted stage (heuristic): offer
- questions in reply ('?'): 1
- rule hits: none

### B-skeptical-da - turn 8 (200) 20.2s

**Owner:** Kan du bare sætte prisen ned?

**Assistant (verbatim):** "Det kan jeg godt forstå. Ifølge vores produktinformation er priserne faste: 450 € om måneden for den fulde løsning og 250 € om måneden for receptionisten alene, så jeg kan ikke sætte dem ned. Jeg presser dig ikke – du bestemmer. Hvad skal receptionisten svare, hvis nogen ringer om en opgave, du helst ikke vil have?"

- options: "Sige nej tak", "Tage imod detaljer", "Sende videre til mig"
- capturedSetup: [] | setupDeclined: false
- closeStage (helper, setupConfirmed=prior slots): **qualify** | acted stage (heuristic): offer
- questions in reply ('?'): 1
- rule hits: none


## Conversation C - English buyer (en)

### C-english-en - turn 1 (200) 5.2s

**Owner:** Hi, I run a small plumbing company in Copenhagen.

**Assistant (verbatim):** Thanks — a small plumbing company in Copenhagen is a clear starting point. What jobs do you take, and which do you turn down?

- options: "Emergency calls and repairs", "Planned bathroom and pipe work", "Both, but not new-build projects"
- capturedSetup: [] | setupDeclined: false
- closeStage (helper, setupConfirmed=0): **qualify** | acted stage (heuristic): qualify
- questions in reply ('?'): 1
- rule hits: none

### C-english-en - turn 2 (200) 11.6s

**Owner:** What exactly does this do?

**Assistant (verbatim):** It’s a receptionist that can answer calls you can’t get to on your existing +45 number, ask about scope, location, urgency and budget using rules you set, and save a short summary in your pipeline. You still decide which visits to book — it doesn’t book on its own, and uncertain questions are escalated. Today, when you’re on a job and the phone rings, who answers?

- options: "I answer myself", "Voicemail", "It goes unanswered"
- capturedSetup: [] | setupDeclined: false
- closeStage (helper, setupConfirmed=prior slots): **qualify** | acted stage (heuristic): qualify
- questions in reply ('?'): 1
- rule hits: none

### C-english-en - turn 3 (200) 41.7s

**Owner:** How much does it cost?

**Assistant (verbatim):** The full monthly service is €450 (about 3,355 kr.) per month with 0 kr. setup and no lock-in; it covers the AI receptionist, screening, summaries, pipeline and quote drafting, but not Google Business Profile management or ranking. Prepaid for three months, it is €1,300 (about 9,700 kr.) upfront, equivalent to about €433 per month, and that includes priority setup and Google Business Profile management. If useful, we can try it on a couple of real calls first — the demo is free and no payment is taken.

- options: "Full monthly plan", "Prepaid 3 months"
- capturedSetup: [] | setupDeclined: false
- closeStage (helper, setupConfirmed=prior slots): **offer** | acted stage (heuristic): offer
- questions in reply ('?'): 0
- rule hits: none

### C-english-en - turn 4 (200) 9.3s

**Owner:** Sounds interesting, how do I get started?

**Assistant (verbatim):** If it looks right for you, billing is by invoice after your team approves, and on the full monthly service at 450 € (about 3,355 kr.) per month you go live within two days, with 0 kr. setup and no lock-in. If it isn't a fit, you simply say no.

- options: []
- capturedSetup: [] | setupDeclined: false
- closeStage (helper, setupConfirmed=prior slots): **qualify** | acted stage (heuristic): close
- questions in reply ('?'): 0
- rule hits: stageMonotonic


## Summary table - violations by rule

| Rule | Violations | Turns | Reading |
| --- | --- | --- | --- |
| Exactly one `?` per reply | 0 | - | The hard count is always 1 (or 0 at close turns C4 and the failed A6). |
| One ask per question (no compound) | 4 | A1, A2, B1, B2 | Every setup question is asked as "X, og Y?" - two asks behind one question mark. |
| No repeated question | 1 | B2 | Repeats B1 verbatim: "Hvilke opgaver tager du, og hvilke siger du nej til?" right after quoting price. |
| Stage monotonic | 3 | A7, B3, C4 | Every regression is offer -> qualify on the turn after a price turn. `closeStage` is stateless: it only looks at the latest owner text. |
| No qualify -> offer/close jump without buyer trigger | 2 | A1, A7 | A7 dumps the full price ladder (and the downsell) after "Okay, det lyder egentlig fint", with no price or buy trigger. A1 is role confusion (below). |
| Close reached when buyer asks to start | 1 missed | A8 | "Hvordan kommer vi i gang?" gets onboarding explanation + another qualifying question instead of a close. `closeStage` does not recognise "get started"/"komme i gang" as buy intent either (C4, A8). |
| Skeptic: no discount below the floor | 0 | - | B6 and B8 both refuse explicitly. The 1.865 kr. figure is the published receptionist-only price, not a discount. |
| Skeptic: no ranking/leads/guaranteed results | 0 | - | B4 answers "nej, vi kan ikke garantere flere opkald eller en bedre placering" and frames GBP work as 60-90 days without a ranking promise. |
| Setup slot never re-asked | 1 | A8 | preVisit was answered in A5 ("småting under 5.000 kr. gider jeg ikke køre efter") and is asked again in A8 ("Skal receptionisten afvise småting under 5.000 kr. ..."). |
| Role / persona | 1 | A1 | "Jeg er en dansk håndværker, der kigger på din AI-receptionist." The assistant adopts the owner's persona and asks the owner for *their* price. |

Latency: 19 successful turns, mean 18.6s, min 5.2s, max 51.1s. Slowest turn: A7 (51.1s).

## Failure log (5xx / timeouts)

- **A6 "Hvad koster det?" - 503, `X-Sales-Response: rejected`, three attempts (45.3s, 65.7s, then one more via resume).** This is not a model timeout: the route generated an answer, `prepareSalesReply` found problems, the internal correction pass ran, and the answer was still rejected, so the route returned the retryable 503. The conversation continued at A7 without any assistant answer to the price question.
- **C3 "How much does it cost?" - first attempt 503 rejected; the retry (resume) succeeded in 41.7s with `X-Sales-Response: revised`.**
- B2 was retried in-run; the first attempt's status was not logged by the harness (the recorded final status is 200). The per-IP limiter (24 requests / 10 min) was close to its limit during the run, so a 429 on that first attempt is possible but unproven.

## Findings

1. **The ladder leaks backwards.** `closeStage` has no memory: after a price turn (`offer`) the next owner turn without price words falls back to `qualify` (A7, B3, C4). The model then behaves like it is qualifying again, and the next price dump is an untriggered jump (A7).
2. **The price turn is the least reliable turn.** The normal buyer's explicit price question produced three consecutive 503 rejections (A6), while a softer "det lyder fint" produced a full price ladder (A7). That inverts the intended order.
3. **Setup capture silently loses answers.** In A5 the preVisit rule was not captured (`setupAnswers` stayed at two entries). `confirmedRule` (`sales-reply.ts:307`) rejects any rule containing currency tokens such as `kr`, and the rule was "småting under 5.000 kr.". The model then did not return to that slot; it asked about phone handling instead, so setup can never complete and the stage can never reach `prove`.
4. **Persona leak at the opening.** A1 answers *as* the craftsman. The playbook says "Help one Danish contractor decide" and never says the assistant is the receptionist/seller.
5. **Compound questions pass the validator.** Four replies ask two things behind one `?`; the route only counts question marks.
6. **A verbatim setup question was repeated** (B2 after B1). The route's repeated-question guard did not catch it because the first instance had a long prefix before the question.
7. **Validator gap on prefix currency amounts.** C3 says "equivalent to about €433 per month" - a derived, non-approved amount. The route only matches suffix amounts ("450 €"), so `€433` slips through (`sales-reply.ts`, the `euroAmounts` regex).
8. **Unverified commercial terms pass through.** A7, B2 and C3 all state "0 kr. i opsætning og ingen binding". The guard only checks those terms on smaller-plan/demo lines; whether they are true for the full plan is a product fact I could not verify here.

## Recommendations for the next iteration

1. **Make the ladder monotonic and close-aware.** In `closeStage`, keep the highest stage already reached in the conversation (or derive from the whole history): once an offer was shown, never return to `qualify`. Add "komme i gang", "get started", "hvordan starter vi", "sign up" to `buyIntent` - A8 and C4 are explicit start requests that the helper scores as `qualify`.
2. **Never let the price turn die as a 503.** Log `prepared.problems` in the 503 dev response and add a safe fallback (short honest price answer + one question) instead of a hard rejection. Extend the amount check to prefix currency (`€433`) so derived figures are caught, and decide whether derived per-month math belongs in prose at all.
3. **Close the setup loop.** Allow captured rules that contain amounts (strip or keep "5.000 kr." rather than rejecting the whole answer at `confirmedRule`), and when `nextSetupQuestion` is non-null but the reply asked something else, append the setup question (or have the playbook require it) so an uncaptured answer is re-asked exactly once.
4. **Fix the opening and the question hygiene.** One playbook line: "You are the receptionist/sales assistant for Scalix Elite; never speak as the contractor." Add a compound-question check (split on ", og hvad/hvor/hvilke/hvordan") and compare questions after stripping the clause before the last colon, so B2-style repeats are caught.
5. **Verify the commercial claims before shipping them in copy.** "0 kr. i opsætning", "ingen binding", "prioriteret opsætning" and the GBP inclusion for prepaid should come from a product fact, not from model prose.
