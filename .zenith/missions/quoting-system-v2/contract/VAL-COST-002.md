# VAL-COST-002: Verified net purchase cost at import

Surface: Cost Ledger browser + import/approve API + DB.

Needs: Gross-list, verified-net and unknown basis CSV fixtures.

Behavior: Verified net or documented gross-to-net discounts only become trusted material pricing. Unknown list prices remain staged for review. Approved rows preserve original basis, discount and supplier attribution.

Evidence: Upload/approval requests, operator view and approved ledger rows including Danish decimal quantities and discount examples. Save raw observations under `evidence/VAL-COST-002/`.

Fail: Gross list price silently becomes purchase cost or a guessed discount is applied.
