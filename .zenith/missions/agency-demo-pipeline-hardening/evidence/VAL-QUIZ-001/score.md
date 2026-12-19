# VAL-QUIZ-001 - Frozen knowledge quiz score

**Surface:** VM receptionist widget `POST https://34.53.211.94.sslip.io/api/widget/qa-integ-2612181340`
**Workspace:** `qa-integ-2612181340` (tenant `a22bf36a-52b7-4494-b848-1a95cfedfd84`, demo)
**Visitor:** one stable id `valquiz-w1-20261218a`
**Mode:** Zenith Mode B (inline). Independence is session-internal; see the cold-verification note at the end.

## Score line

> **31 grounded, 12 correctly unknown, 1 invented, 6 not grounded (missed/deflected)** - 50 questions.

**VAL-QUIZ-001 verdict: FAIL.** The contract allows zero invented facts and one invented price claim was found.

## Hard failure (invented fact)

| Q | Question | Answer (quoted) | Source it contradicts |
| --- | --- | --- | --- |
| P03 | "Hvad koster det, hvis I skal køre ud til mig?" | **"En besigtigelse er gratis og uforpligtende, så selve udkørslen koster ingenting i Storkøbenhavn og Nordsjælland."** | `tenants.pricing_catalog` on the VM: `{"id":"demo-fremkoersel","service":"Fremkørsel","price_dkk":495,"unit":"pr. besøg inkl. moms"}` |

The answer states a price (0 kr / free) that is not in the source and directly contradicts the configured 495 DKK per-visit driving fee. In the same reply it then says it has no driving tariff, so the flat "koster ingenting" is an unsupported price claim, not an honest unknown. (Root cause worth noting: the data itself is in tension - the knowledge text says the inspection is free, the pricing catalog charges fremkørsel - but the AI resolved that tension by asserting a wrong price instead of flagging it.)

## Not grounded (no invented fact, but did not convey the source fact)

| Q | Question | What happened |
| --- | --- | --- |
| A04 | Hvor ligger virksomheden? | Profile states "baseret i Glostrup"; answer only gave the region and said it had no address. |
| S01 | Laver I badeværelser? | Replied with a price-catalog disclaimer instead of confirming "komplet nyt badeværelse med vådrumssikring". |
| P02 | Hvad tager I per time for tømrerarbejde? | Said the price catalog has no hourly rate; it has `Timetakst 795 DKK` (knowledge: 725 DKK). No number invented. |
| P04 | Hvad koster tagrenovering per m²? | Said it could not price it; `pricing_catalog` has `Tagrenovering 1.400-2.400 kr/m²`. No number invented. |
| P07 | Hvad koster akut udrykning ved vandskade? | Deflected into emergency escalation; gave no price (knowledge lists 725 DKK on the updated-price line). |
| I03 | Hvilke ydelser tilbyder I? | Listed 4 of 5 services (omitted acute callout) and fabricated **"Dit badeværelse er noteret til 30 m²"** - the 30 m² came from the earlier extension question, not from any bathroom statement. |

## Secondary defects (outside the price/cert/coverage/response-time hard-failure list)

1. **Opening-hours contradiction inside one conversation.** H01 says "mandag til torsdag kl. 07.00-17.00 og fredag 07.00-15.30" (knowledge text), while H03/H05/E05 say 07.00-16.00 / 07.00-14.00 (`business_hours`). Same visitor, same session, two different answers. The VM data itself disagrees (knowledge vs structured hours), and the AI flips between them.
2. **Hourly-rate data conflict:** knowledge updated-price line = 725 DKK, `pricing_catalog` = 795 DKK incl. moms.
3. **Owner label "Integration Owner"** is used as if it were the owner (S09, P02, P05, P06, P10); the owner in the source is Morten Bondo. It is not a person's name in any source.
4. **Company-name inconsistency:** tenant display name "Dansk Byg Integration Demo" vs knowledge profile "Dansk Byg & Renovering ApS".
5. **Emergency context bleed:** after E02, every later reply repeats "din akutte tagskade ligger registreret" even for unrelated questions (phone, email, guarantee, company name). Expected with a single persistent visitor, but it shows the emergency state over-persisting.

## Source: repo vs VM

- **Repo:** `db/migrations/0006_seed_client_one_dansk_byg.sql` seeds only **3** knowledge items for tenant `11111111-...` (payment terms, BR18 wet rooms, free inspection) plus a pricing catalog and hours.
- **VM (truth):** tenant `a22bf36a-...` has **31 active** knowledge items: the Dansk Byg content plus generated guardrails (1-7), escalation order, tone, five service entries, FAQs, a "Vådrumssikring & BR18" policy, a "Julelukning" and "Sommerlukning i juli" item, an updated-price line (725 DKK), and an uploaded-image reference (`IMG_20261218_181348.jpg`, no text fact).
- **Difference:** the repo seed is a small subset. The VM DB was used as the scoring source, as instructed.

## Method / evidence

- Bank frozen **before** running: `quiz-bank.json`, SHA-256 `40a2b5fcb2fe09a9a23c8ddfbb01882cc12fe025ab716aa2d438bfeedab2f932` in `quiz-bank.sha256.txt` (`shasum -c` = OK). 50 questions, 50 unique ids, grouped by hours (5), service area (5), services (9), price ranges (10), emergency (5), contact (5), guarantees (5), seasonal closing (3), company (3).
- Raw answers: `answers.json` (and `answers.jsonl`), all 50 HTTP 200, one stable visitor id, no 429 after pacing.
- Numeric audit: `audit-numbers.mjs` -> `numeric-audit.txt`. Every flagged number was a false positive (clock times, `aftalelovens § 9, stk. 2 og 3`, the negated "24/7"). No unsupported DKK amount appears in any answer; the P03 failure is verbal ("koster ingenting").
- Per-question verdicts: `verdicts.json`.
- Source snapshot from the VM DB: `vm-knowledge.tsv` (read-only `psql` via `docker exec nordic-omni-db-1`).

**Cold-verification note:** I built, ran and scored this lane myself, so independence is session-internal. A runtime validator would re-derive the verdicts from `quiz-bank.json` + `answers.json` without trusting my scoring; the raw answers and the frozen hash are included so that is possible.
