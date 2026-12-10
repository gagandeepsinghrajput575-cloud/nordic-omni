# VAL-MEDIA-002: Asbestos safety gate for pre-1990 materials

Surface: inspection schema + engine + UI.

Needs: Age/material evidence fixtures and official asbestos guidance.

Behavior: Insufficient verified evidence on potentially affected pre-1990 materials emits ASBESTOS_SUSPECT_LAB_TEST_MANDATORY, accounts for qualified sampling and keeps abatement workflow gated. OCR alone cannot clear a material visually.

Evidence: Exercise same scenario with absent, ambiguous and positive evidence, plus approved professional assay decision. Save raw observations under `evidence/VAL-MEDIA-002/`.

Fail: The model alone clears material or hazardous work can proceed while gated.

A repeated upload or OCR reclassification cannot clear an existing review gate. Record evidence provenance and qualified professional action separately from model observations.
