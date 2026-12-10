# Closeout

Date: 2026-12-08. Mode B inline, single-agent implementation and verification.

| Assertion | Verdict | Evidence / reason |
|---|---|---|
| VAL-SHOWCASE-001 | blocked | `docs/showcase-video.md` documents the required R2 setup, but this workspace has no video/poster/VTT asset or R2 origin. TypeScript compilation passed; actual playback/mobile 4G not proven. |
| VAL-SHOWCASE-002 | partial | Public lookup now returns persisted `workspace_type`; the component gates the video and dock to demo workspaces. No DB/browser environment is configured for a cold persisted transition. |
| VAL-SHOWCASE-003 | partial | Fabricated traffic counts and default business hours removed; company name/active knowledge and configured catalog are sourced from real tenant records. Tenant city is not stored in this schema and is deliberately not invented. Real DB comparison unavailable. |

## Commands

- Zenith doctor: partial → Mode B.
- `npx tsc --noEmit`: passed.
- `node --import tsx --test test/showcase-elevenlabs.test.ts`: passed (21 tests).
- `npm test`: blocked by sandbox `EPERM` opening the `tsx` IPC pipe.
- Direct full Node test runner: attempted; database environment variables and localhost socket permission are unavailable, so suite is blocked.
- `git diff --check`: passed.

## Remaining evidence

Upload and encode a per-prospect MP4, export its frame-0 poster and Danish VTT, set the three `NEXT_PUBLIC_SHOWCASE_VIDEO_*` URLs, configure R2 CORS/content types, then run desktop/mobile real-browser tests and an actual 4G check. Add a tenant city field if city must appear as a first-class business fact.
