# Progress and validation

Zenith inline mode. The detached runtime is unavailable. These checks were performed in this session.

| Contract | Status | Evidence |
|---|---|---|
| VAL-PROFILE | Partial | Fresh Next.js instance returned two Danish suggested replies and no replies to choose from for an English decline. Six existing showcase checks, receptionist prompt checks, and TypeScript passed. |
| VAL-DEMO | Partial | Browser completed three setup questions and restored them after reload. The API rejected an invalid body and unknown slug, then minted a room-scoped token containing exactly the three submitted answers. The worker has a dedicated tool-free demo branch and a three-minute time limit. A connected microphone call and observed intake summary remain unverified. |
| VAL-OFFER | Open | Durable prospect identity, trusted acceptance, and live onboarding continuity have not been implemented. |
| VAL-CARDS | Partial | Browser displayed 2 hours/week for 6 × 20 minutes, and DKK 7,500 for DKK 25,000 × 30%. Desktop at 1280px had no horizontal overflow. Mobile width and observed call summary remain open. |
| VAL-SMS | Open | Cross-channel memory, prospect campaign, and callback queue remain open. No SMS was sent. |

## Decisions

- Use an ephemeral browser test room for the public preview rather than the signed-in CRM-writing customer flow. The ephemeral room has no tools or CRM records.
- Browser session storage resumes setup in the same tab. This is not durable prospect identity for offers or SMS. Do not use this state to authorize those actions.
- Turbopack on port 3110 served the new routes after the previous watcher failure. The browser automation sandbox blocked standalone Chromium, but the in-app browser successfully completed the setup and estimates.
