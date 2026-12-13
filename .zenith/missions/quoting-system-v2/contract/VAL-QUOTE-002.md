# VAL-QUOTE-002: VAT-inclusive consumer prices

Surface: public UI + quote and chat API + voice tool.

Needs: QUOTE-001; mixed internal net-cost fixture.

Behavior: 25% VAT applies exactly once to every consumer line, add-on and total. Public serialization omits internal ex-VAT cost fields and private margins.

Evidence: Public API, mobile browser and voice observations with exact independently calculated amounts and no internal ledger leakage. Save raw observations under `evidence/VAL-QUOTE-002/`.

Fail: A consumer sees net values, double VAT, or a mismatched total.
