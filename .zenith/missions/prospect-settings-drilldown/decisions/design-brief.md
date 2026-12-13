# Design Brief — Settings Drill-Down Sub-Pages

## 5-Line Direction (Unslop Lock)
1. **Who:** Tradesperson / owner who wants a clean top-level Settings screen first, and real operational depth only when they choose to inspect it.
2. **Tone:** Calm, transparent Nordic workshop precision — no hidden magic, every rule, hour, and price inspectable.
3. **Contrast:** Same 5-token Workshop Graphite / Architectural Paper hierarchy (`--bg` -> `--panel` -> `--surface-raised`, `--line`, single `--accent-primary`).
4. **Layout:** Overview stays a clean 2x2 grid; clicking either bottom card transitions into a focused sub-page with a `← Back to Settings` header bar and URL query sync (`?view=settings&section=hours|knowledge`).
5. **Restraint:** Zero extra clutter on default Settings; single `SPRING_SOFT` page swap; zero `transition-all`, zero raw hex, zero `Sparkles`, 44px touch targets.

## Sub-Page Architecture
1. **Sub-page A: `Opening hours & call routing` (`section=hours`)**
   - Header: `← Back to Settings` button + page title + `Edit via AI Assistant` secondary action.
   - Card 1: **7-day Opening Hours** (Mon–Sun interactive preview matching `HoursForm.tsx` with Open/Closed toggle and time range, clearly marked as interactive preview).
   - Card 2: **Call Routing & Escalation Rules** (During business hours, After hours & weekends, Urgent / emergency escalation rules).
   - Card 3: **Business Handoff, Broadcast & Auto-Review** (Owner contact handoff details, live operational notice example read aloud by the AI, and Auto-Review Mode toggle preview).
2. **Sub-page B: `What your receptionist already knows` (`section=knowledge`)**
   - Header: `← Back to Settings` button + page title + `Edit via AI Assistant` secondary action.
   - Clean 3-tab sub-bar (`Knowledge Base` | `Price List` | `AI Profile & Quote Rules`):
     - **Knowledge Base:** Learned website facts + structured receptionist onboarding topics (Job types, Service area, Pre-visit screening questions, Pricing & booking guardrails), each with status badge and link to adjust in AI Assistant.
     - **Price List:** Approved trade price catalog preview (Hourly rate, Call-out fee, Site visit, Disposal/handling) with explicit guardrail: *"The AI only quotes prices from your approved list. It never invents a price."*
     - **AI Profile & Quote Rules:** Greeting script preview, core instructions/boundaries, and custom quote measurement rules (e.g., Bathroom renovation, Kitchen site visit).
3. **Owner Guide Update (`PortalGuide.tsx`)**
   - Keep the crisp 6-chapter arc; enrich Chapter 6 (`6 · Settings & app`) copy and `tryIt` prompt to explicitly point out that clicking **Opening hours & call routing** or **What your receptionist already knows** opens the full schedule, pricing, knowledge base, and AI profile.
