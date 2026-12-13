# VAL-QUOTE-003: Overrun alert against contractor reviewed estimate

Surface: contractor workflow + PostgreSQL.

Needs: Reviewed estimate and revised bill fixtures.

Behavior: An overrun beyond 15% triggers a visible, persisted internal warning tied to the reviewed estimate version and compared on the same price basis.

Evidence: Real operator request/browser and DB observations at just below, exactly and above threshold, including replay. Save raw observations under `evidence/VAL-QUOTE-003/`.

Fail: AI indication is the baseline, no alert above threshold, or retries produce duplicate alerts.

Trigger and record the warning before finalization or work continuation when a forecast or revision crosses the threshold.
