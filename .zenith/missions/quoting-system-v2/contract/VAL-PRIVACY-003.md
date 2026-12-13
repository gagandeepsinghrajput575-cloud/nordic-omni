# VAL-PRIVACY-003: Fail-closed EU and zero retention routing

Surface: provider route + operator config.

Needs: Verified eligible provider/deployment and negative controls.

Behavior: Inspection only reaches a route with documented EU processing and zero retention. Missing or incompatible config and eligible provider errors cannot fall back to a generic endpoint.

Evidence: Redacted deployment/provider proof and outbound traces for eligible, missing, fallback and mismatch configurations. Save raw observations under `evidence/VAL-PRIVACY-003/`.

Fail: An environment flag alone proves residency, or dispatch reaches an unapproved provider.

Pin approved provider, deployment, region, model and route. Obtain evidence that downstream routing and data persistency meet the same conditions and make outages fail closed.
