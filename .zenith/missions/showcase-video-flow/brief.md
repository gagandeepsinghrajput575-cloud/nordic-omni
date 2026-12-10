# Brief

User request: add the video player and landing flow on `/showcase/[slug]`: host 1080p30 H.264 (`-movflags +faststart`) on Cloudflare R2, provide a crisp frame-0 poster and Danish captions, open a large video popup for demo workspaces, dock a replay control and “Tap here” guide after close/end, support iPhone Safari and Android Chrome layouts, remove the intro after the workspace becomes a client, and show real company facts rather than placeholder values. User also requested running Zenith to check the work.

Implemented by this mission: configurable R2/CDN URLs, responsive demo-only intro modal, replay dock, translated replay guide, Safari tap-to-play fallback, real workspace type from the database, and removal of fabricated showcase traffic counts and default business hours.

Known input gaps: no video, poster, subtitle file, R2 domain/credentials, or city field exists in the current repository data. The app documents the required encoding and hosting setup. Playback and real-device 4G verification remain blocked until assets and an R2 public domain are configured.
