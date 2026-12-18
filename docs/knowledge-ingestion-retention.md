# Knowledge ingestion: classification and retention rules

This document is the reviewable contract for how a client website (plus Google
Business Profile text and supplied documents) becomes the AI receptionist's
knowledge. Code: `web/src/lib/ai/site-crawl.ts`, `site-normalize.ts`,
`knowledge-ledger.ts`, `coverage-check.ts`, `knowledge-audit.ts`, `brain.ts`.

## Pipeline stages

Inputs: the client website, Google Business Profile text (stored as a `notes`
source titled "Google Business Profile"), owner notes and pasted document text.
Only the website goes through crawl/normalize/extract; the other inputs are
compiled directly and audited against their own text.

1. **Crawl** (`crawlSite`): `robots.txt` (disallow rules + sitemap hints),
   `sitemap.xml` and sitemap indexes, then same-origin internal links in
   breadth-first order. Content-looking paths are prioritised, asset and
   non-content paths (login, cart, search, tags, feeds) are skipped. Default cap
   40 pages, depth 4. Fetches are injected; the production fetcher keeps the
   existing public-address guard, size cap and HTML content-type check.
2. **Normalize** (`normalizeSitePages`): removes script/style/iframe chrome,
   `nav`/`header`/`footer`/`aside`, and containers whose class/id/role says
   cookie, consent, newsletter, breadcrumb, menu, sidebar, social, banner,
   popup, etc. Headings, list items and paragraphs are preserved as blocks.
   Lines repeated on at least 60% of pages are treated as marketing boilerplate
   and dropped, unless they contain identity data (phone, email, address, CVR).
   Consent/copyright lines are always dropped; exact repeated lines within a
   page are dropped once.
3. **Extract** (`extractKnowledgeFacts`): every remaining heading and sentence
   becomes an atomic fact candidate with its source URL, page title and a
   verbatim quote (the quote is always a substring of the normalized page).
   Heading questions become FAQ facts with the following sentences as answer.
4. **Classify**: sentence patterns score into `identity`, `services`,
   `pricing`, `opening_hours`, `service_area`, `process`, `guarantees`,
   `policies`, `faqs`, `qualification`, `escalation`, `logistics`. The section
   heading refines the class; a fact that only inherits its heading is marked
   lower confidence.
5. **Retain**: see the retention table below.
6. **Merge/dedupe**: exact duplicates (normalized text) are merged and their
   source URLs combined. Near duplicates (same class, token Jaccard >= 0.85)
   are merged into the longer fact, sources combined, confidence raised.
7. **Conflicts**: two kept facts of the same class from different pages whose
   topics overlap (Jaccard >= 0.4) but whose numbers differ become a conflict.
   Both facts are flagged; the conflict is emitted as an uncertainty that names
   both sources and both values. No value is chosen.
8. **Compile** (`compileBusinessBrain`): the LLM receives the normalized raw
   sources plus the verified fact ledger and the conflict list. The system
   prompt forbids resolving conflicts or inventing facts. Locale handling is
   unchanged (`language` chooses the output language; `brainKnowledgeItems`
   keeps its `da`/`en` labels).
9. **Audit** (`auditBrainPayload`): every number in the compiled payload must
   appear in the source corpus; certification/guarantee/coverage/response-time
   claims must have support in the corpus. Unsupported items are removed and
   recorded as uncertainties with the removed value. Required safety guardrails
   are re-added if the model dropped them.
10. **Coverage self-check** (`scoreCoverage`): see below.

## Retention rules

| Situation | Decision |
| --- | --- |
| A customer could plausibly ask about it | **KEEP** |
| Structural boilerplate (nav, header, footer, sidebar, cookie/consent, newsletter, breadcrumb) | **DROP** |
| Exact duplicate of an already kept fact | **DROP** (sources merged into the kept fact) |
| Near duplicate (same class, >= 85% token overlap) | **DROP** (merged into the longer fact) |
| Page untouched for more than 3 years (sitemap/HTTP last-modified or a `/2019/`-style URL date) | **DROP** as clearly stale |
| Page untouched 2-3 years | **KEEP**, confidence capped at 0.6, marked `ambiguous_kept` |
| Ambiguous class (only inherited from a heading, or no clear pattern) | **KEEP** with a confidence marker and its source |
| Two sources disagree | **KEEP both**, flag the conflict, add an uncertainty with both sources |

Completeness beats brevity: anything that is not structural boilerplate, an
exact duplicate or clearly stale is kept, even when uncertain. Nothing is ever
generated - every fact and quote originates in a source document.

## Guardrails

- Prices, certifications, coverage, guarantees and response times are only
  usable when the exact number or claim keyword exists in the source corpus.
- Conflicting values are never averaged or guessed; they are surfaced.
- The payload schema (`BrainSchema`) is unchanged, so downstream consumers
  (approval, knowledge items, chat, voice) keep working. Compilation metadata
  (`sources`, `coverage`, `ingestion`) is additive.

## Coverage score method

1. Generate one question per kept fact from its class (price, hours, area,
   guarantee, policy, service, FAQ, qualification, escalation, logistics,
   contact), using the fact's own significant words as subject. Deduplicate,
   target 20-50 questions; pad from remaining facts if fewer than 20.
2. Evidence tokens per question: numbers first, then up to six non-stopword
   words from the source fact.
3. A question is **answerable** when all of its numbers appear in the compiled
   payload and at least half of the evidence tokens do.
4. Otherwise it is **listed as uncertainty** when at least one distinctive
   evidence token appears in the payload's uncertainties and at least one
   number or token matched.
5. Otherwise it is a **gap** (reported with its source URL).
6. `score = (answerable + listed as uncertainty) / total`, reported in the
   compilation warnings and returned as `BrainCompilation.coverage`.
