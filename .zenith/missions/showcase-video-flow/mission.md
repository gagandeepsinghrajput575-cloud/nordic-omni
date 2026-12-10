# Showcase video flow

Mode B inline, selected by Zenith doctor on 2026-12-08: provider/ACP adapters and credentials are absent. One agent performed implementation and verification.

## Scope inventory

- `/showcase/[slug]` opens a majority-screen intro only for demo workspaces and only when a video URL is configured.
- Intro plays inline, has native controls and captions, handles autoplay refusal, and closes on end, close, Escape, or skip.
- Closing leaves a replay button and a small localized replay guide; replay works.
- Changing `workspace_type` to `client` removes intro and dock.
- Video, poster, and subtitles accept public R2/CDN URLs with `{slug}` interpolation.
- Showcase shows actual workspace name, active knowledge count, configured catalog services, and operating hours only; fabricated view/call/lead metrics and default hours are removed.
- Mobile and desktop layout, reduced-motion behavior, and non-configured state.

## Environment and evidence floor

TypeScript compile plus focused existing showcase tests; source contract inspection. Real browser/device playback, R2 request headers, 4G transfer, poster frame 0, and Danish caption rendering require media assets and a configured public R2 origin, which are absent. Zenith runtime unavailable; Mode B evidence is single-agent and is not represented as independent validation.

## Non-functional requirements

Use existing design tokens, 44px minimum controls, `playsInline`, browser-native captions/controls, no animation when reduced motion is preferred, and no placeholder player when media is not configured.
