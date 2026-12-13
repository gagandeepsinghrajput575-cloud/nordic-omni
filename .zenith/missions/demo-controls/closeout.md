# Inline verification

Doctor reported runtime not installed. No browser tools were used.

- VAL-ANCHOR: Source evidence. The highlight is a CSS outline on the selected element. The guide removes the marker on route, step, pause and unmount. Browser scrolling remains unverified.
- VAL-ROUTES: TypeScript passed. Nine rendered route checks passed including the direct chat panel, the pipeline, both Settings sections, sign-in and Agency. Client clicks, modal transitions and browser history remain unverified.
- VAL-RECOVERY: Source audit and TypeScript passed. Call cancellation aborts the pending attempt and guards each async continuation. Install and clipboard have fallbacks. Native install, clipboard, microphone and authenticated writes remain unverified.
- VAL-SURFACES: HTTP evidence passed. The nine routes and all 38 distinct referenced static assets answered HTTP 200 on port 3111 after the development server finished restarting. All 27 existing showcase tests passed.

No end-to-end browser assertions were sealed. The source audit is scoped to the showcase and shared controls it uses, plus the matching welcome animation crash.
