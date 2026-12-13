# VAL-QUOTE-004: Explicit acceptance of reviewed formal offer

Surface: browser + API + PostgreSQL.

Needs: Published contractor-reviewed offer and current draft fixtures.

Behavior: Only a current reviewed offer can be accepted through an explicitly labeled payment-obligation button. Acceptance binds the version once, rejects replay of stale authorization, and preserves tenant ownership.

Evidence: Browser and HTTP/DB traces for current, draft, expired, foreign and concurrent replay. Save raw observations under `evidence/VAL-QUOTE-004/`.

Fail: A draft or indication is accepted, stale amount can replace the signed version, or the button is ambiguous.

Verify authenticated human review, draft-to-publish transition and version authorship. Exact CTA is Godkend tilbud med betalingspligt. Required §8 disclosures include trader identity/CVR/contact, scope, total and payment terms adjacent to the CTA, and personalized pricing disclosure where applicable. Test ownership and direct API bypass separately.
