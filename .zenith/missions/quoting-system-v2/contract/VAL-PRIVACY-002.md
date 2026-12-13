# VAL-PRIVACY-002: EU preprocessing and scrubbed keyframes

Surface: upload API + inference boundary.

Needs: Synthetic video/photo with faces, text, screens, audio and GPS metadata.

Behavior: Only EU-hosted preprocessing handles original media and emits audio-free keyframes with metadata removed and faces/screens/text obscured. Failure blocks dispatch.

Evidence: Actual synthetic upload and inspection of outbound bytes, OCR, metadata, stream list and transform failure. Save raw observations under `evidence/VAL-PRIVACY-002/`.

Fail: Raw media, audio, metadata or unredacted fixture reaches provider.

Perform any essential construction-marking OCR on the EU preprocessing host. Permit only sanitized typed evidence after filtering unrelated text, with no unredacted text frame sent downstream.
