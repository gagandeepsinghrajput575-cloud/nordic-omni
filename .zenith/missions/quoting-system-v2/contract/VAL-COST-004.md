# VAL-COST-004: Age and work-specific contingency

Surface: TypeScript/Python calculators.

Needs: Typed property-age and work fixtures.

Behavior: Policy produces 10% cosmetic, 15–20% for 1970–2000 wet or kitchen renovations with at least 20% on MEP and 20–25% for pre-1960 apartments/villas. Unknown ages and conditions are explicit.

Evidence: Differential fixtures with threshold years and cosmetic/MEP variations. Save raw observations under `evidence/VAL-COST-004/`.

Fail: Model percentage overrides a mandatory floor or unknown is silently treated as modern.

Pin default decision precedence for age, explicit job scope and risk severity in a shared policy fixture before editing. Include unknown, pre-1960, 1960–69, 1970, 2000, post-2000 and overlapping cosmetic/MEP cases.
