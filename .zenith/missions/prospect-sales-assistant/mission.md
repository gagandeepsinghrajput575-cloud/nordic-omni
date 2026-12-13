# Prospect Sales Assistant Implementation Plan

**Goal.** Take a Danish contractor from personalized Loom to a grounded demo setup, test call, offer decision and, when appropriate, a continuous SMS conversation with Scalix Elite.

**Architecture.** Give prospect sales its own explicitly selected profile, data and actions. Keep the authenticated owner operations assistant and homeowner receptionist in their existing roles. Persist only the prospect context needed to run the journey and use the same authorised record for chat, agency review and SMS.

**Stack.** Next.js, React, TypeScript, Zod, PostgreSQL, Python/LiveKit, the existing inference and follow-up boundaries, and Zenith inline validation.

## Existing entry points and constraints

- The public showcase mounts OwnerAssistantPreview and ShowcaseIntroVideo. The signed-in portal also uses OwnerAssistantPreview in its separate onboarding mode. The public API currently sends recent turns and a draft for model inference. A separate pricing review route records requests. Neither a completed demo chat nor a pricing review is membership or payment.
- The homeowner receptionist receives its prompt in agent-worker/agents/customer_agent.py. Test-call configuration must stay isolated from live business rules, call routing, and other prospects.
- Existing scheduling has consent and delivery controls for homeowner quote follow-ups. Reuse applicable queue mechanics, with a distinct prospect-sales purpose. An in-memory SMS dispatch row is not proof of provider delivery.
- Leave the active checkout changes in place. Use synthetic prospects, sandbox delivery and a disposable database for proof. Record production, provider and payment dependencies explicitly.
- Pricing, offer terms, real provisioning and SMS credentials must come from authorized sources. The model can propose wording and next actions. Server checks decide access, price, consent, offer acceptance, real-world actions and delivery.

## Principles and reasons

| Principle | Core behavior | Why |
|---|---|---|
| Relevance before inference | Lead with a verified website observation, label prefilled facts and let the owner correct them. | The prospect can see the research and avoid acting on stale information. |
| Minimum viable setup | Ask one question at a time, confirm work type, coverage and intake requirements. Offer taps, typing and Danish speech where supported. | A busy contractor can finish quickly and the test call can prove something specific. |
| Approach close | Ask what the owner needs to see before using the service with real customers and record their exact criterion. | Discovery has an observable next step and the handoff keeps its context. |
| Alternative close | Offer two relevant supported paths, with a way to answer freely or pause. | It reduces typing and leaves the owner in control. |
| Puppy dog close | Let the owner run a test based on their own intake rules and see the observed output. | A real product interaction provides evidence before purchase. |
| Because | Give the practical reason for each material question. | It makes the ask easier to understand and avoids needless questions. |
| Feel, felt, found | Acknowledge the specific concern and use approved proof or a test. | It gives the buyer an answer they can verify without fabricated social proof. |
| Ben Franklin | Compare real options against the owner's priorities when they're deciding. | The buyer can see the operating trade-offs in plain language. |
| Honest fit | If the current process works, focus on the problem the owner actually has. | It avoids pitching capabilities they won't use. |
| Sharp angle | Ask whether resolving a specific blocker would address the concern. | It distinguishes an actionable objection from a more general hesitation. |
| Respect clear intent | Skip the numerical close and last-minute pressure. When a buyer pauses or declines, honour it. | It preserves trust and makes explicit acceptance meaningful. |
| One cross-channel memory | Retain confirmed facts, the last useful action, unresolved question and requested asset, with provenance. | A text, human callback and web chat can resume the same conversation. |
| Buyer-controlled economics | Use editable assumptions, calculate on the server or in pure code, distinguish time, revenue and gross profit. | Buyers can verify the numbers and no fabricated return is presented as fact. |
| Follow up with a reason | Fulfil requested assets, prioritize unresolved objections, remind only under a matching permission and stop on reply, pause, acceptance or opt-out. | Every message has a purpose and respects the relationship. |

## Work sequence

1. **Profiles and response contract.** Split public demo sales from operational owner help and caller intake. Give the sales profile explicit setup, test, objection, fit, offer and pause instructions. Preserve shared preview boundaries and ensure caller profiles never receive prospect objections, negotiation data or internal margins. Define a small server-validated response shape for next question, suggested options and draft. Target the existing owner-assistant API and playbook. Validate both languages and stop intent.
2. **Walkthrough, quick setup and test proof.** Use the existing intro video and guide rather than creating competing navigation. Map Loom → walkthrough → short setup → test → sales. Use the receptionist-onboarding question catalogue where semantically appropriate. In a demo-scoped call session, pass only confirmed scenario rules and show observed intake output. Add mobile-accessible chips, keyboard flow, voice fallback and plain error states. Capture handset-width browser evidence and a recorded test transcript.
3. **State, offer and agency handoff.** Bind an expiring, unguessable prospect link to a single record. Store confirmed facts and limited summary, attach provenance, authorize all reads and writes, and preserve typed state on refresh. Reuse pricing review for human decisions. Build explicit review, acceptance and onboarding continuity using trusted terms. Reject price injection, stale offers and duplicate submissions. Offer and accepted scope come from the server. An unconfigured billing or provisioning route remains visibly unavailable.
4. **Proof cards and economics.** Build test summary, editable time and gross-profit scenarios, approved proof links and a review card. Use 6 × 20 minutes = 2 hours/week and DKK 25,000 × 30% = DKK 7,500 as labeled examples. Reject invalid or incomplete inputs without replacing them with invented figures. Benchmark grounded Nordic product UI, reuse existing token palette and typography, keep cards compact, provide 44px targets and reduced motion, and verify small-screen overflow and focus.
5. **SMS and callbacks.** Extract a compact shared brief from the conversation. Draft from the strongest evidenced unresolved topic, or fulfil a requested approved asset. Keep initial demo-link request separate from marketing permission. Eligible paused prospects get a next Danish business-day draft. A later draft requires fresh value or an agreed date. Recheck authorization, consent and current state at send time. Deduplicate, pause sequence on replies and use an agency review queue before enabling live automation. Replay provider receipts and inbound replies with sandbox fixtures. Human handoffs carry the latest confirmed facts and question.
6. **Independent verification and closeout.** Exercise public showcase, signed-in owner path, test call, offer acceptance, agency queue and SMS in a disposable environment. Record stage completion, paid clients per 100 cold-call conversations and time per paid client. Treat 10% demo and 20–30% call as assumptions. Run a callback and SMS holdout after the product is ready and the user has authorised the campaign.

## Contract and gates

Each assertion lives in contract/ and has one owning work task. See tasks.md for implementation, validation and gate dependencies. Live SMS, billing and carrier verification require a configured approved environment. A test double is labeled as simulated evidence and does not certify a live integration.
