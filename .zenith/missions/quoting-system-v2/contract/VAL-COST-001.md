# VAL-COST-001: Service and project labor utilization

Surface: TypeScript and Python public calculators.

Needs: Shared fixture corpus and verified OK25 oracle.

Behavior: Service uses 65–75% range and project 80–84%. Compounded direct and fully loaded employer factors reproduce 40.76–41.48% and 50.0–50.7% reference bands. The 1,568-hour benchmark is used consistently without double counting productive time.

Evidence: Independently derived expected cost and hours for identical paid labor with service/project usage, historical profiles and overrides. Save raw observations under `evidence/VAL-COST-001/`.

Fail: Same utilization by accident, burden omitted/doubled, or language results diverge.

Use explicit documented defaults of 70% service and 82% project when no verified tenant override exists. Keep the productive hour base, utilization, compounded pay and verified fixed burden components separately observable. Derive expected denominators and rounding independently for the parity fixtures.
