# VAL-RATE-001 - Demo rate card seed and knowledge conflict report

- Date: 2026-12-19
- Repo: `/Users/gaganrajput11/the final form`
- Tenant: `11111111-1111-4111-8111-111111111111` - Dansk Byg & Renovering ApS (`dansk-byg`, `workspace_type=demo`)
- Database: local PostgreSQL `127.0.0.1:54330/nordic_omni` (admin connection from `web/.env.local`)
- Files owned by this lane: `web/scripts/seed-demo-rate-card.ts`, this report. No existing file was edited, no VM or real client workspace was touched, nothing was committed.

## 1. What was run

`web/scripts/seed-demo-rate-card.ts` was written and executed against the local demo tenant.

Behaviour:

- Refuses any tenant whose `workspace_type` is not `demo` (checked again with `FOR UPDATE` inside the write transaction).
- Merges the canonical entries by `id`, so existing demo catalog ids (`trade-01`, `proj-bath`, `callout-urgent`, ...) are preserved and updated rather than orphaned.
- Writes `tenants.pricing_catalog` as a real JSONB array through `tx.json(...)`.
- Updates `tenants.hourly_rate_dkk` only if that column exists. **It does not exist in this database**, so the card's hourly rate comes from the catalog entry `trade-01` (`Timepris håndværker`).
- Prints the before and after JSON and a `changed:` flag.
- Optionally loads `web/src/lib/pricing/rate-card.ts`, formats the card and runs `findRateCardConflicts` over active `knowledge_items`.

Idempotence evidence:

```text
run 1 (normalizing a previously double-encoded jsonb value): changed: true
run 2: changed: false
run 3: changed: false

psql: select jsonb_typeof(pricing_catalog), jsonb_array_length(pricing_catalog) ...
array|11
```

## 2. Seeded rate card

| Concept | Value | Catalog id |
| --- | --- | --- |
| Timepris | 795 kr./time inkl. moms | `trade-01`, `trade-02` |
| Fremkørsel | 495 kr. per besøg inkl. moms | `rate-callout` |
| Minimum fakturering | 2 timer (1.590 kr.) | `rate-minimum` |
| Aften/weekend | x 1,5 af timepris (1.192,50 kr./time) | `rate-after-hours` |
| Materialepåslag | 15 % | `rate-material-markup` |

Services:

| Service | Span (incl. VAT) | Unit |
| --- | --- | --- |
| Komplet nyt badeværelse (inkl. vådrumssikring) | 95.000-165.000 kr. | fixed |
| Tagudskiftning (tegl/betontagsten inkl. undertag) | 1.800-2.800 kr./m² | per m² |
| Tilbygning / udestue | 22.000-32.000 kr./m² | per m² |
| Akut udrykning (vandskade / tagskade / storm) | 4.500-9.500 kr. | callout |
| Køkkenmontering & tilpasning | 28.000-75.000 kr. ekskl. elementer | fixed |

Full seeded catalog (all 11 entries, shown in canonical order; JSONB normalizes object key order in storage):

```json
[
  {
    "id": "trade-01",
    "service": "Timepris håndværker",
    "price_dkk": 795,
    "unit": "time inkl. moms",
    "vat_included": true,
    "estimate_model": "per_hour",
    "estimate_min_dkk": 795,
    "estimate_max_dkk": 795
  },
  {
    "id": "trade-02",
    "service": "Murer & flisearbejde",
    "price_dkk": 795,
    "unit": "time inkl. moms",
    "vat_included": true,
    "estimate_model": "per_hour",
    "estimate_min_dkk": 795,
    "estimate_max_dkk": 795
  },
  {
    "id": "rate-callout",
    "service": "Fremkørsel",
    "price_dkk": 495,
    "unit": "per besøg inkl. moms",
    "vat_included": true
  },
  {
    "id": "rate-minimum",
    "service": "Minimum fakturering",
    "price_dkk": 1590,
    "unit": "minimum 2 timer inkl. moms (2 × 795 kr.)",
    "vat_included": true
  },
  {
    "id": "rate-after-hours",
    "service": "Aften- og weekendtillæg",
    "price_dkk": 1192.5,
    "unit": "time inkl. moms (1,5 × timepris, aften/weekend)",
    "vat_included": true
  },
  {
    "id": "rate-material-markup",
    "service": "Materialepåslag",
    "price_dkk": 15,
    "unit": "% påslag på materialer (15 %)",
    "vat_included": true
  },
  {
    "id": "proj-bath",
    "service": "Komplet nyt badeværelse (inkl. vådrumssikring)",
    "price_dkk": 130000,
    "unit": "vejledende overslag inkl. moms (95.000-165.000 kr.)",
    "vat_included": true,
    "estimate_model": "fixed",
    "estimate_min_dkk": 95000,
    "estimate_max_dkk": 165000
  },
  {
    "id": "proj-roof",
    "service": "Tagudskiftning (tegl/betontagsten inkl. undertag)",
    "price_dkk": 2200,
    "unit": "kr. pr. m² inkl. moms inkl. stillads (1.800-2.800 kr./m²)",
    "vat_included": true,
    "estimate_model": "per_square_meter",
    "estimate_min_dkk": 1800,
    "estimate_max_dkk": 2800
  },
  {
    "id": "proj-extension",
    "service": "Tilbygning / udestue",
    "price_dkk": 26000,
    "unit": "kr. pr. m² inkl. moms (22.000-32.000 kr./m²)",
    "vat_included": true,
    "estimate_model": "per_square_meter",
    "estimate_min_dkk": 22000,
    "estimate_max_dkk": 32000
  },
  {
    "id": "callout-urgent",
    "service": "Akut udrykning (vandskade / tagskade / storm)",
    "price_dkk": 6500,
    "unit": "akut udrykning inkl. moms og 2 timers sikring (typisk 4.500-9.500 kr.)",
    "vat_included": true,
    "estimate_model": "callout",
    "estimate_min_dkk": 4500,
    "estimate_max_dkk": 9500
  },
  {
    "id": "proj-kitchen",
    "service": "Køkkenmontering & tilpasning",
    "price_dkk": 45000,
    "unit": "vejledende montering inkl. moms (28.000-75.000 kr. ekskl. elementer)",
    "vat_included": true,
    "estimate_model": "fixed",
    "estimate_min_dkk": 28000,
    "estimate_max_dkk": 75000
  }
]
```

## 3. Conflicts

### Dependency status

`web/src/lib/pricing/rate-card.ts` did **not** exist when this report was written, so `findRateCardConflicts` could not be executed. The seed script imports it dynamically, reports `DEPENDENCY MISSING`, and still completes. When the module lands, re-run:

```bash
npx tsx --env-file=web/.env.local web/scripts/seed-demo-rate-card.ts
```

### Manual analysis of active knowledge (28 items)

Knowledge text pulled read-only from `knowledge_items` (`tenant_id = demo tenant`, `is_active`).

| Concept | Rate card | Knowledge | Verdict |
| --- | --- | --- | --- |
| Timepris | 795 kr./time | `Opdateret pris: ... 725 DKK (change hourly rate to 725 kr)` | **Conflict: 725 vs 795** |
| Badeværelse | 95.000-165.000 kr. | `Hvad koster et nyt badeværelse? ... mellem 95.000 og 165.000 kr.` | Consistent |
| Fremkørsel / besøg | 495 kr. per besøg | `Gratis Uforpligtende Besigtigelse`, `Overslagsregel 2`, `Retningslinje 2`, `Kan jeg få et bindende tilbud med det samme?` | **Needs clarification**: "gratis" is about the inspection, but it can be read as a free visit. No literal "kørsel er gratis" line exists today. |
| Minimum 2 timer | 2 timer / 1.590 kr. | not stated | No conflict, knowledge is silent |
| Aften/weekend | x 1,5 | not stated | No conflict, knowledge is silent |
| Materialepåslag | 15 % | not stated | No conflict, knowledge is silent |

There is no knowledge line that explicitly says driving is free, so the "driving is free" example did not materialise in this data set. The free-inspection wording is the closest real risk.

## 4. Recommended knowledge corrections

1. `Opdateret pris: Tømrer & Bygningssnedker Timetakst, Murer & Flisearbejde Timetakst, Akut Udrykning (Vandskade / Tagskade / Storm)` - replace `725 DKK (change hourly rate to 725 kr)` with `795 kr./time inkl. moms` (and align the akut udrykning wording with the 4.500-9.500 kr. callout span). This is also the only line that still carries an editor instruction to the model.
2. `Gratis Uforpligtende Besigtigelse` and the three policy/FAQ lines that promise a free inspection - either state explicitly that fremkørsel på 495 kr. er inkluderet/waived for besigtigelse, or drop "gratis" and say the 495 kr. callout applies. Right now the AI has two defensible readings.
3. Optional completeness: add the minimum 2 timer, aften/weekend x 1,5 and 15 % materialepåslag to knowledge so the chatbot does not contradict the card by omission.

The bathroom FAQ already matches the seeded card and should be left alone.

## 5. Shared source table

Read-only inspection at 2026-12-19. "Reads the rate card" means the file imports `@/lib/pricing/rate-card` at the time of inspection; the module itself was still absent, so none of these imports could execute yet.

| AI surface | Reads `pricing_catalog` today | Reads the rate card now |
| --- | --- | --- |
| Customer chat - `web/src/lib/ai/customer-chat.ts` | Yes, line 571 (catalog) and line 593 (`hourly_rate_dkk`) | **Yes**, imports at line 2 and uses `parseRateCard`/`formatRateCardForAi` at lines 594-595 |
| Quote assistant - `web/src/lib/quotes/quote-assistant.ts` | Yes, line 239 (`getTenantPricingCatalogRecord`) | **Yes**, imports at line 24 and uses it at lines 267-268 |
| Co-pilot context - `web/src/lib/copilot/context.ts` | Yes, line 81 (`toCatalog(tenant.pricing_catalog)`) | **Partial**: imports at line 18 and declares `CopilotContextWithRateCard` at line 43, but the returned object observed at line 81 still only carries `catalog` |
| Agent worker tenant facts - `agent-worker/agents/customer_agent.py` | Yes, lines 253 and 919 (`tenant.get("pricing_catalog")`) | **No** |

The portal/agency pricing editors still write the raw catalog; they were not part of this read-only check.

## 6. Verification

```text
npx tsc --noEmit --strict --target ES2022 --module ESNext --moduleResolution Bundler \
  --esModuleInterop --skipLibCheck --types node --lib ES2022,DOM \
  web/scripts/seed-demo-rate-card.ts
-> 0 errors

npx tsx --env-file=web/.env.local web/scripts/seed-demo-rate-card.ts   (x3)
-> run 1 changed: true (jsonb normalization), run 2 changed: false, run 3 changed: false
-> DEPENDENCY MISSING: ../src/lib/pricing/rate-card
```

## 7. Notes

- `CODEX_GEMINI_LOG.md` was not updated: `AGENTS.md` normally asks for a handoff entry, but this lane explicitly forbids editing existing files. This report is the handoff record.
- The demo catalog had been written as a double-encoded JSONB string by an earlier write. The seed now writes a genuine JSONB array with `tx.json(...)`; the first run repaired the stored value.

## 8. Correction (2026-12-19, later)

The "could not be executed" note above was written before `web/src/lib/pricing/rate-card.ts` existed. After it landed, the seed script was re-run: the conflict check executes and reports **3 distinct contradictions** (deduplicated): the knowledge text's 725 kr. hourly rate against the card's 795 kr., and two service ranges on the same stale knowledge line. No other number is flagged.
