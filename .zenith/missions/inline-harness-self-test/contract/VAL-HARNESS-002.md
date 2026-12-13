# VAL-HARNESS-002: the gate refuses unproven assertions

Surface: CLI.
Behavior: `gate` exits non-zero and names every assertion without a passing verdict. After `record ... pass` for each assertion, `gate` exits zero. `validate` rejects a task list with a missing contract, an unknown target, a duplicate owner, or a dependency cycle.
Evidence: captured command output before and after recording.
Fail: the gate opens while any assertion lacks a passing verdict.
