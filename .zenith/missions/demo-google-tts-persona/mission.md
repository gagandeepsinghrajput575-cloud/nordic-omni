# Zenith Mission: Google Cloud TTS, Anti-Drift Persona, Refined Reviews & Demo Readiness

## Objective
1. Switch default TTS from Azure to **Google Cloud TTS** (`livekit-plugins-google` / Chirp 3 HD Danish & English voices) with safe fallback, preserving all existing repair & Azure unit tests.
2. Refine the **Google Review System** (`/review/[token]`) with warm, polite, non-pushy Danish copy AND a subtle, strictly optional, unbundled follow-up permission ask (*"as we add new finished projects to our website, may we occasionally send you a couple of examples to help you choose what fits your home?"*) compliant with Danish *Markedsføringsloven § 10*.
3. Harden the **Client Chatbot & Voice Receptionist Persona** (`prompts.ts`, `customer-chat.ts`, `customer_agent.py`) with strict anti-drift boundaries so weird, off-topic, trick, or adversarial prompts from business owners or testers can never pull the AI out of character, fabricate prices, or promise unconfirmed bookings.
4. Provide natural Danish renovation demo photos, a short-video walkthrough workflow, and a plain-English guide for running the AI live inside Google Meet while screen-sharing.
5. Verify everything via unit tests, `py_compile`, RLS & design-system scans, and deliver an exact Antigravity local verification + push handoff.

## Validation Contracts (VAL-*)
- **VAL-TTS-001:** `agent-worker/config.py`, `agent-worker/main.py`, and `agent-worker/requirements.txt` support Google Cloud TTS (`google:da-DK-Chirp3-HD-*`, `google:en-US-Chirp3-HD-*`) as the primary TTS provider when configured, gracefully falling back to LiveKit Inference without breaking `test_repair_contracts.py` or `test_azure_tts.py`.
- **VAL-TTS-002:** Agency UI (`PromptEditor.tsx`, `sound/page.tsx`, `api/telephony/sound/route.ts`, `lib/db/telephony.ts`, `lib/types.ts`) exposes Google Cloud Chirp 3 HD Danish & English voices as default options alongside existing voices.
- **VAL-REV-001:** `/review/[token]` uses warm, polite, natural Danish copy, maintains 100% neutral non-gated compliance, and offers a subtle, unchecked-by-default optional project-updates permission toggle that never blocks review submission.
- **VAL-PER-001:** Customer chatbot (`prompts.ts`, `customer-chat.ts`) and voice agent (`customer_agent.py`) include an explicit Anti-Drift Persona Shield and subtle, polite, optional follow-up permission phrasing.
- **VAL-TEST-001:** All sandbox Python tests (`test_unit_economics.py`, `test_everyday_agent_behavior.py`, new `test_google_tts_and_persona.py`), `py_compile`, RLS allowlist (10 files, 2 `adminSql.begin`), and CSS contracts pass 100%.
