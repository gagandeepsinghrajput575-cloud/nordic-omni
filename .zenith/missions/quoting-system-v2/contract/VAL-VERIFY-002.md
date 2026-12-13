# VAL-VERIFY-002: Shared TypeScript/Python parity

Surface: public calculators and shared fixtures.

Needs: COST-001–007, applicable MEDIA assertions.

Behavior: Both runtimes return equivalent amounts, classification, attribution and rounding for shared fixtures including fallback and legacy profiles.

Evidence: Machine comparison of serialized output with zero differences and independently calculated fixture oracles. Save raw observations under `evidence/VAL-VERIFY-002/`.

Fail: Separate fixtures conceal behavior drift or comparison omits fields.
