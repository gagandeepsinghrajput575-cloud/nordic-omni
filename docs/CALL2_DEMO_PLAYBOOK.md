# Scalix Elite — Call 2 Standard Demo Procedure (Nordic-Omni)

**Target Duration:** 25–30 minutes  
**Rule #1:** Never hand a prospect an unguided `/portal` login before they sign. Run a guided screen-share of their branded workspace, and share **only** `/showcase/[slug]` during Section 05 so they can test the AI live.

---

## Phase 1: 10-Minute Pre-Call Setup Checklist

### A. Spin Up Their Branded Workspace (`/agency` → `Cmd+K`)
Run these exact commands in the Agency AI Command Center:

1. **Create tenant:**
   ```text
   /new <Company Name> owner "<Owner Name>" phone <+45...> email <owner@domain.dk>
   ```
2. **Ground the AI in their actual website (services, service area, hours, FAQs):**
   ```text
   /kb <slug> <Paste their real services, cities/postcodes, opening hours, and FAQs from their website>
   ```
3. **Set their natural Danish greeting:**
   ```text
   /greeting <slug> Hej, du har ringet til <Company Name>. Hvad kan jeg hjælpe dig med i dag?
   ```
4. **Add any boundary rule from their website (e.g., what they do NOT do):**
   ```text
   /prompt <slug> <e.g. Vi udfører ikke hvidevarereparationer eller uden for Storkøbenhavn.>
   ```
5. **Seed a realistic qualified lead so the CRM isn't empty:**
   ```text
   /lead <slug> Mikkel Hansen +4520112233 Badeværelsesrenovering 6 m2 i 1850 Frederiksberg
   ```
6. **Confirm showcase URL:**
   ```text
   /demo <slug>
   ```

### B. Verify Technical Health (2 Minutes)
- [ ] `web` server and `agent-worker` (LiveKit) are both running.
- [ ] Microphone permissions allowed in browser for `/showcase/[slug]` (test a 5-second "Hej" to confirm ~150ms barge-in and Danish audio).
- [ ] Do Not Disturb enabled on macOS; bookmarks bar and unrelated tabs hidden.
- [ ] Pre-seeded lead has: (1) a quote calculation, (2) a formal offer link (`/offer/[token]`), and (3) a completed job with a live neutral review link (`/review/[token]`).

### C. Open Exactly 5 Browser Tabs in Order

| Tab | URL | Used In | Purpose |
| --- | --- | --- | --- |
| **1** | `/portal/leads` | Section 02 | Branded Kanban CRM (before & after live call) |
| **2** | `/showcase/[slug]` | Sections 02 & 05 | Zero-telephony Danish AI Voice test room |
| **3** | `/portal/leads/[id]` | Sections 03, 04 & 06 | Qualified lead detail: DAWA address, media, offer, & neutral review link |
| **4** | `/portal/chat` | Section 04 (Closer) | Personal Client AI: `"Forklar prisen for Mikkel"` + `"Lær af fejl..."` |
| **5** | Prospect's real Google Business Profile + 1-page ROI Sheet | Sections 06 & 07 | Real local visibility observation + Call 1 numbers vs. 450 € (ca. 3.355 kr.)/mo |

---

## Phase 2: Minute-by-Minute Live Demo Runbook

### 01 — Audit Recap (Min 0–3)
- Share screen on **Tab 1 (`/portal/leads`)** only after recapping their Call 1 pain (missed calls + `X` hours/week on admin).
- Frame it as **one connected system**, not separate tools.

### 02 — AI Receptionist & Central CRM (Min 3–8)
- Point at the Kanban board: *"You're not supposed to sit here updating this yourself."*
- Switch to **Tab 2 (`/showcase/[slug]`)** and run a 45-second Danish call as a homeowner (e.g., *"Hej, vi skal have lavet et badeværelse på 6 kvadratmeter på Frederiksberg..."*).
- Hang up → switch back to **Tab 1 (`/portal/leads`)** → refresh so they see the lead, summary, and score land live.
- Mention `/chat/[contactId]` for evening website enquiries.

### 03 — Qualification & Site Media (Min 8–11)
- Switch to **Tab 3 (`/portal/leads/[id]`)**.
- Highlight: DAWA-verified Danish address/floor, scope/budget/timeline, and customer photos/videos (with automatic EU privacy redaction).

### 04 — Quotation Assistant, Approval & Self-Learning AI (Min 11–17)
- Stay on **Tab 3 (`/portal/leads/[id]`)**:
  - Show the unit-economics draft (sample figures — emphasize you calibrate with *their* real labor/material/margin numbers during onboarding).
  - Emphasize: **"Nothing goes out without your approval."**
  - Open `/offer/[token]` briefly to show the legally compliant Danish acceptance page (`Godkend tilbud med betalingspligt`) and PDF.
- Switch to **Tab 4 (`/portal/chat`)** — **The Closer Moment**:
  - Type: `Forklar prisen for Mikkel` → show the exact OK25 labor, materials, waste, overhead, and margin breakdown (contractor-only, never shown to customers).
  - Type: `Lær af fejl på proj-bath: Glemte bortskaffelse, læg altid 6500 kr til` → show that if they ever catch a pricing mistake, the AI saves it as a pricing lesson for future web, chat, and voice quotes, and you review it before it applies.
- Ask the script question: *"Compared to how you're doing that right now, how much time do you think something like this would save you?"* and **stop talking**.

### 05 — Let Them Test It (Min 17–21)
- Paste **Tab 2 (`/showcase/[slug]`)** into the Google Meet chat.
- Invite them to test their toughest customer scenario in Danish (including questions from their own website).
- If it nails it → *"That's a conversation you wouldn't have needed to touch."*
- If it stumbles → *"Good catch — that's exactly the kind of edge case we lock down in your 10-day configuration so it escalates to you instead of guessing."*

### 06 — Google Visibility & Reviews (Min 21–23 — Keep Under 90 Seconds)
- Switch to **Tab 5** (their real Google Business Profile) and state **1 verified observation**.
- Flip back to **Tab 3 (`/portal/leads/[id]`)** → point to **Neutral kundeanmeldelse** → open `/review/[token]` for 15 seconds.
- **Compliance framing:** Never pitch filtering out bad reviews (illegal under *Markedsføringsloven*). Frame it as: *"Every completed job automatically gets one clean, compliant link straight to Google—zero awkward chasing—while our team handles your Google profile and local SEO alongside it."*

### 07–10 — Financial Case, Rollout, 450 € Investment & Close (Min 23–30)
- Switch to **Tab 5 (ROI Sheet)**: walk through `X` hours/month saved + value of **just 1 extra project** vs. **450 € (ca. 3.355 kr.)/month** (no setup fee, no separate AI bills, 10-business-day rollout starting with overflow/after-hours).
- State the price cleanly, then **stop speaking** and let them respond.

---

## Phase 3: Top 5 Danish Contractor Objections (Quick Counters)

1. **"What if the AI gives a customer the wrong price?"**  
   *Counter:* "It never sends a binding price without your approval. It only gives a calibrated ballpark range based on *your* numbers, explains every krone to you privately in `/portal/chat`, and if you ever spot a mistake you tell it once—it saves the lesson and you review it before it applies."
2. **"Danish customers hate talking to robots."**  
   *Counter:* "They hate voicemail and never getting called back way more. And we start on overflow and after-hours calls only—calls you were going to miss anyway—so you only gain leads you'd otherwise lose."
3. **"Can we filter out 1–3 star reviews so they don't hit Google?"**  
   *Counter:* "No—review gating is illegal under Danish *Markedsføringsloven* and gets profiles penalized. Our system sends a clean, compliant link only after a job is marked completed, which safely multiplies your real 5-star reviews."
4. **"I don't have time to set up software."**  
   *Counter:* "You don't set up anything. You send us 3–5 past quotes and your hourly/material rates on our 30-minute onboarding call, and we configure, test, and launch everything within 10 business days."
5. **"450 € is a lot every month."**  
   *Counter:* "Compare it to a part-time office person at 18.000–25.000 kr./month—or just **one** extra bathroom/roof/VVS job you would've missed while on site. One extra job pays for several months."

---

## Phase 4: Backup Plan If Anything Glitches Live
- **Mic/WebRTC issue in `/showcase/[slug]`:** Immediately pivot to `/chat/[contactId]` (live Danish web chat + unit-economics quote) and say *"Let me show you the exact same AI engine on the website channel while we reconnect audio."*
- **Slow AI response:** Never apologize nervously—narrate what's happening (*"It's checking your DAWA address and cost ledger right now so it never guesses a price"*).
