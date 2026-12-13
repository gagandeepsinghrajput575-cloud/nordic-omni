# VAL-SHOWCASE-003: Public showcase facts are not fabricated

Surface: browser
Needs: Workspace record with known name, knowledge, pricing catalog, and business hours.
Behavior: The showcase uses the configured company name and enabled knowledge count; it lists catalog services and configured hours and does not invent traffic counts, city, or default hours.
Evidence: Compare rendered page with stored tenant and knowledge rows, including an unconfigured-hours case.
Fail: UI displays fabricated counts, fabricated city, or default business hours.
