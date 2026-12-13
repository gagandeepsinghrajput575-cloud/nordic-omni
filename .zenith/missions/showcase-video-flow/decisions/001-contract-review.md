# Contract attack review

## Pass 1

- Found a missing requirement: the requested real R2 encoding, poster, subtitle track, and mobile 4G evidence need actual assets and a public origin. Kept those as explicit prerequisites and blocked evidence rather than claiming completion.
- Found the onboarding predicate requires `workspace_type` from the public tenant query; added it to the query and use its actual value.
- Found the page previously emitted invented 12/5/3 traffic counters and default 08:00–16:00 hours; removed them and made absent hours closed/unknown-safe.

## Pass 2

- Checked each request clause against the contract. Demo-only rendering, the replay guide, poster/captions, responsive sizing, and actual company data are represented.
- Contract 001/002/003 have distinct setup and evidence needs, so they stay separate. No validator can prove media playback without the missing file/domain; that target remains blocked rather than weakened.
