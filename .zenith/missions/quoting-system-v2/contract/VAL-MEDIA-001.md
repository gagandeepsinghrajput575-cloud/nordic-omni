# VAL-MEDIA-001: Pass 1 evidence and linked Pass 2 recapture

Surface: upload API + PostgreSQL + mobile browser.

Needs: PRIVACY-002/003 or approved local synthetic transport.

Behavior: First pass persists observations and specific gaps. Pass 2 requests 15–30-second captures including wetroom drain/threshold, attic underside, electrical panel OCR and stairs-to-curb as indicated, and attaches recapture evidence to the same tenant and inspection.

Evidence: Paired synthetic uploads and correlated DB records, mobile capture screens and cross-tenant rejection. Save raw observations under `evidence/VAL-MEDIA-001/`.

Fail: Generic recapture text, lost evidence lineage or another tenant can add media.

Explicitly verify the electrical panel instruction holds a three-second OCR shot inside the 15–30 second recapture envelope and uses the sanitized local OCR boundary in PRIVACY-002.
