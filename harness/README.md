# Local mission harness

A small, key-free mission runner that keeps the discipline of the Zenith loop
without its runtime: **contract first, one owner per assertion, evidence before
claims, and a gate that stays open until every promise is proven.**

No external model, API key or sub-agent is involved. The coding agent in the
session (Cline) does the work; this harness records and checks it.

## Why

- Zenith's runtime spawns worker agents over ACP, which needs a model
  credential (Claude, Codex or Hermes). This machine has none configured.
- The valuable part of Zenith is not the spawning, it is the loop: falsifiable
  assertions, ownership, evidence floors, honest closure. That part runs fine
  with one executor.

## Files

```
harness/
  run-mission.mjs        the runner (plain Node, no dependencies)
  template/              mission.md, brief.md, contract/, tasks.json
  missions/<slug>/       one folder per mission (scaffolded copies)
```

## Use

```bash
# 1. create a mission
node harness/run-mission.mjs --new fix-lead-parser

# 2. edit harness/missions/fix-lead-parser/
#    mission.md, contract/VAL-*.md, tasks.json

# 3. validate the contract (ownership, dependencies, cycles, required fields)
node harness/run-mission.mjs --dir harness/missions/fix-lead-parser --check

# 4. execute each task's `verify` command in dependency order,
#    capturing stdout/stderr to evidence/<task>.log
node harness/run-mission.mjs --dir harness/missions/fix-lead-parser --run

# 5. verdict table + closeout.md
node harness/run-mission.mjs --dir harness/missions/fix-lead-parser --report
```

## Rules it enforces

- Every `contract/VAL-*.md` must declare **Surface, Needs, Behavior, Evidence, Fail**.
- Every assertion has **exactly one** `work` task that owns it.
- `depends_on` must resolve and must be acyclic.
- A task passes only when its `verify` command exits 0; output is saved as evidence.
- An assertion is **PASS** only when all its owning tasks passed *and* produced evidence.
  Anything else is **OPEN**, and the closeout says so.

## What this harness is not

- It does not spawn independent workers or reviewers, so validation is
  session-internal. When a credential is available, the same contract can be
  replayed under the real Zenith runtime for independent validation.
