# What we did today (18 December 2026) - in simple words

This is a plain-language diary of one very long day on NORDIC-OMNI / Scalix.
The technical handoff (`docs/kilo-handoff-2026-12-18.md`) and the shared agent
log (`CODEX_GEMINI_LOG.md`) have the exact file names and commands; this file
explains the same work without jargon.

Short version: the whole product got a deep clean-up, the phone app got much
easier to use, the demo system became one click, and everything was deployed to
the live server and checked.

---

## 1. The phone app finally feels like a phone app

Before: buttons were too small to tap comfortably, the header was tall, the
language switcher took too much room, and the AI chat box was cramped.

Now:

- Every button and link has a proper tap area (44px - the size fingers need).
- The header is shorter; the language pill is compact but still easy to hit.
- The AI assistant opens as a full-width panel at the bottom that rises above
  the phone keyboard, so you can see what you type.
- The guide opens as a bottom sheet, and the "theater" demo looks clean on a
  phone (solid background, big tabs, no fake mouse cursor on touch screens).

## 2. The home screen (Today) was redesigned

- A greeting that changes with the time of day ("Good evening, Morten").
- Exactly one emergency row, which jumps straight to the open emergency cases.
- Exactly two big numbers: booked appointments and total callers. Both are
  clickable and open the matching column in the pipeline board.
- A notifications list, and an "install the app" card that stays dismissed
  once you close it.
- On phones, a bottom bar: Home, Callers, Assistant, Quotes, More.
- "Lead score" was renamed to "lead quality" - and the number comes first,
  because people read the number first.
- The receptionist card now has a real on/off switch (see section 19).

## 3. The assistant can "see" the page you are on

Without taking a screenshot, the assistant reads the current page address and
the visible text (headings, labels, form fields) and strips sensitive things
like passwords and card numbers. It is capped in size so it stays fast.
Photos you upload now really reach it too: it can read an inspection photo and
use it in a quote draft - and it refuses another company's photo.

## 4. Small words, explained

A glossary with 13 tricky trade words, in Danish and English, shown as a "?"
next to the word where it appears. Also, "Simulator" was renamed to
"AI receptionist" everywhere people see it (the web addresses did not change,
so nothing broke).

## 5. Review links stopped lying

The old screens said review invites were sent automatically. They are not -
there is no email or SMS channel wired for that yet. Now the assistant asks
first ("Should I prepare the review link?") and only prepares it when you say
yes. It can also mark a finished job as complete.

## 6. The agency side got an assistant everywhere

A small AI launcher sits on every agency page (hidden on the login page) and
opens the Command Center with Cmd/Ctrl+K.

## 7. The website chat widget was hardened

It now matches the portal's look and themes, only accepts safe colour values,
carries the theme into the embedded frame before it paints, ships an updated
install snippet, caches its script sensibly, and supports screen readers and
keyboard use (focus trap, focus restore, proper modal attributes).

## 8. Everything in both languages

We took 72 screenshots (phone size) across every page and tab in Danish and
English. No raw translation keys ("portal.title.xyz") or "undefined" anywhere.
We fixed the leftovers we found: untranslated enum labels, English titles on
the Danish AI profile page, a Danish fallback, a meter label, and the agency
preview banner. Long customer texts in a lead are translated when you read
them (not stored), cached after the first time, and fall back to the original
if the translation service fails.

## 9. Emergency cases are safer

The "Open case" rows on Today only *open* a case - they never write anything.
Resolving asks for confirmation, and the count and the list always agree
(same rule behind both). Old links to an already-finished case say so and offer
a way back.

## 10. The receptionist switch and handing calls to you

- Owners can turn the AI receptionist on or off, and set the phone number it
  forwards to. This needed a small database change, which was applied to
  production at 14:32 UTC **with your approval**.
- When the receptionist forwards a call to a human it now checks that a real
  phone number and forwarding exist, respects after-hours settings, records a
  callback if forwarding fails, and tells the caller - instead of pretending.

## 11. Speech pacing

Long sentences are read a little slower, with short pauses between sentences
and clauses. It is clamped so it never becomes painfully slow, and it returns
to normal afterwards. The prompts also ask for short, punctuated sentences.

## 12. Suggested prompts sound like you

The example questions were rewritten as things you would say *to* the
assistant ("Help me improve you: ...") instead of the assistant speaking as
"me". A test enforces that, in both languages.

## 13. The assistant tells the truth about quotes

It loads the real state of your written offers, so it can no longer deny that
you accepted one. Saved files use relative paths instead of a developer's
laptop path. It is locked to the language of the conversation, and long
answers are trimmed at sentence boundaries.

## 14. No more double-counted prices

Asking the same price question twice within ten minutes reuses the first
estimate instead of creating another customer, another project and another
estimate. This came from real data: three identical asks created three
projects and inflated the pipeline from 2.2M to 2.9M DKK in one day.

## 15. The demo pipeline became one click

- One endpoint seeds a demo workspace with a lead, quotes and a finished job -
  and doing it twice changes nothing (idempotent).
- Whole-website knowledge ingestion: it reads a site, normalizes it, checks
  coverage, and audits the result.
- Screenshot captures for the demo - and a loud check that the agency banner
  never appears in a customer's view.
- The pipeline board can be wired for the video workflow.

## 16. Demo links open the real portal

A `/showcase/<slug>` link now opens the actual portal in read-only demo mode,
through a signed link that expires after four hours. In that mode you cannot
change anything (the chat API refuses), and no agency banner is shown - it
looks like the client's own app.

## 17. Claims now match reality

Customer-facing text says Danish and English only, gives indicative price
ranges instead of promises, treats a visit as a request (not a booking),
describes owner-reviewed pricing, gives 112 safety guidance, and does not
promise a review link is "sent" when delivery depends on the provider.

## 18. Photos are really analysed

The image inspector runs with EU data handling and zero retention, and the
reply says what it actually read from the photo - and what it could not. The
canned "I saved it" acknowledgement is gone.

---

## Later in the day (this session)

## 19. The receptionist switch on the home card

The on/off switch existed only for "real" workspaces - in demo and preview
views the home card showed a static badge. Now it is a real switch on the AI
Receptionist card (no pill, no big button): grey when off, accent when on, with
a plain status line ("New calls go to your phone" / "It answers new calls").
Tested on a 390px phone screen: on -> off -> on, and the change survives a
reload.

## 20. Creating a workspace was broken - fixed

When you created a new client workspace from the agency screen, the system
silently tried to create the owner account **twice**, the database said "that
email already exists", and the whole workspace creation rolled back. Now the
owner is created exactly once, and a test guards it.

## 21. Demo views translate again

In a demo link the page is in English but the chat bubbles stayed Danish and
showed "Translation unavailable. Try again." Reason: the translation endpoint
refused demo viewers. It now allows them (it is a read-only text service) with
a rate limit, and the timeout was raised from 4 to 8 seconds. Verified: the
same page went from *every* bubble failing to English bubbles.

## 22. The 112 bug - fixed

When a gas/fire emergency came in *and* a call-out fee was configured, the fee
was added to the safety message and a price filter then replaced the whole
message - including "call 112" - with "I can't give a price". Now the fee is
added only after the price filter, and never in a life-safety emergency. A
test proves the 112 text survives.

## 23. The assurance section says only true things

The welcome page used to show "SOC 2 Type II", "99.99% uptime" and "primary
region Copenhagen". Those could not be backed. It now says what is true:
**customer data is stored in the EU on Google Cloud (europe-west1)**, GDPR-
minded handling, HTTPS plus encrypted disk storage, and nightly database
backups.

## 24. Fake features removed

"GEO tracking", "voice cloning" and the "ads builder" were only marketing
pictures - there was no code behind them. The two fake cards are replaced by
real capabilities (knowledge base, calendar & booking), the "Klon" studio tile
is now "Dansk & engelsk", and the dead command words are gone.

## 25. Everything good is safely in git

433 files committed in one batch (with tests green: web 773/773, worker 213
passed / 5 skipped), including the seven database migrations that until now
only existed as untracked files. Left out on purpose: generated images,
screenshots, a 209 MB demo video, rendered video output, and a client's legal
documents.

---

## What is still open

1. **Repeatability:** run the demo pipeline three times in a row and prove it
   is green every time, with a frozen set of knowledge questions.
2. **Pricing:** your decision is 450 EUR/month without Google Business Profile,
   and 1,300 EUR for 3 months with it - the code still carries older numbers
   and needs to be reconciled.
3. **Deploy:** the fixes from this session (switch, translation, 112, copy,
   feature removal) are committed locally but not yet on the live server.
4. **Demo restrictions:** `/api/quotes/offers` also refuses demo views - same
   class of problem as the translation one.
5. **Language of AI replies:** a real call showed the AI answering in Danish
   to an English-speaking customer.
6. **Hourly rate:** the knowledge says 725 DKK, the price list says 795 DKK -
   one of them is wrong.
7. **Phone number:** the receptionist says it has none even though the owner's
   phone is stored.
8. **Security:** the seeded demo accounts still use the default demo password
   on the public site, and `/api/ai/chat` does not yet verify that a workspace
   is a demo workspace.
