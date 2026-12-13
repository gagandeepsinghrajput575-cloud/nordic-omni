# VAL-SHOWCASE-002: Onboarding removes the video

Surface: browser
Needs: Database row can be changed from `workspace_type=demo` to `workspace_type=client`.
Behavior: Demo workspaces can show the intro; client workspaces render neither the intro overlay nor its replay dock after onboarding.
Evidence: Real page requests before and after the persisted workspace type change.
Fail: A client workspace continues to show either video UI element.
