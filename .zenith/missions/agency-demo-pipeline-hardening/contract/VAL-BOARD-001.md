# VAL-BOARD-001: One real lead runs through the Windows board end to end

Surface: CLI (board) + VM
Needs: Windows host, leads.env credentials (YouTube credentials optional for publish)
Behavior: From the board with webBaseUrl on the VM: assets -> demo -> screens -> film ->
  publish for one real lead. Publish may be a dry run only if YouTube credentials are
  absent, and the report must say so. Stage seconds are recorded.
Evidence: the board log + the produced artifacts per stage + stage timings.
Oracle: loom-engine/windows-kit/lead_pipeline.py behavior.
Fail: any stage needing manual repair; publish claimed but only dry-run.
Scope: one lead.
