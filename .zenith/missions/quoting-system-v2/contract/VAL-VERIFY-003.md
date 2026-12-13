# VAL-VERIFY-003: Required full suites and real-surface regression

Surface: web CLI + worker CLI + local HTTP + browser.

Needs: Migrated isolated database, working app and supported test runners.

Behavior: Run tsc then the complete web suite, the complete Python suite then DB integration, and cold real HTTP and browser validation with per-assertion evidence. Keep existing assertions unless they enforce superseded behavior.

Evidence: Verbatim timestamped commands, exit statuses, raw HTTP and browser evidence, separately attributed to the validated assertion. Save raw observations under `evidence/VAL-VERIFY-003/`.

Fail: Any mandatory command fails/skips its required scope, baseline coverage is weakened or real surface is missing.

Include new strict unit and integration cases for each legal gate, shipping margin/contingency rule and each inspection safety flag. Execute the named Python DB integration file with RUN_DB_TESTS=1 and verify it ran with no DB skip.
