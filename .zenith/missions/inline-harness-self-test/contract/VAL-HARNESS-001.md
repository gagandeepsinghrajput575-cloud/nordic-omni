# VAL-HARNESS-001: mission structure is created

Surface: filesystem.
Behavior: `init` creates brief.md, mission.md, contract/, evidence/, attempts/, decisions/ and a tasks.json with empty assertions, tasks and verdicts. A second `init` with the same slug is refused.
Evidence: directory listing and the refusal output.
Fail: a missing directory, or an overwrite of an existing mission.
