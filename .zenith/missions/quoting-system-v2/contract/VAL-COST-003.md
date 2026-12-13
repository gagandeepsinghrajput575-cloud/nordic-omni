# VAL-COST-003: Waste and gross-margin formula

Surface: TypeScript/Python calculators + persisted quote.

Needs: COST-002; same verified products and policy overrides.

Behavior: Standard materials use 1.10 and tiles 1.15 when no verified override applies. Target margin uses cost divided by one minus gross margin. Every priced line keeps source and quantity.

Evidence: Shared expected fixtures showing standard, tile, override, min charge, emergency and rounding. Save raw observations under `evidence/VAL-COST-003/`.

Fail: Waste/margin compounded incorrectly, attribution lost or markup substituted for gross margin.
