# VAL-REVIEW-002: Neutral public-review path across ratings

Surface: public browser + review API.

Needs: REVIEW-001 and legitimate configured review URL.

Behavior: Every eligible customer sees the same option to publish a review regardless of rating, with the same response shape and interaction. No incentive or forced redirect.

Evidence: Browser and HTTP captures for every rating and no Google URL configured. Save raw observations under `evidence/VAL-REVIEW-002/`.

Fail: Any rating-dependent CTA, redirect, status, ordering or hidden link.
