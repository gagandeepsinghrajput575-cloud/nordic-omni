# Validation Contract

- **VAL-01 (Owner Book Write & Dedupe):** Phrases like `"Use this: Always include scaffolding on 2-story roofs"` or `"Remember this for tiles: We prefer Alfix Pro"` save to `public.knowledge_items` (`category = 'owner_preference'`) via RLS `withUser` and upsert by normalized topic/title without duplicating rows.
- **VAL-02 (Zero Collision Ordering):**
  - `"Learn from mistake on proj-bath: ..."` still routes to `quote_lesson_saved`.
  - `"Pause AI"` / `"I'm on holiday"` / `"Block tomorrow 10-12"` still routes to `routine_confirm_request`.
  - `"Build a quote for Mikkel: ..."` still routes to `owner_quote_builder`.
  - `"Use this Google review link: https://g.page/..."` still routes to `onboarding_capture`.
  - `"Use this supplier page https://stark.dk/..."` routes to `web_research` with `autoSave` when a URL is provided.
- **VAL-03 (No Wrong-Template Fallback + Auto-Research in Quote Builder):** `owner_quote_builder` never silently picks `templates[0]` for an unrelated out-of-the-blue job (e.g., green sedum roof when only bathroom template exists); it triggers `runLiveWebResearch` for unfamiliar scopes and attaches cited findings + 1-tap save.
- **VAL-04 (Autonomous Out-of-the-Blue Research in Copilot):** Technical/material/BR18 questions not covered by routine/CRM handlers trigger `runLiveWebResearch` when configured, and fail open to `null` (normal `engine.ts` flow) when search keys are unconfigured.
- **VAL-05 (Cross-Channel Parity):** `web/src/lib/db/chat.ts` and `agent-worker/services/db.py` load `knowledge_items` ordered by `priority desc` with category labels so `owner_preference` and `researched_resource` are visible to Website Chat, SMS/Messenger, and Voice AI.
