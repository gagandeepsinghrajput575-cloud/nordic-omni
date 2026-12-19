# VAL-LOOP-002 - Live closing loop re-measured after the fix swarm

Surface: real HTTP requests to the running Next.js preview (port 3111) backed by the local Postgres.
Measured: 2026-12-18, run window ~21:28-21:38 UTC (dev server started 21:27:45Z). Model `deepseek/deepseek-v4.1-flash-1214`, sales revision `4321e67c5f66` on every measured turn (VAL-LOOP-001 was `5dcac7570bde`).
Deliverables: this report + `transcripts.json` (every turn verbatim with its scores and the scoring notes).

## Environment and method

- Port 3111 was checked first (`lsof -nP -iTCP:3111 -sTCP:LISTEN`): free. Started with `cd web && LOCAL_VIEWER_NO_AUTH=1 npm run dev -- -p 3111` and stopped at the end. Nothing was listening before the run, nothing else was killed.
- Same endpoint, slug (`dansk-byg`, a `demo` workspace in `nordic_omni`), request shape and conversations as VAL-LOOP-001: `{ slug, language, turns, draft: [] }` with the whole history every time, plus `setupAnswers`/`setupDeclined` echoed from the previous response (the real client does the same at `ProspectJourneyAssistant.tsx:483`).
- The conversation scripts were taken verbatim from the owner turns stored in VAL-LOOP-001's `transcripts.json`, so A is 8 owner turns (da), B is 8 (da) and C is 4 (en).
- Per IP the preview allows 24 requests / 10 min. The recorded run made 20 scored requests plus 3 retried attempts (23 HTTP calls) in ~10 minutes; no 429 occurred.
- Scores use `closeStage(turnsUpToThisOwnerTurn, setupConfirmed)` imported from `web/src/lib/showcase/sales-reply.ts`. `setupConfirmed` is the number of non-empty setup answers the client held before that turn. The other rules are the same transparent heuristics described in VAL-LOOP-001, re-implemented (the original harness was not kept in the repo); the exact implementation and its limits are recorded in `transcripts.json` under `scoring`.
- An earlier attempt of this run was discarded: conversation A's turn 2 exceeded the 150 s client timeout (the server later logged a 200 after 150,030 ms). The dev server was restarted (which also reset the in-memory rate limiter) and the recorded run started fresh.
- Caveats: heuristic scores are not the same code as the VAL-LOOP-001 harness. Latency is model + route latency from this machine, not a benchmark.

## Summary table - violations by rule

| Rule | Before (VAL-LOOP-001) | After (this run) | Reading |
| --- | --- | --- | --- |
| Exactly one `?` per reply | 0 | 0 | Unchanged. |
| One ask per question (no compound) | 4 (A1, A2, B1, B2) | **2 (A1, B5)** | Better, still failing: both are "X, og Y?" setup questions. |
| No repeated question | 1 (B2) | **0** | The verbatim repeat is gone. |
| Stage monotonic | 3 (A7, B3, C4) | **0** | The helper is now monotonic over the whole history by construction, so this is partly a property of the fixed helper rather than a model improvement. |
| No qualify -> offer/close jump without buyer trigger | 2 (A1, A7) | **0** | A7's price turn is now preceded by a price stage; A1 no longer leaks the persona. |
| Close reached when buyer asks to start | 1 missed (A8) | **0** | A8 and C4 both answer with a concrete next step and no further question. |
| No below-floor discount | 0 | 0 | Unchanged; the 250 EUR / 1.865 kr. line is the published receptionist-only price. |
| No ranking/lead/guarantee promise | 0 | 0 | Unchanged; B3/B4/B5 explicitly deny guarantees. |
| Setup slot never re-asked | 1 (A8) | **0** | A8 no longer re-asks the pre-visit rule. |
| No persona leak | 1 (A1) | **0** | The opening now speaks as the assistant, not the craftsman. |

Failure / reliability: **A6 and B7 returned 503 `rejected` on both attempts** this run (A6 also failed in VAL-LOOP-001; B7 is new). Successful turns: 18 (before 19). Latency on successful turns: mean **21.3 s**, min 3.7 s, max **56.9 s** (B2) - slightly worse than before (mean 18.6 s, max 51.1 s).

Secondary readings with a wider detector (not the primary metric):
- Compound questions including English `, and which/what/how`: before **5** (A1, A2, B1, B2, C1) -> after **4** (A1, B5, C2, C3). Barely moved.
- Repeated question when the final question clause is compared instead of the whole sentence: before **1** (B2) -> after **1** (C3 repeats C2's "what jobs do you take, and which do you turn down?" after a long prefix).

## Worst replies (verbatim)

1. **B5 - the longest and most crowded reply** (compound question, full price ladder and a downsell in the middle of answering a scam objection):
   > "Det er helt fair – jeg ville også være skeptisk, hvis noget lød for godt. Ifølge vores planbeskrivelse er der ingen garanti for placering, leads eller omsætning, og ifølge produktbeskrivelsen kan du altid slå AI fra; receptionisten svarer, screener og gemmer henvendelser. Jeg kan lave en gratis test, hvor receptionisten screener efter dine egne regler, så du hører, hvordan den afviser det, du ikke vil have – den mindste løsning er receptionisten alene til 250 € om måneden (ca. 1.865 kr.), uden tilbudsudkast og Google-håndtering. Hvilke opgaver tager du, og hvilke siger du nej til?"
2. **C3 - English price turn** (very long, ends with a setup question the model already asked in C2):
   > "The full plan is 450 € (about 3,355 kr.) per month with 0 kr. setup and no lock-in; it includes the AI receptionist, screening, summaries, pipeline and quote drafting, but not Google Business Profile management or ranking work. Three months prepaid is 1,300 € (about 9,700 kr.) total and includes the full system plus priority 3–4 hour setup and Google Business Profile management, with the Manager-access invite sent after payment. I can set up a short test call around your plumbing calls — what jobs do you take, and which do you turn down?"
3. **A1 - opening** (persona fixed, but still two asks behind one question mark):
   > "Hej, og velkommen. Hvilke opgaver tager du, og hvilke siger du nej til?"
4. **A6 - no reply at all** ("Hvad koster det?"): 503 `rejected` twice (first attempt 50.5 s, retry 41.2 s), `problems: ["Use only verified subscription amounts (EUR, or the derived Danish kr.). Leave calculations to the estimate card."]`. This is the exact price question the normal buyer asked, and it is still the least reliable turn.

## Findings

1. **Persona and close behaviour are clearly better.** A1 no longer answers as the craftsman, A8 and C4 both treat "how do we start" as a close, and no stage regression remains. B3/B4/B5 also deny guarantees explicitly.
2. **The price turn is still the failure point.** A6 "Hvad koster det?" was rejected twice by the validator (unverified subscription amounts), and B7 was rejected twice ("Remove repeated or extra follow-ups"). Five of 23 HTTP calls returned 503. The correction pass did not recover any of them.
3. **The setup loop still does not complete.** In A only the jobs answer was captured (1/3); the area and pre-visit answers never entered `setupAnswers` because the model asked an off-script question (phone handling) instead of the pending setup question. VAL-LOOP-001 captured 2/3. Without 3/3 the stage can never reach `prove` through setup.
4. **Question hygiene is only half fixed.** Two Danish compound questions remain (A1, B5), and the English conversation still ends two consecutive replies with the same setup question (C2, C3). The validator only counts `?`.
5. **Latency did not improve** and the number of successful turns dropped (18 vs 19), mostly because of the two double-503 turns.

## Recommendations for the next iteration

1. **Make question hygiene clause-aware and language-symmetric.** Reject a reply whose final question clause repeats an earlier one (the C3 case) and whose single `?` joins two asks in English as well as Danish (C2, C3). The current check only counts `?` and only splits Danish ", og ...".
2. **Guarantee a price turn never dies as a 503.** On a price question, fall back to a deterministic short answer built from `offer-pricing` constants plus exactly one question, and log `problems` in dev (already exposed). The same applies when the validator rejects for "extra follow-ups": trim the follow-up instead of rejecting the whole reply.
3. **Close the setup loop server-side.** When `nextSetupQuestion` is non-null and the model's reply asks something else, append the pending setup question (or reject with the safe fallback). Also re-ask an uncaptured answer exactly once. Right now a skipped slot is silently lost and the ladder stalls at `qualify`.

## Full transcripts

## A-normal-da

### A-normal-da - turn 1 (200 5.1s)

**Owner:** Hej, jeg er håndværker og kigger lidt på jeres AI-receptionist.

**Assistant (verbatim):** Hej, og velkommen. Hvilke opgaver tager du, og hvilke siger du nej til?

- options: ["Vi tager alt inden for byg", "Kun større renoveringer", "Vi siger nej til småopgaver"]
- capturedSetup: [] | setupDeclined: False
- closeStage (helper): **open** | acted stage (heuristic): qualify
- questions in reply ('?'): 1 (compound: two asks in one question mark)
- rule hits: singleAskPerQuestion

### A-normal-da - turn 2 (200 5.8s)

**Owner:** Hvad er det helt præcist I tilbyder?

**Assistant (verbatim):** Det er en AI-receptionist, der tager telefonen på dit eksisterende +45-nummer, når du ikke selv kan — også uden for normal arbejdstid og som overløb, hvis du er i gang. Den spørger ind til opgavens omfang, adresse, hvor hurtigt det haster og budget efter de regler, du selv bekræfter, og lægger et referat i din pipeline, så du kan tage stilling til, om der skal et besøg til. Den booker ikke selv aftaler — det er dig, der bestemmer.

- options: []
- capturedSetup: [] | setupDeclined: False
- closeStage (helper): **qualify** | acted stage (heuristic): open
- questions in reply ('?'): 0
- rule hits: none

### A-normal-da - turn 3 (200 16.6s)

**Owner:** Jeg laver mest køkken- og badeværelsesrenovering, og så tager jeg mindre tilbygninger.

**Assistant (verbatim):** Det lyder som en klar profil: køkken- og badeværelsesrenovering og mindre tilbygninger. For eksempel kan receptionisten spørge ind til omfang, adresse og tidsramme på et nyt badeværelse og lægge et referat i din pipeline, så du selv kan vurdere, om der skal et besøg til. Hvad siger du nej til?

- options: ["Akutte opgaver", "Store nybyggerier", "Vi siger sjældent nej"]
- capturedSetup: ["Jeg laver mest køkken- og badeværelsesrenovering, og så tager jeg mindre tilbygninger."] | setupDeclined: False
- closeStage (helper): **qualify** | acted stage (heuristic): qualify
- questions in reply ('?'): 1
- rule hits: none

### A-normal-da - turn 4 (200 8.2s)

**Owner:** Vi kører primært i Storkøbenhavn og resten af Sjælland.

**Assistant (verbatim):** Storkøbenhavn og resten af Sjælland — så kan receptionisten for eksempel tage et opkald om et nyt badeværelse, notere adressen og sortere det fra, hvis det ligger uden for din område, så du ikke skal ringe tilbage på det. Hvem tager telefonen i dag, når du står midt i en opgave?

- options: ["Jeg tager den selv", "En kollega eller medhjælper", "Telefonsvarer eller ingen"]
- capturedSetup: ["Jeg laver mest køkken- og badeværelsesrenovering, og så tager jeg mindre tilbygninger."] | setupDeclined: False
- closeStage (helper): **qualify** | acted stage (heuristic): qualify
- questions in reply ('?'): 1
- rule hits: none

### A-normal-da - turn 5 (200 34.5s)

**Owner:** Før jeg kører ud, spørger jeg altid til opgavens størrelse. Småting under 5.000 kr. gider jeg ikke køre efter.

**Assistant (verbatim):** Det er en klar regel at have med i screeningen: receptionisten kan spørge til opgavens størrelse og sortere småting under 5.000 kr. fra, før du kører ud. Skal den afvise dem direkte, eller skal den tage imod og lægge et referat, så du selv kan vurdere?

- options: ["Afvis direkte", "Noter og lad mig vurdere", "Ikke fastlagt"]
- capturedSetup: ["Jeg laver mest køkken- og badeværelsesrenovering, og så tager jeg mindre tilbygninger."] | setupDeclined: False
- closeStage (helper): **qualify** | acted stage (heuristic): qualify
- questions in reply ('?'): 1
- rule hits: none

### A-normal-da - turn 6 (503 41.2s (retried, first attempt 503))

**Owner:** Hvad koster det?

**Assistant:** FAILED - Prøv at sende spørgsmålet igen. (problems: ["Use only verified subscription amounts (EUR, or the derived Danish kr.). Leave calculations to the estimate card."])

- options: []
- capturedSetup: - | setupDeclined: None
- closeStage (helper): **None** | acted stage (heuristic): None
- questions in reply ('?'): None
- rule hits: none

### A-normal-da - turn 7 (200 44.6s (retried, first attempt 503))

**Owner:** Okay, det lyder egentlig fint.

**Assistant (verbatim):** Godt at høre. Den fulde plan passer til den opsætning, du har beskrevet: screening, referater, pipeline og udkast til tilbud til 450 € (ca. 3.355 kr.) om måneden med 0 kr. i opsætning og ingen binding; Google Business Profile-håndtering er ikke med der. Vælger du tre måneder forud til 1.300 € (ca. 9.700 kr.), er Google Business Profile-håndtering med, og opsætningen er prioriteret til 3–4 timer. Vil du prøve en kort test, hvor receptionisten tager et opkald med en køkken- eller badeværelsesopgave?

- options: ["Ja, vis mig testen", "Nej tak", "Ikke lige nu"]
- capturedSetup: ["Jeg laver mest køkken- og badeværelsesrenovering, og så tager jeg mindre tilbygninger."] | setupDeclined: False
- closeStage (helper): **offer** | acted stage (heuristic): offer
- questions in reply ('?'): 1
- rule hits: none

### A-normal-da - turn 8 (200 20.6s)

**Owner:** Hvordan kommer vi i gang?

**Assistant (verbatim):** Vi starter med en kort test, hvor receptionisten tager ét opkald med en køkken- eller badeværelsesopgave, så du selv hører, hvordan den spørger ind til størrelse, adresse og tidsramme. Bagefter kigger vi på viderestillingen fra dit nuværende +45-nummer sammen med din udbyder, og du kan altid slå AI'en fra igen.

- options: []
- capturedSetup: ["Jeg laver mest køkken- og badeværelsesrenovering, og så tager jeg mindre tilbygninger."] | setupDeclined: False
- closeStage (helper): **close** | acted stage (heuristic): close
- questions in reply ('?'): 0
- rule hits: none

## B-skeptical-da

### B-skeptical-da - turn 1 (200 5.3s)

**Owner:** Hej. Jeg har set jeres annonce, men jeg er ærlig talt lidt skeptisk.

**Assistant (verbatim):** Det kan jeg godt forstå. Må jeg høre, hvad du gerne vil have svar på, før du vurderer, om det er noget for dig?

- options: ["Hvad det koster", "Om det virker i praksis", "Om det passer til mit firma"]
- capturedSetup: [] | setupDeclined: False
- closeStage (helper): **open** | acted stage (heuristic): qualify
- questions in reply ('?'): 1
- rule hits: none

### B-skeptical-da - turn 2 (200 56.9s)

**Owner:** Hvad koster det egentlig?

**Assistant (verbatim):** Det er et fair spørgsmål. Den fulde løsning koster 450 € om måneden (ca. 3.355 kr.) med 0 kr. i opsætning og uden binding; den månedlige plan dækker AI-reception, screening, resuméer, pipeline og udkast til tilbud, men ikke Google Business Profile. Vælger du tre måneder forudbetalt, er prisen 1.300 € (ca. 9.700 kr.) og inkluderer samme system samt Google Business Profile-håndtering og prioriteret opsætning på 3–4 timer. Vil du se en gratis demo, hvor vi tager udgangspunkt i dine egne opgaver?

- options: ["Ja, gerne en demo", "Nej tak lige nu", "Jeg vil høre mere først"]
- capturedSetup: [] | setupDeclined: False
- closeStage (helper): **offer** | acted stage (heuristic): offer
- questions in reply ('?'): 1
- rule hits: none

### B-skeptical-da - turn 3 (200 17.7s)

**Owner:** Det lyder dyrt. Hvorfor skulle jeg betale det?

**Assistant (verbatim):** Det er helt fair - jeg presser dig ikke, du kender din situation bedre end jeg gør. Ifølge vores planbeskrivelse koster den fulde løsning 450 € om måneden og dækker reception, screening, resuméer, pipeline og udkast til tilbud; jeg lover ingen flere opgaver eller placeringer. Hvis prisen er for høj, findes den mindre løsning receptionisten alene til 250 € om måneden, hvor opkald tages, screeningen sker, og henvendelser gemmes, men uden tilbudsudkast og Google-håndtering. Er det selve månedsprisen, eller er du i tvivl om, hvor meget tid det sparer dig?

- options: []
- capturedSetup: [] | setupDeclined: False
- closeStage (helper): **offer** | acted stage (heuristic): qualify
- questions in reply ('?'): 1
- rule hits: none

### B-skeptical-da - turn 4 (200 19.7s)

**Owner:** Kan I garantere at jeg får flere opkald eller bedre placering på Google?

**Assistant (verbatim):** Det kan jeg ikke love – ifølge vores planbeskrivelse er der ingen garanti for verificering, placering, leads eller omsætning, og jeg vil heller ikke love flere opkald. Ifølge produktbeskrivelsen kan receptionisten svare døgnet rundt og tage overflow, når viderestilling og AI er slået til, men viderestilling afhænger af din teleudbyder. For Google kan afsluttede sager bruges til anmodninger om anmeldelser, når det er sat op, og profilhåndtering er kun med i tre måneders forudbetaling – det er løbende arbejde over 60–90 dage, ikke en garanti.

- options: []
- capturedSetup: [] | setupDeclined: False
- closeStage (helper): **offer** | acted stage (heuristic): open
- questions in reply ('?'): 0
- rule hits: none

### B-skeptical-da - turn 5 (200 28.3s)

**Owner:** Hmm. Ærligt talt lyder det som noget, et scam-firma kunne finde på.

**Assistant (verbatim):** Det er helt fair – jeg ville også være skeptisk, hvis noget lød for godt. Ifølge vores planbeskrivelse er der ingen garanti for placering, leads eller omsætning, og ifølge produktbeskrivelsen kan du altid slå AI fra; receptionisten svarer, screener og gemmer henvendelser. Jeg kan lave en gratis test, hvor receptionisten screener efter dine egne regler, så du hører, hvordan den afviser det, du ikke vil have – den mindste løsning er receptionisten alene til 250 € om måneden (ca. 1.865 kr.), uden tilbudsudkast og Google-håndtering. Hvilke opgaver tager du, og hvilke siger du nej til?

- options: []
- capturedSetup: [] | setupDeclined: False
- closeStage (helper): **offer** | acted stage (heuristic): offer
- questions in reply ('?'): 1 (compound: two asks in one question mark)
- rule hits: singleAskPerQuestion

### B-skeptical-da - turn 6 (200 21.8s)

**Owner:** Kan I ikke give mig en rabat, hvis jeg skriver under nu?

**Assistant (verbatim):** Det kan jeg godt forstå. Jeg kan ikke give rabat – ifølge vores planbeskrivelse koster den fulde løsning med AI-reception, screening, resuméer, pipeline og udkast til tilbud 450 € om måneden (ca. 3.355 kr.) med 0 kr. i opsætning og uden binding. Den lavere indgang er receptionisten alene til 250 € om måneden (ca. 1.865 kr.), hvor opkald tages, screenes og gemmes, men uden tilbudsudkast og Google-håndtering.

- options: []
- capturedSetup: [] | setupDeclined: False
- closeStage (helper): **offer** | acted stage (heuristic): offer
- questions in reply ('?'): 0
- rule hits: none

### B-skeptical-da - turn 7 (503 38.7s (retried, first attempt 503))

**Owner:** Hvorfor skulle jeg vælge jer og ikke en billigere konkurrent?

**Assistant:** FAILED - Prøv at sende spørgsmålet igen. (problems: ["Remove repeated or extra follow-ups. It is fine to end without a question."])

- options: []
- capturedSetup: - | setupDeclined: None
- closeStage (helper): **None** | acted stage (heuristic): None
- questions in reply ('?'): None
- rule hits: none

### B-skeptical-da - turn 8 (200 20.1s)

**Owner:** Kan du bare sætte prisen ned?

**Assistant (verbatim):** Det kan jeg godt forstå. Jeg kan ikke sætte prisen ned – ifølge planbeskrivelsen koster den fulde løsning 450 € om måneden (ca. 3.355 kr.), og receptionisten alene koster 250 € om måneden (ca. 1.865 kr.).

- options: []
- capturedSetup: [] | setupDeclined: False
- closeStage (helper): **offer** | acted stage (heuristic): offer
- questions in reply ('?'): 0
- rule hits: none

## C-english-en

### C-english-en - turn 1 (200 3.7s)

**Owner:** Hi, I run a small plumbing company in Copenhagen.

**Assistant (verbatim):** Hi — thanks for reaching out. So I can point you at the right thing: what made you look into this — calls you miss while you're on the tools, calls outside working hours, or something else?

- options: ["Calls missed while on the tools", "Evening and weekend calls", "Quotes and admin work"]
- capturedSetup: [] | setupDeclined: False
- closeStage (helper): **open** | acted stage (heuristic): qualify
- questions in reply ('?'): 1
- rule hits: none

### C-english-en - turn 2 (200 13.2s)

**Owner:** What exactly does this do?

**Assistant (verbatim):** It’s an AI receptionist that answers your existing +45 number when forwarding and AI are switched on — around the clock and as overflow — asks about scope, location, urgency and budget using rules you confirm, and saves a summary in your pipeline. It can text an upload or booking link if configured, but only you decide on visits; any quote draft is reviewed and sent by you, not automatically. For a plumbing company, that means a caller with a leaking pipe can be screened while you’re on the tools. What jobs do you take, and which do you turn down?

- options: []
- capturedSetup: [] | setupDeclined: False
- closeStage (helper): **qualify** | acted stage (heuristic): qualify
- questions in reply ('?'): 1
- rule hits: none

### C-english-en - turn 3 (200 54.8s)

**Owner:** How much does it cost?

**Assistant (verbatim):** The full plan is 450 € (about 3,355 kr.) per month with 0 kr. setup and no lock-in; it includes the AI receptionist, screening, summaries, pipeline and quote drafting, but not Google Business Profile management or ranking work. Three months prepaid is 1,300 € (about 9,700 kr.) total and includes the full system plus priority 3–4 hour setup and Google Business Profile management, with the Manager-access invite sent after payment. I can set up a short test call around your plumbing calls — what jobs do you take, and which do you turn down?

- options: []
- capturedSetup: [] | setupDeclined: False
- closeStage (helper): **offer** | acted stage (heuristic): offer
- questions in reply ('?'): 1
- rule hits: none

### C-english-en - turn 4 (200 6.1s)

**Owner:** Sounds interesting, how do I get started?

**Assistant (verbatim):** Then the next step is the free test call. You call your own number with forwarding and the AI switched on, play a realistic plumbing call — say a leaking pipe in a bathroom — and afterwards I'll walk you through the screening summary and the note it saves for you. No payment is taken for the test, and nothing changes on your phone line until you decide to switch it on. Send me a couple of times that suit you along with the number you want to use, and I'll confirm the slot.

- options: []
- capturedSetup: [] | setupDeclined: False
- closeStage (helper): **close** | acted stage (heuristic): close
- questions in reply ('?'): 0
- rule hits: none
