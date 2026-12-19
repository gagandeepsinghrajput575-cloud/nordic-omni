# VAL-MIG-001: Migration 0051 is in production and the owner switch is verifiably live

Surface: VM (production DB + portal)
Needs: operator approval (migration was applied 2026-12-18 14:32 UTC with that approval)
Behavior: 0051_owner_reception_toggle.sql is applied in production; an owner can toggle
  reception mode on their own tenant, and a non-owner (demo viewer) is still rejected.
Evidence: the applied-migration check, plus a live toggle request as owner (accepted) and
  as a demo/read-only session (rejected, readable error), with before/after values.
Oracle: the DB trigger/functions from 0012/0015/0026 narrowed by 0051.
Fail: migration absent; owner toggle rejected; non-owner accepted.
Scope: reception_mode and the handoff phone only.
