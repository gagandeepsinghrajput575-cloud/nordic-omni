"""Deterministic enterprise unit-economics estimation engine (Python counterpart).

Computes materials + waste + markup, loaded Danish OK25 labor (compounded burden / utilization),
service-van dispatch + km, subcontractors, overhead, dækningsgrad margin, 25% VAT,
billable hours vs. calendar duration, municipal access/logistics, 9 hidden-defect adders,
and reconciled 3-section structured ledger with exact TypeScript parity.
"""

from __future__ import annotations

from dataclasses import dataclass, field
import json
import math
import re
from typing import Any

PRODUCTIVE_HOURS_PER_YEAR = 1568
GROSS_HOURS_PER_YEAR = 1924

WORK_MODE_UTILIZATION_POLICY: dict[str, dict[str, float]] = {
    "service": {"default_rate": 0.70, "min_rate": 0.65, "max_rate": 0.75},
    "project": {"default_rate": 0.82, "min_rate": 0.80, "max_rate": 0.84},
}

OK25_TRADE_PRESETS: dict[str, dict[str, float]] = {
    "di_3f": {
        "feriepenge_pct": 0.125,
        "sh_fritvalg_pct": 0.157,
        "employer_pension_pct": 0.11,
        "health_scheme_pct": 0.0015,
        "annual_statutory_fixed_dkk": 10112.0,
        "collective_fund_dkk_per_hour": 1.77,
        "workers_comp_pct": 0.0243,
        "sick_pay_pct": 0.0204,
        "g_days_pct": 0.0170,
    },
    "maler": {
        "feriepenge_pct": 0.125,
        "sh_fritvalg_pct": 0.1555,
        "employer_pension_pct": 0.11,
        "health_scheme_pct": 0.0,
        "annual_statutory_fixed_dkk": 10112.0,
        "collective_fund_dkk_per_hour": 1.00,
        "workers_comp_pct": 0.0243,
        "sick_pay_pct": 0.0204,
        "g_days_pct": 0.0170,
    },
    "vvs": {
        "feriepenge_pct": 0.125,
        "sh_fritvalg_pct": 0.16,
        "employer_pension_pct": 0.11,
        "health_scheme_pct": 0.0015,
        "annual_statutory_fixed_dkk": 8867.0,
        "collective_fund_dkk_per_hour": 0.85,
        "workers_comp_pct": 0.0243,
        "sick_pay_pct": 0.0204,
        "g_days_pct": 0.0170,
    },
    "elektriker": {
        "feriepenge_pct": 0.125,
        "sh_fritvalg_pct": 0.162,
        "employer_pension_pct": 0.11,
        "health_scheme_pct": 0.0,
        "annual_statutory_fixed_dkk": 8867.0,
        "collective_fund_dkk_per_hour": 0.85,
        "workers_comp_pct": 0.0243,
        "sick_pay_pct": 0.0204,
        "g_days_pct": 0.0170,
    },
}

DEFAULT_STANDARD_WASTE_PCT = 0.10
DEFAULT_TILE_WASTE_PCT = 0.15

_TILE_RE = re.compile(r"(?:^|[_\s-])(tile|tiles|flise|fliser|klinke|klinker)(?:$|[_\s-])", re.IGNORECASE)


def _round_half_up_int(value: float) -> int:
    if value >= 0:
        return int(math.floor(value + 0.5))
    return -int(math.floor(-value + 0.5))


def _round2(value: float) -> float:
    return _round_half_up_int(value * 100.0) / 100.0


def _round4(value: float) -> float:
    return _round_half_up_int(value * 10000.0) / 10000.0


def _finite_or(value: Any, fallback: float) -> float:
    if value is None or isinstance(value, bool):
        return fallback
    try:
        num = float(value)
    except (TypeError, ValueError):
        return fallback
    return num if math.isfinite(num) else fallback


def _clamp(value: float, low: float, high: float) -> float:
    if not math.isfinite(value):
        return low
    return max(low, min(high, value))


def _parse_json(value: Any, fallback: Any) -> Any:
    if value is None:
        return fallback
    if isinstance(value, str):
        try:
            return json.loads(value)
        except Exception:
            return fallback
    return value


def _make_range(min_val: float, max_val: float) -> dict[str, int]:
    lo = max(0, _round_half_up_int(min_val))
    hi = max(lo, _round_half_up_int(max_val))
    mid = _round_half_up_int((lo + hi) / 2.0)
    return {"min": lo, "mid": mid, "max": hi}


def _add_ranges(a: dict[str, int], b: dict[str, int]) -> dict[str, int]:
    return {
        "min": a["min"] + b["min"],
        "mid": a["mid"] + b["mid"],
        "max": a["max"] + b["max"],
    }


def _get_field(d: dict[str, Any], snake: str, camel: str, default: Any = None) -> Any:
    if snake in d and d[snake] is not None:
        return d[snake]
    if camel in d and d[camel] is not None:
        return d[camel]
    return default


def infer_trade_agreement_from_role_code(role_code: str) -> str:
    token = role_code.lower()
    if "maler" in token:
        return "maler"
    if "vvs" in token or "blikk" in token or "ror" in token:
        return "vvs"
    if "elektriker" in token or token == "el" or token.startswith("el_") or "_el" in token:
        return "elektriker"
    return "di_3f"


def compute_ok25_loaded_labor_rate(
    *,
    base_hourly_wage_dkk: float,
    work_mode: str = "project",
    trade_agreement: str = "di_3f",
    utilization_rate: float | None = None,
    allow_out_of_band_override: bool = False,
    productive_hours_base: float = PRODUCTIVE_HOURS_PER_YEAR,
    feriepenge_pct: float | None = None,
    sh_fritvalg_pct: float | None = None,
    employer_pension_pct: float | None = None,
    health_scheme_pct: float | None = None,
    annual_statutory_fixed_dkk: float | None = None,
    collective_fund_dkk_per_hour: float | None = None,
    workers_comp_pct: float | None = None,
    sick_pay_pct: float | None = None,
    g_days_pct: float | None = None,
    include_statistical_load: bool = True,
) -> dict[str, Any]:
    if not math.isfinite(base_hourly_wage_dkk) or base_hourly_wage_dkk <= 0:
        raise ValueError("base_hourly_wage_dkk must be a positive number.")
    if work_mode not in WORK_MODE_UTILIZATION_POLICY:
        raise ValueError(f"Unsupported work_mode: {work_mode}")
    if trade_agreement not in OK25_TRADE_PRESETS:
        raise ValueError(f"Unsupported trade_agreement: {trade_agreement}")

    preset = OK25_TRADE_PRESETS[trade_agreement]
    prod_hrs = float(productive_hours_base) if productive_hours_base and productive_hours_base > 0 else float(PRODUCTIVE_HOURS_PER_YEAR)
    band = WORK_MODE_UTILIZATION_POLICY[work_mode]
    util = float(utilization_rate) if utilization_rate is not None else band["default_rate"]

    within_band = band["min_rate"] <= util <= band["max_rate"]
    if not within_band and not allow_out_of_band_override:
        raise ValueError(
            f"Utilization rate {util} is outside {work_mode} valid band [{band['min_rate']}, {band['max_rate']}]."
        )
    if util <= 0.1 or util > 1.0:
        raise ValueError("utilization_rate must be in (0.1, 1.0].")

    ferie = preset["feriepenge_pct"] if feriepenge_pct is None else float(feriepenge_pct)
    fritvalg = preset["sh_fritvalg_pct"] if sh_fritvalg_pct is None else float(sh_fritvalg_pct)
    pension = preset["employer_pension_pct"] if employer_pension_pct is None else float(employer_pension_pct)
    health = preset["health_scheme_pct"] if health_scheme_pct is None else float(health_scheme_pct)
    fixed_annual = preset["annual_statutory_fixed_dkk"] if annual_statutory_fixed_dkk is None else float(annual_statutory_fixed_dkk)
    fund_hr = preset["collective_fund_dkk_per_hour"] if collective_fund_dkk_per_hour is None else float(collective_fund_dkk_per_hour)

    if include_statistical_load:
        wcomp = preset["workers_comp_pct"] if workers_comp_pct is None else float(workers_comp_pct)
        sick = preset["sick_pay_pct"] if sick_pay_pct is None else float(sick_pay_pct)
        gdays = preset["g_days_pct"] if g_days_pct is None else float(g_days_pct)
    else:
        wcomp = 0.0
        sick = 0.0
        gdays = 0.0

    direct_compounded = ferie + fritvalg + (pension + health) * (1.0 + fritvalg)
    statistical_load = wcomp + sick + gdays
    fixed_per_hr = fixed_annual / prod_hrs

    direct_pay = base_hourly_wage_dkk * (1.0 + direct_compounded)
    stat_per_hr = base_hourly_wage_dkk * statistical_load
    loaded_presence = direct_pay + stat_per_hr + fixed_per_hr + fund_hr
    total_burden = (loaded_presence - base_hourly_wage_dkk) / base_hourly_wage_dkk
    effective_billable = loaded_presence / util

    return {
        "workMode": work_mode,
        "tradeAgreement": trade_agreement,
        "productiveHoursBase": prod_hrs,
        "utilizationRate": _round4(util),
        "utilizationWithinModeBand": within_band,
        "billableHoursPerYear": _round2(prod_hrs * util),
        "baseHourlyWageDkk": _round2(base_hourly_wage_dkk),
        "directCompoundedBurdenPct": _round4(direct_compounded),
        "directCompoundedPayPerPresenceHourDkk": _round2(direct_pay),
        "statutoryFixedPerProductiveHourDkk": _round4(fixed_per_hr),
        "collectiveFundPerProductiveHourDkk": _round4(fund_hr),
        "statisticalLoadPct": _round4(statistical_load),
        "statisticalLoadPerPresenceHourDkk": _round4(stat_per_hr),
        "totalEmployerBurdenPct": _round4(total_burden),
        "loadedCostPerPresenceHourDkk": _round2(loaded_presence),
        "effectiveBillableCostPerHourDkk": _round2(effective_billable),
    }


def is_tile_material(mat: dict[str, Any], rule_canonical_category: str | None = None) -> bool:
    mat_type = mat.get("material_type")
    if mat_type == "tile":
        return True
    if mat_type == "standard":
        return False
    cat = str(mat.get("canonical_category") or "")
    name = str(mat.get("name") or "")
    return bool(
        _TILE_RE.search(cat)
        or _TILE_RE.search(name)
        or (rule_canonical_category and _TILE_RE.search(rule_canonical_category))
    )


def resolve_material_waste_factor(
    *,
    rule_waste_override: float | None,
    material_default_waste: float | None,
    profile: dict[str, Any],
    is_tile: bool,
) -> dict[str, Any]:
    if rule_waste_override is not None:
        w = _clamp(float(rule_waste_override), 0.0, 0.5)
        return {"wastePct": _round4(w), "multiplier": _round4(1.0 + w), "wasteSource": "rule_override"}
    if material_default_waste is not None:
        w = _clamp(float(material_default_waste), 0.0, 0.5)
        return {"wastePct": _round4(w), "multiplier": _round4(1.0 + w), "wasteSource": "item_override"}
    if is_tile and profile.get("tile_waste_factor_pct") is not None:
        w = _clamp(float(profile["tile_waste_factor_pct"]), 0.0, 0.5)
        return {"wastePct": _round4(w), "multiplier": _round4(1.0 + w), "wasteSource": "policy_tile_override"}
    if not is_tile and profile.get("standard_waste_factor_pct") is not None:
        w = _clamp(float(profile["standard_waste_factor_pct"]), 0.0, 0.5)
        return {"wastePct": _round4(w), "multiplier": _round4(1.0 + w), "wasteSource": "policy_standard_override"}
    if profile.get("waste_override_verified") is True and profile.get("default_waste_factor_pct") is not None:
        w = _clamp(float(profile["default_waste_factor_pct"]), 0.0, 0.5)
        return {"wastePct": _round4(w), "multiplier": _round4(1.0 + w), "wasteSource": "policy_verified_override"}
    fallback = DEFAULT_TILE_WASTE_PCT if is_tile else DEFAULT_STANDARD_WASTE_PCT
    return {
        "wastePct": fallback,
        "multiplier": _round4(1.0 + fallback),
        "wasteSource": "default_tile_1_15" if is_tile else "default_standard_1_10",
    }


def resolve_property_era_from_year(year: int | None, fallback_era: str | None = None) -> str:
    if isinstance(year, int) and not isinstance(year, bool) and 1700 <= year <= 2100:
        if year < 1960:
            return "pre_1960"
        if year <= 1969:
            return "1960_1969"
        if year <= 2000:
            return "1970_2000"
        return "post_2000"
    return fallback_era or "unknown"


def resolve_contingency_policy(
    *,
    property_age_year: int | None = None,
    property_era: str | None = None,
    building_type: str | None = None,
    work_scope_type: str | None = None,
    includes_mep: bool | None = None,
    risk_severity: str | None = None,
    model_recommended_pct: float | None = None,
    profile_default_contingency_pct: float | None = None,
    template_trade_type: str | None = None,
    active_hazard_count: int = 0,
    has_tier1_hazard: bool = False,
) -> dict[str, Any]:
    resolved_era = resolve_property_era_from_year(property_age_year, property_era)
    btype = building_type or "unknown"
    is_age_unknown = resolved_era == "unknown"
    is_btype_unknown = btype == "unknown"
    mep = bool(includes_mep)

    inferred_scope = "wetroom_kitchen"
    if template_trade_type:
        t = template_trade_type.lower()
        if re.search(r"el|vvs|plumbing|kloak|mep|wiring|heating", t):
            inferred_scope = "mep"
        elif re.search(r"bath|kitchen|wetroom", t):
            inferred_scope = "wetroom_kitchen"
        elif re.search(r"extension|renovation|roof", t):
            inferred_scope = "full_renovation"
        elif re.search(r"paint|maler|cosmetic", t):
            inferred_scope = "cosmetic"

    requested_scope = work_scope_type
    effective_scope = requested_scope or inferred_scope
    if mep and effective_scope == "cosmetic":
        effective_scope = "mep"
    if requested_scope is None and mep and effective_scope == "wetroom_kitchen":
        effective_scope = "mep"

    severity = (
        risk_severity
        if risk_severity is not None
        else ("critical" if has_tier1_hazard else ("high" if active_hazard_count >= 2 else ("medium" if active_hazard_count == 1 else "low")))
    )

    mandatory_floor = 0.15
    base_rec = 0.15
    policy_max = 0.20

    if resolved_era == "post_2000":
        if effective_scope == "cosmetic":
            mandatory_floor, base_rec, policy_max = 0.10, 0.10, 0.10
        elif effective_scope == "wetroom_kitchen":
            mandatory_floor, base_rec, policy_max = 0.10, 0.12, 0.15
        else:
            mandatory_floor, base_rec, policy_max = 0.15, 0.15, 0.20
    elif resolved_era == "1970_2000":
        if effective_scope == "cosmetic":
            mandatory_floor, base_rec, policy_max = 0.10, 0.10, 0.10
        elif effective_scope == "wetroom_kitchen":
            mandatory_floor = 0.15
            base_rec = 0.18 if btype == "apartment" else 0.15
            policy_max = 0.20
        elif effective_scope == "mep":
            mandatory_floor, base_rec, policy_max = 0.20, 0.20, 0.22
        else:
            mandatory_floor = 0.20
            base_rec = 0.22 if btype == "apartment" else 0.20
            policy_max = 0.25
    elif resolved_era == "1960_1969":
        if effective_scope == "cosmetic":
            mandatory_floor, base_rec, policy_max = 0.10, 0.10, 0.15
        elif effective_scope == "wetroom_kitchen":
            mandatory_floor, base_rec, policy_max = 0.18, 0.20, 0.22
        else:
            mandatory_floor = 0.20
            base_rec = 0.22 if (btype == "apartment" or effective_scope == "full_renovation") else 0.20
            policy_max = 0.25
    elif resolved_era == "pre_1960":
        if effective_scope == "cosmetic":
            mandatory_floor, base_rec, policy_max = 0.10, 0.10, 0.15
        elif effective_scope == "full_renovation":
            mandatory_floor, base_rec, policy_max = 0.20, 0.25, 0.25
        else:
            mandatory_floor = 0.20
            base_rec = 0.25 if btype == "apartment" else 0.22
            policy_max = 0.25
    else:
        if effective_scope == "cosmetic":
            mandatory_floor, base_rec, policy_max = 0.15, 0.15, 0.20
        elif effective_scope == "wetroom_kitchen":
            mandatory_floor = 0.15
            base_rec = 0.20 if btype == "apartment" else 0.18
            policy_max = 0.22
        else:
            mandatory_floor, base_rec, policy_max = 0.20, 0.22, 0.25

    if mep and resolved_era != "post_2000":
        mandatory_floor = max(mandatory_floor, 0.20)
        base_rec = max(base_rec, 0.20)
        policy_max = max(policy_max, 0.22)

    if severity in ("high", "critical"):
        if effective_scope != "cosmetic" or is_age_unknown or active_hazard_count > 0:
            base_rec = min(policy_max, max(base_rec, mandatory_floor + 0.05))
    elif severity == "medium":
        if resolved_era == "1970_2000" and effective_scope == "wetroom_kitchen":
            base_rec = min(policy_max, max(base_rec, 0.18))

    has_explicit_context = (
        property_age_year is not None
        or property_era is not None
        or requested_scope is not None
        or includes_mep is not None
        or btype != "unknown"
    )
    legacy_profile_floor = (
        float(profile_default_contingency_pct)
        if (not has_explicit_context and profile_default_contingency_pct is not None)
        else 0.0
    )

    model_pct = _clamp(float(model_recommended_pct), 0.0, 0.5) if model_recommended_pct is not None else None
    model_blocked = model_pct is not None and model_pct < mandatory_floor

    applied_pct = _round2(
        _clamp(
            max(mandatory_floor, base_rec, legacy_profile_floor, model_pct if model_pct is not None else 0.0),
            mandatory_floor,
            0.25,
        )
    )

    unknown_flags: list[str] = []
    if is_age_unknown:
        unknown_flags.append("property_age_unknown")
    if is_btype_unknown:
        unknown_flags.append("building_type_unknown")
    if requested_scope is None:
        unknown_flags.append("work_scope_inferred_from_template")

    rationale = (
        f"Byggeår ukendt – konservativ uforudset-buffer på {_round_half_up_int(applied_pct * 100)}% (minimum {_round_half_up_int(mandatory_floor * 100)}%, aldrig nedjusteret til 10% nybyg)."
        if is_age_unknown
        else f"Ejendomsårgang {resolved_era} ({btype}, {effective_scope}{' inkl. VVS/El' if mep else ''}) → {_round_half_up_int(applied_pct * 100)}% buffer (gulv {_round_half_up_int(mandatory_floor * 100)}%)."
    )

    return {
        "resolvedEra": resolved_era,
        "propertyAgeYear": property_age_year,
        "buildingType": btype,
        "requestedScopeType": requested_scope,
        "effectiveScopeType": effective_scope,
        "includesMep": mep,
        "riskSeverity": severity,
        "mandatoryFloorPct": _round2(mandatory_floor),
        "policyMinPct": _round2(mandatory_floor),
        "policyMaxPct": _round2(policy_max),
        "appliedContingencyPct": applied_pct,
        "modelRecommendedPct": _round2(model_pct) if model_pct is not None else None,
        "modelOverrideBlocked": model_blocked,
        "isAgeUnknown": is_age_unknown,
        "isBuildingTypeUnknown": is_btype_unknown,
        "explicitUnknownFlags": unknown_flags,
        "rationaleDa": rationale,
    }


def normalize_municipality_name(raw: str | None) -> str | None:
    if not raw or not raw.strip():
        return None
    clean = re.sub(r"\s+kommune$", "", raw.strip().lower(), flags=re.IGNORECASE).strip()
    if clean in ("københavn", "kobenhavn", "copenhagen", "kbh"):
        return "kobenhavn"
    if clean == "frederiksberg":
        return "frederiksberg"
    return clean


def compute_municipal_access_allowances(
    *,
    access: dict[str, Any] | None,
    site_days_min: int,
    site_days_max: int,
    billable_hours_per_day: float,
    vat_rate: float,
    existing_subcontractor_codes: set[str] | None = None,
    fleet_parking_included_ex_vat_dkk: float = 0.0,
    verified_hoist_rate_ex_vat_dkk: float | None = None,
    has_structural_wall_permit: bool = False,
) -> dict[str, Any]:
    acc = access or {}
    vat_mult = 1.0 + vat_rate
    existing_subs = existing_subcontractor_codes or set()
    unknown_items: list[str] = []

    raw_muni = str(_get_field(acc, "municipality", "municipality", "") or "").strip() or None
    canonical = normalize_municipality_name(raw_muni)
    override = _get_field(acc, "municipal_rate_override", "municipalRateOverride")

    status = "not_specified"
    requires_manual_lookup = False
    parking_zone = _get_field(acc, "parking_zone", "parkingZone")
    parking_rate_source: str | None = None
    parking_cost: dict[str, int] | None = None
    street_occ_desc: str | None = None
    street_occ_cost: dict[str, int] | None = None
    permit_fee: dict[str, int] | None = None
    lead_min: int | None = None
    lead_max: int | None = None
    structural_lead_est: int | None = None

    occ_m2 = max(0.0, float(_get_field(acc, "street_occupancy_m2", "streetOccupancyM2", 0.0) or 0.0))
    occ_days = max(0.0, float(_get_field(acc, "street_occupancy_days", "streetOccupancyDays", site_days_max) or site_days_max))
    hours_per_day = _clamp(float(billable_hours_per_day or 8.0), 1.0, 12.0)
    req_permit = bool(_get_field(acc, "requires_building_permit", "requiresBuildingPermit", False))
    permit_hours_est = _get_field(acc, "building_permit_hours_estimate", "buildingPermitHoursEstimate")

    if isinstance(override, dict) and (
        _get_field(override, "street_occupancy_per_m2_per_day_dkk", "streetOccupancyPerM2PerDayDkk") is not None
        or _get_field(override, "street_occupancy_per_15m2_per_day_dkk", "streetOccupancyPer15M2PerDayDkk") is not None
        or _get_field(override, "parking_per_hour_dkk", "parkingPerHourDkk") is not None
    ):
        status = "tenant_override"
        lead_min = _get_field(override, "permit_lead_days_min", "permitLeadDaysMin")
        lead_max = _get_field(override, "permit_lead_days_max", "permitLeadDaysMax")
        r15 = _get_field(override, "street_occupancy_per_15m2_per_day_dkk", "streetOccupancyPer15M2PerDayDkk")
        rm2 = _get_field(override, "street_occupancy_per_m2_per_day_dkk", "streetOccupancyPerM2PerDayDkk")
        if occ_m2 > 0 and occ_days > 0:
            if r15 is not None:
                blocks = math.ceil(occ_m2 / 15.0)
                total = blocks * float(r15) * occ_days
                street_occ_cost = _make_range(total, total)
                street_occ_desc = f"Lejer-takst: {r15} kr./dag pr. 15 m²"
            elif rm2 is not None:
                total = occ_m2 * float(rm2) * occ_days
                street_occ_cost = _make_range(total, total)
                street_occ_desc = f"Lejer-takst: {rm2} kr./m²/dag"
        park_hr = _get_field(override, "parking_per_hour_dkk", "parkingPerHourDkk")
        if park_hr is not None and fleet_parking_included_ex_vat_dkk == 0:
            parking_cost = _make_range(float(park_hr) * hours_per_day * site_days_min, float(park_hr) * hours_per_day * site_days_max)
            parking_rate_source = "tenant_municipal_override"
        ov_permit = _get_field(override, "permit_fee_dkk", "permitFeeDkk")
        if ov_permit is not None:
            permit_fee = _make_range(float(ov_permit), float(ov_permit))
    elif canonical == "kobenhavn":
        status = "verified_municipal_schedule"
        street_occ_desc = "Københavns Kommune: 0,49 kr./m²/dag (alle 7 dage/uge)"
        lead_min, lead_max = 10, 15
        if has_structural_wall_permit or req_permit:
            structural_lead_est = 90
        if occ_m2 > 0 and occ_days > 0:
            occ_cost = occ_m2 * 0.49 * occ_days
            street_occ_cost = _make_range(occ_cost, occ_cost)
        if req_permit or has_structural_wall_permit:
            permit_fee = _make_range(0, 0)
        zone = parking_zone or "unknown"
        parking_zone = zone
        if fleet_parking_included_ex_vat_dkk == 0:
            zone_rates = {
                "red": (45.0, 45.0),
                "green": (45.0, 45.0),
                "blue": (26.0, 26.0),
                "yellow": (17.0, 17.0),
                "unknown": (17.0, 45.0),
            }
            r_min, r_max = zone_rates.get(zone, (17.0, 45.0))
            if zone == "unknown":
                unknown_items.append("copenhagen_parking_zone")
            parking_cost = _make_range(r_min * hours_per_day * site_days_min, r_max * hours_per_day * site_days_max)
            parking_rate_source = f"kobenhavn_gadeparkering_{zone}"
    elif canonical == "frederiksberg":
        status = "verified_municipal_schedule"
        street_occ_desc = "Frederiksberg Kommune: 75,00 kr./dag pr. påbegyndt 15 m² (5,00 kr./m²/dag)"
        lead_min, lead_max = 7, 14
        if has_structural_wall_permit or req_permit:
            structural_lead_est = 49
        if occ_m2 > 0 and occ_days > 0:
            blocks = math.ceil(occ_m2 / 15.0)
            occ_cost = blocks * 75.0 * occ_days
            street_occ_cost = _make_range(occ_cost, occ_cost)
        if req_permit or has_structural_wall_permit:
            p_min = float(permit_hours_est) if permit_hours_est is not None else 4.0
            p_max = float(permit_hours_est) if permit_hours_est is not None else 10.0
            permit_fee = _make_range(p_min * 1411.0, p_max * 1411.0)
        parking_zone = "frederiksberg"
        if fleet_parking_included_ex_vat_dkk == 0:
            parking_cost = _make_range(10.0 * hours_per_day * site_days_min, 27.0 * hours_per_day * site_days_max)
            parking_rate_source = "frederiksberg_gadeparkering"
    elif canonical is not None:
        status = "unsupported_municipality"
        requires_manual_lookup = True
        unknown_items.extend([
            "municipal_street_occupancy_rate",
            "municipal_parking_rate",
            "municipal_permit_fee_and_lead_time",
        ])
    else:
        status = "not_specified"
        if occ_m2 > 0:
            requires_manual_lookup = True
            unknown_items.append("municipality_not_specified_for_street_occupancy")

    equipment: list[dict[str, Any]] = []
    req_scaffold = bool(_get_field(acc, "requires_scaffolding", "requiresScaffolding", False))
    scaff_area = _get_field(acc, "scaffolding_area_m2", "scaffoldingAreaM2")
    scaff_kind = _get_field(acc, "scaffolding_kind", "scaffoldingKind")
    scaff_days = _get_field(acc, "scaffolding_days", "scaffoldingDays")

    if req_scaffold:
        if "stillads_tag" in existing_subs or "stillads_facade" in existing_subs:
            equipment.append({
                "kind": "scaffolding",
                "labelDa": "Facadestillads (allerede inkluderet i grundtilbud)",
                "triggered": True,
                "deduplicatedFromBase": True,
                "pricingStatus": "deduplicated_in_base",
                "incVatDkk": None,
                "source": "template_subcontractor_deduplicated",
                "noteDa": "Stillads indgår allerede i basisentreprisen og dobbelttælles ikke.",
            })
        elif scaff_area is not None and float(scaff_area) > 0:
            is_facade = scaff_kind != "roof"
            setup_per_m2 = 297.0 if is_facade else 275.0
            daily_per_m2 = 2.75 if is_facade else 2.42
            days = max(1, int(scaff_days if scaff_days is not None else site_days_max))
            total = float(scaff_area) * (setup_per_m2 + daily_per_m2 * days)
            equipment.append({
                "kind": "scaffolding",
                "labelDa": f"Facadestillads ({float(scaff_area):g} m² i {days} dage inkl. moms)",
                "triggered": True,
                "deduplicatedFromBase": False,
                "pricingStatus": "priced",
                "incVatDkk": _make_range(total, total),
                "source": "dansk_byggeri_benchmark_2026",
                "noteDa": f"{setup_per_m2:g} kr./m² opstilling/nedtagning + {daily_per_m2:g} kr./m²/dag leje inkl. moms.",
            })
        else:
            unknown_items.append("scaffolding_facade_area_m2")
            equipment.append({
                "kind": "scaffolding",
                "labelDa": "Facadestillads (facadeareal m² mangler)",
                "triggered": True,
                "deduplicatedFromBase": False,
                "pricingStatus": "unpriced_assessment_required",
                "incVatDkk": None,
                "source": "dansk_byggeri_benchmark_2026",
                "noteDa": "Kræver opmåling af facadeareal (m²), før stilladspris (275–297 kr./m² + leje) beregnes.",
            })

    req_chute = bool(_get_field(acc, "requires_chute", "requiresChute", False))
    chute_lm = _get_field(acc, "chute_height_lm", "chuteHeightLm")
    floor_num = _get_field(acc, "floor_number", "floorNumber")
    chute_days = _get_field(acc, "chute_days", "chuteDays")

    if req_chute:
        h_lm = float(chute_lm) if (chute_lm is not None and float(chute_lm) > 0) else (float(floor_num) * 3.0 if (floor_num is not None and int(floor_num) >= 2) else None)
        if h_lm is not None:
            days = max(1, int(chute_days if chute_days is not None else site_days_max))
            c_min = h_lm * (240.0 + 9.0 * days)
            c_max = h_lm * (264.0 + 10.0 * days)
            equipment.append({
                "kind": "chute",
                "labelDa": f"Nedfaldsskakt ({h_lm:g} lbm i {days} dage inkl. moms)",
                "triggered": True,
                "deduplicatedFromBase": False,
                "pricingStatus": "priced",
                "incVatDkk": _make_range(c_min, c_max),
                "source": "dansk_byggeri_benchmark_2026",
                "noteDa": "240–264 kr./lbm montage + 9–10 kr./lbm/dag inkl. moms.",
            })
        else:
            unknown_items.append("chute_height_lm")
            equipment.append({
                "kind": "chute",
                "labelDa": "Nedfaldsskakt (etagehøjde/lbm ukendt)",
                "triggered": True,
                "deduplicatedFromBase": False,
                "pricingStatus": "unpriced_assessment_required",
                "incVatDkk": None,
                "source": "dansk_byggeri_benchmark_2026",
                "noteDa": "Angiv etage eller højde i lbm for skakt-kalkulation.",
            })

    stair_w = _get_field(acc, "stair_width_cm", "stairWidthCm")
    has_elev = _get_field(acc, "has_elevator", "hasElevator")
    manual_ok = bool(_get_field(acc, "manual_haul_workaround_accepted", "manualHaulWorkaroundAccepted", False))
    narrow_stair = (stair_w is not None and float(stair_w) < 85.0) or (
        has_elev is False and floor_num is not None and int(floor_num) >= 2
    )
    req_hoist = bool(_get_field(acc, "requires_hoist", "requiresHoist", False))
    hoist_needed = req_hoist or (narrow_stair and not manual_ok)
    hoist_days = _get_field(acc, "hoist_days", "hoistDays")

    if hoist_needed:
        if verified_hoist_rate_ex_vat_dkk is not None and verified_hoist_rate_ex_vat_dkk > 0:
            days = max(1, int(hoist_days if hoist_days is not None else site_days_max))
            h_inc_vat = verified_hoist_rate_ex_vat_dkk * days * vat_mult
            equipment.append({
                "kind": "hoist",
                "labelDa": f"Udvendig materialehejs ({days} dage)",
                "triggered": True,
                "deduplicatedFromBase": False,
                "pricingStatus": "priced",
                "incVatDkk": _make_range(h_inc_vat, h_inc_vat),
                "source": "tenant_subcontractor_rate",
                "noteDa": "Udløst pga. trappeadgang / manglende elevator.",
            })
        else:
            unknown_items.append("material_hoist_quote")
            equipment.append({
                "kind": "hoist",
                "labelDa": "Udvendig materialehejs (kræver leverandørtilbud)",
                "triggered": True,
                "deduplicatedFromBase": False,
                "pricingStatus": "unpriced_assessment_required",
                "incVatDkk": None,
                "source": "ergonomic_access_gate",
                "noteDa": "Smal trappe (<85 cm) eller manglende elevator på etage: manuel opbæring frarådes/blokeres indtil hejs eller kvalificeret alternativ er prissat.",
            })

    req_cont = bool(_get_field(acc, "requires_container", "requiresContainer", False))
    cont_kind = _get_field(acc, "container_kind", "containerKind") or "combustible"
    cont_days = _get_field(acc, "container_days", "containerDays")
    if req_cont:
        if "affald_container" in existing_subs:
            equipment.append({
                "kind": "container",
                "labelDa": "Affaldscontainer (inkluderet i grundtilbud)",
                "triggered": True,
                "deduplicatedFromBase": True,
                "pricingStatus": "deduplicated_in_base",
                "incVatDkk": None,
                "source": "template_subcontractor_deduplicated",
                "noteDa": "Basiscontainer er allerede prissat under entreprise-underentreprenører.",
            })
        else:
            c_rates = {
                "clean_masonry": (2983.0, 3699.0),
                "combustible": (4599.0, 4799.0),
                "gypsum_insulation": (4799.0, 5599.0),
            }
            c_min, c_max = c_rates.get(cont_kind, (4599.0, 4799.0))
            extra_days = max(0, int(cont_days if cont_days is not None else site_days_max) - 10)
            equipment.append({
                "kind": "container",
                "labelDa": f"Affaldscontainer ({cont_kind}, inkl. 10 hverdage + {extra_days} ekstra døgn)",
                "triggered": True,
                "deduplicatedFromBase": False,
                "pricingStatus": "priced",
                "incVatDkk": _make_range(c_min + extra_days * 55.0, c_max + extra_days * 56.25),
                "source": "dansk_byggeri_benchmark_2026",
                "noteDa": "Inkl. levering/afhentning og standardfraktion; overvægt afregnes pr. ton.",
            })

    waste_kg = _get_field(acc, "estimated_waste_kg", "estimatedWasteKg")
    if waste_kg is not None and float(waste_kg) > 1000.0:
        wkg = float(waste_kg)
        extra_t = max(0.0, (wkg - 1000.0) / 1000.0)
        equipment.append({
            "kind": "waste_sorting_over_1t",
            "labelDa": f"Lovpligtig kildesortering & kommunal affaldsanmeldelse (>1 ton: {_round_half_up_int(wkg)} kg)",
            "triggered": True,
            "deduplicatedFromBase": False,
            "pricingStatus": "priced",
            "incVatDkk": _make_range(2495.0 + extra_t * 1375.0, 4500.0 + extra_t * 1500.0),
            "source": "dansk_byggeri_benchmark_2026",
            "noteDa": "Affaldsmængde >1 ton udløser miljøscreening/anmeldelse min. 14 dage før opstart samt kildesortering.",
        })

    total_priced = {"min": 0, "mid": 0, "max": 0}
    if street_occ_cost:
        total_priced = _add_ranges(total_priced, street_occ_cost)
    if parking_cost:
        total_priced = _add_ranges(total_priced, parking_cost)
    if permit_fee:
        total_priced = _add_ranges(total_priced, permit_fee)
    for eq in equipment:
        if eq["pricingStatus"] == "priced" and eq["incVatDkk"] is not None:
            total_priced = _add_ranges(total_priced, eq["incVatDkk"])

    return {
        "municipalityInput": raw_muni,
        "canonicalMunicipality": canonical,
        "status": status,
        "requiresManualLookup": requires_manual_lookup,
        "unknownItems": unknown_items,
        "parkingZone": parking_zone,
        "parkingRateSource": parking_rate_source,
        "parkingCostIncVatDkk": parking_cost,
        "streetOccupancyRateDescription": street_occ_desc,
        "streetOccupancyCostIncVatDkk": street_occ_cost,
        "municipalPermitFeeIncVatDkk": permit_fee,
        "permitLeadDaysMin": lead_min,
        "permitLeadDaysMax": lead_max,
        "structuralPermitLeadDaysEstimate": structural_lead_est,
        "equipmentAllowances": equipment,
        "totalPricedAccessIncVatDkk": total_priced,
    }


CANONICAL_HAZARD_SPECS: dict[str, dict[str, Any]] = {
    "asbestos": {
        "canonicalDefect": "asbestos",
        "labelDa": "Skjult asbest (fliseklæb, rørisolering, eternit)",
        "regulatoryTier": "tier_2_authorization_gate",
        "minIncVatDkk": 12000,
        "maxIncVatDkk": 25000,
        "extraDays": 8,
        "permitLeadDaysEstimate": 14,
        "stopWorkRequired": False,
        "insuranceNotificationRequired": False,
        "requiresAuthorizedTrade": "Autoriseret asbestvirksomhed (BEK nr. 1002 / Lov nr. 629)",
        "overlappingTemplateKeys": ["asbestos_abatement"],
        "noteDa": "Kræver autoriseret asbestfirma, AT-anmeldelse (min. 3 dage) og akkrediteret prøve (5 hverdage).",
    },
    "lead": {
        "canonicalDefect": "lead",
        "labelDa": "Blymaling / blyholdige lag eller rør",
        "regulatoryTier": "tier_2_authorization_gate",
        "minIncVatDkk": None,
        "maxIncVatDkk": None,
        "unitRateDescription": "600–700 kr./m² inkl. moms (blysanering) + 1.500 kr./ton farligt affald",
        "extraDays": 5,
        "permitLeadDaysEstimate": 14,
        "stopWorkRequired": False,
        "insuranceNotificationRequired": False,
        "requiresAuthorizedTrade": "Miljøsanitør / farligt affald",
        "hazmatGroup": "env_hazmat_screening",
        "overlappingTemplateKeys": [],
        "noteDa": "Uafhængig blydetektion; kræver miljøscreening og kommunal affaldsanmeldelse (14 dage).",
    },
    "pcb": {
        "canonicalDefect": "pcb",
        "labelDa": "PCB i fuger, maling eller termoruder (1950–1977)",
        "regulatoryTier": "tier_2_authorization_gate",
        "minIncVatDkk": None,
        "maxIncVatDkk": None,
        "unitRateDescription": "1.500 kr./ton farligt affald + akkrediteret PCB-sanering (tilbud efter prøve)",
        "extraDays": 5,
        "permitLeadDaysEstimate": 14,
        "stopWorkRequired": False,
        "insuranceNotificationRequired": False,
        "requiresAuthorizedTrade": "Autoriseret miljøsanitør (PCB)",
        "hazmatGroup": "env_hazmat_screening",
        "overlappingTemplateKeys": [],
        "noteDa": "Uafhængig PCB-detektion; må ikke spredes til nabomaterialer. Kræver lab-prøve (2–3 dage) og 14 dages affaldsanmeldelse.",
    },
    "pah": {
        "canonicalDefect": "pah",
        "labelDa": "PAH (tjærepap, sort gulvlim eller bitumen)",
        "regulatoryTier": "tier_2_authorization_gate",
        "minIncVatDkk": None,
        "maxIncVatDkk": None,
        "unitRateDescription": "1.500 kr./ton deponi/farligt affald + specialsanering efter lab-analyse",
        "extraDays": 5,
        "permitLeadDaysEstimate": 14,
        "stopWorkRequired": False,
        "insuranceNotificationRequired": False,
        "requiresAuthorizedTrade": "Miljøsanitør (PAH)",
        "hazmatGroup": "env_hazmat_screening",
        "overlappingTemplateKeys": [],
        "noteDa": "Uafhængig PAH-detektion; kræver miljøscreening, lab-test og affaldsanmeldelse (14 dage).",
    },
    "structural_dry_rot": {
        "canonicalDefect": "structural_dry_rot",
        "labelDa": "Mistanke om ægte hussvamp (Serpula lacrymans)",
        "regulatoryTier": "tier_1_stop_work",
        "minIncVatDkk": 150000,
        "maxIncVatDkk": 400000,
        "extraDays": 21,
        "permitLeadDaysEstimate": None,
        "stopWorkRequired": True,
        "insuranceNotificationRequired": True,
        "requiresAuthorizedTrade": "Svampekyndig rådgiver & akkrediteret laboratorium",
        "overlappingTemplateKeys": [],
        "noteDa": "TIER 1 ARBEJDSSTOP: Beklæd eller fjern intet før svampe-/ejerskifteforsikring er anmeldt og lab-prøve bekræfter art.",
    },
    "uneven_joists": {
        "canonicalDefect": "uneven_joists",
        "labelDa": "Skæve eller underdimensionerede træbjælkelag",
        "regulatoryTier": "tier_2_authorization_gate",
        "minIncVatDkk": 5000,
        "maxIncVatDkk": 8500,
        "unitRateDescription": "Statisk vurdering 5.000–8.500 kr. + nye strøer/undergulv 1.200–1.500 kr./m² inkl. moms",
        "extraDays": 7,
        "permitLeadDaysEstimate": 10,
        "stopWorkRequired": False,
        "insuranceNotificationRequired": False,
        "requiresAuthorizedTrade": "Rådgivende ingeniør & tømrer",
        "overlappingTemplateKeys": ["subfloor_prep", "uneven_subfloor"],
        "noteDa": "Kræver statisk eftervisning ved øget gulvlast over ældre træbjælkelag.",
    },
    "apartment_structural_wall": {
        "canonicalDefect": "apartment_structural_wall",
        "labelDa": "Bærende/stabiliserende væg i etageejendom (KK2 & byggetilladelse)",
        "regulatoryTier": "tier_2_authorization_gate",
        "minIncVatDkk": 88745,
        "maxIncVatDkk": 113745,
        "extraDays": 10,
        "permitLeadDaysEstimate": 90,
        "stopWorkRequired": False,
        "insuranceNotificationRequired": False,
        "requiresAuthorizedTrade": "Certificeret statiker (KK2, ~32.495 kr.) + murer/tømrer",
        "overlappingTemplateKeys": ["load_bearing_beam"],
        "noteDa": "Video kan aldrig frikende væg: kræver originale tegninger, certificeret statiker (SBi 271) og ca. 3 måneders planlægningstid til byggetilladelse.",
    },
    "cast_iron_risers": {
        "canonicalDefect": "cast_iron_risers",
        "labelDa": "Tærede støbejernsfaldstammer, galvaniserede rør & gulvafløb",
        "regulatoryTier": "tier_2_authorization_gate",
        "minIncVatDkk": 15000,
        "maxIncVatDkk": 60000,
        "extraDays": 5,
        "permitLeadDaysEstimate": None,
        "stopWorkRequired": False,
        "insuranceNotificationRequired": False,
        "requiresAuthorizedTrade": "Autoriseret VVS-installatør (ofte foreningsansvar)",
        "overlappingTemplateKeys": ["relocate_plumbing"],
        "noteDa": "Kræver autoriseret VVS og koordinering med ejer-/andelsforening samt evt. underbo.",
    },
    "cloth_wiring": {
        "canonicalDefect": "cloth_wiring",
        "labelDa": "Gamle stofledninger, manglende jord (PE) eller ulovlige el-samlinger",
        "regulatoryTier": "tier_2_authorization_gate",
        "minIncVatDkk": 25000,
        "maxIncVatDkk": 150000,
        "extraDays": 7,
        "permitLeadDaysEstimate": None,
        "stopWorkRequired": False,
        "insuranceNotificationRequired": False,
        "requiresAuthorizedTrade": "Autoriseret el-installatør (Erhvervsstyrelsen)",
        "overlappingTemplateKeys": ["legacy_wiring"],
        "noteDa": "Må ikke genindbygges; ældre jordstikdåser før 1975 kræver VERIFY_PE_CONTINUITY_AUTHORIZED_EL.",
    },
    "sewer_subslab": {
        "canonicalDefect": "sewer_subslab",
        "labelDa": "Kloakskader & manglende kapillarbrydende lag under terrændæk",
        "regulatoryTier": "tier_2_authorization_gate",
        "minIncVatDkk": 1500,
        "maxIncVatDkk": 5000,
        "unitRateDescription": "TV-inspektion 1.500–5.000 kr. + strømpeforing 1.000–2.400 kr./lbm (eller terrændæk 2.750–4.000 kr./m²)",
        "extraDays": 5,
        "permitLeadDaysEstimate": None,
        "stopWorkRequired": False,
        "insuranceNotificationRequired": False,
        "requiresAuthorizedTrade": "Autoriseret kloakmester",
        "overlappingTemplateKeys": ["poor_soil_piling"],
        "noteDa": "Inkluderer obligatorisk TV-inspektion af kloak; opgravning/strømpeforing og byzone-jordprøver prissættes efter måling.",
    },
}

HAZARD_ALIAS_TO_CANONICAL: dict[str, str] = {
    "asbestos": "asbestos",
    "asbestos_abatement": "asbestos",
    "asbestos_suspect": "asbestos",
    "asbest": "asbestos",
    "lead": "lead",
    "lead_paint": "lead",
    "lead_pipes": "lead",
    "bly": "lead",
    "blymaling": "lead",
    "pcb": "pcb",
    "pcb_sealant": "pcb",
    "pcb_fuger": "pcb",
    "pah": "pah",
    "pah_tar": "pah",
    "tjaerepap": "pah",
    "structural_dry_rot": "structural_dry_rot",
    "dry_rot": "structural_dry_rot",
    "aegte_hussvamp": "structural_dry_rot",
    "hussvamp": "structural_dry_rot",
    "serpula_lacrymans": "structural_dry_rot",
    "uneven_joists": "uneven_joists",
    "uneven_subfloor": "uneven_joists",
    "subfloor_prep": "uneven_joists",
    "skaeve_bjaelkelag": "uneven_joists",
    "apartment_structural_wall": "apartment_structural_wall",
    "load_bearing_beam": "apartment_structural_wall",
    "load_bearing_wall": "apartment_structural_wall",
    "baerende_vaeg": "apartment_structural_wall",
    "cast_iron_risers": "cast_iron_risers",
    "relocate_plumbing": "cast_iron_risers",
    "faldstamme": "cast_iron_risers",
    "cloth_wiring": "cloth_wiring",
    "legacy_wiring": "cloth_wiring",
    "stofledninger": "cloth_wiring",
    "missing_pe_continuity": "cloth_wiring",
    "sewer_subslab": "sewer_subslab",
    "kloak_subslab": "sewer_subslab",
    "poor_soil_piling": "sewer_subslab",
}


def evaluate_hidden_defect_adders(
    *,
    active_risk_keys: list[str],
    building_type: str,
    municipality_canonical: str | None,
    template_risk_adders: list[dict[str, Any]],
    vat_multiplier: float,
    affected_areas_by_hazard: dict[str, float] | None = None,
    has_pre_1990_asbestos_gate: bool = False,
    has_apartment_wall_gate: bool = False,
    has_dry_rot_gate: bool = False,
    has_cloth_wiring_gate: bool = False,
) -> dict[str, Any]:
    ordered: list[str] = []
    seen: set[str] = set()

    def _add(c: str) -> None:
        if c not in seen:
            seen.add(c)
            ordered.append(c)

    for raw in active_risk_keys:
        mapped = HAZARD_ALIAS_TO_CANONICAL.get(raw.strip().lower())
        if mapped:
            _add(mapped)
    if has_pre_1990_asbestos_gate:
        _add("asbestos")
    if has_apartment_wall_gate:
        _add("apartment_structural_wall")
    if has_dry_rot_gate:
        _add("structural_dry_rot")
    if has_cloth_wiring_gate:
        _add("cloth_wiring")

    tpl_map = {str(r["key"]): r for r in template_risk_adders if r.get("key")}
    suppressed_tpl_keys: set[str] = set()
    assessments: list[dict[str, Any]] = []
    hazmat_triggered = False

    for c_key in ordered:
        spec = CANONICAL_HAZARD_SPECS.get(c_key)
        if not spec:
            continue
        if spec.get("hazmatGroup") == "env_hazmat_screening":
            hazmat_triggered = True

        match_tpl = next((tk for tk in spec["overlappingTemplateKeys"] if tk in tpl_map), None)

        if c_key == "structural_dry_rot" and "hidden_moisture_rot" in tpl_map:
            suppressed_tpl_keys.add("hidden_moisture_rot")

        if c_key == "apartment_structural_wall":
            explicit_apt = (
                "apartment_structural_wall" in active_risk_keys
                or building_type in ("apartment", "unknown")
            )
            permit_est = 49 if municipality_canonical == "frederiksberg" else spec["permitLeadDaysEstimate"]
            if match_tpl:
                suppressed_tpl_keys.add(match_tpl)
            if explicit_apt:
                assessments.append({
                    "key": c_key,
                    "canonicalDefect": spec["canonicalDefect"],
                    "labelDa": spec["labelDa"],
                    "detected": True,
                    "regulatoryTier": spec["regulatoryTier"],
                    "pricingStatus": "priced",
                    "deduplicatedGroup": None,
                    "incVatDkk": _make_range(spec["minIncVatDkk"], spec["maxIncVatDkk"]),
                    "unitRateDescription": None,
                    "extraDays": spec["extraDays"],
                    "permitLeadDaysEstimate": permit_est,
                    "stopWorkRequired": False,
                    "insuranceNotificationRequired": False,
                    "requiresAuthorizedTrade": spec["requiresAuthorizedTrade"],
                    "source": "dansk_byggeri_benchmark_2026_kk2",
                    "noteDa": spec["noteDa"],
                })
            else:
                assessments.append({
                    "key": "villa_structural_wall",
                    "canonicalDefect": spec["canonicalDefect"],
                    "labelDa": "Bærende væg i enfamiliehus (KK1 statik & stålbjælke)",
                    "detected": True,
                    "regulatoryTier": "tier_2_authorization_gate",
                    "pricingStatus": "priced",
                    "deduplicatedGroup": None,
                    "incVatDkk": _make_range(35000, 70500),
                    "unitRateDescription": None,
                    "extraDays": 14,
                    "permitLeadDaysEstimate": 14,
                    "stopWorkRequired": False,
                    "insuranceNotificationRequired": False,
                    "requiresAuthorizedTrade": "Rådgivende ingeniør (KK1 statik 5.400–8.000 kr.)",
                    "source": "dansk_byggeri_benchmark_2026_kk1",
                    "noteDa": "Enfamiliehus (KK1): kræver statisk beregning (5,4–8 t.kr.) og stålbjælke, men typisk ikke certificeret statiker.",
                })
            continue

        if match_tpl and spec["minIncVatDkk"] is not None:
            tpl = tpl_map[match_tpl]
            suppressed_tpl_keys.add(match_tpl)
            assessments.append({
                "key": c_key,
                "canonicalDefect": spec["canonicalDefect"],
                "labelDa": tpl["label_da"],
                "detected": True,
                "regulatoryTier": spec["regulatoryTier"],
                "pricingStatus": "priced",
                "deduplicatedGroup": None,
                "incVatDkk": _make_range(
                    float(tpl["min_ex_vat_dkk"]) * vat_multiplier,
                    float(tpl["max_ex_vat_dkk"]) * vat_multiplier,
                ),
                "unitRateDescription": None,
                "extraDays": int(tpl.get("extra_days", 0)),
                "permitLeadDaysEstimate": spec["permitLeadDaysEstimate"],
                "stopWorkRequired": spec["stopWorkRequired"],
                "insuranceNotificationRequired": spec["insuranceNotificationRequired"],
                "requiresAuthorizedTrade": spec["requiresAuthorizedTrade"],
                "source": f"template_risk_adder:{tpl['key']}",
                "noteDa": spec["noteDa"],
            })
            continue

        area_m2 = (affected_areas_by_hazard or {}).get(c_key)
        if c_key == "lead":
            if area_m2 is not None and area_m2 > 0:
                assessments.append({
                    "key": "lead",
                    "canonicalDefect": "lead",
                    "labelDa": spec["labelDa"],
                    "detected": True,
                    "regulatoryTier": spec["regulatoryTier"],
                    "pricingStatus": "priced",
                    "deduplicatedGroup": spec.get("hazmatGroup"),
                    "incVatDkk": _make_range(600.0 * area_m2, 700.0 * area_m2),
                    "unitRateDescription": spec["unitRateDescription"],
                    "extraDays": spec["extraDays"],
                    "permitLeadDaysEstimate": spec["permitLeadDaysEstimate"],
                    "stopWorkRequired": False,
                    "insuranceNotificationRequired": False,
                    "requiresAuthorizedTrade": spec["requiresAuthorizedTrade"],
                    "source": "dansk_byggeri_benchmark_2026",
                    "noteDa": spec["noteDa"],
                })
            else:
                assessments.append({
                    "key": "lead",
                    "canonicalDefect": "lead",
                    "labelDa": spec["labelDa"],
                    "detected": True,
                    "regulatoryTier": spec["regulatoryTier"],
                    "pricingStatus": "unit_rate_pending_measurement",
                    "deduplicatedGroup": spec.get("hazmatGroup"),
                    "incVatDkk": None,
                    "unitRateDescription": spec["unitRateDescription"],
                    "extraDays": spec["extraDays"],
                    "permitLeadDaysEstimate": spec["permitLeadDaysEstimate"],
                    "stopWorkRequired": False,
                    "insuranceNotificationRequired": False,
                    "requiresAuthorizedTrade": spec["requiresAuthorizedTrade"],
                    "source": "dansk_byggeri_benchmark_2026",
                    "noteDa": spec["noteDa"],
                })
            continue

        if c_key in ("pcb", "pah"):
            assessments.append({
                "key": c_key,
                "canonicalDefect": spec["canonicalDefect"],
                "labelDa": spec["labelDa"],
                "detected": True,
                "regulatoryTier": spec["regulatoryTier"],
                "pricingStatus": "unpriced_assessment_required",
                "deduplicatedGroup": spec.get("hazmatGroup"),
                "incVatDkk": None,
                "unitRateDescription": spec["unitRateDescription"],
                "extraDays": spec["extraDays"],
                "permitLeadDaysEstimate": spec["permitLeadDaysEstimate"],
                "stopWorkRequired": False,
                "insuranceNotificationRequired": False,
                "requiresAuthorizedTrade": spec["requiresAuthorizedTrade"],
                "source": "dansk_byggeri_benchmark_2026",
                "noteDa": spec["noteDa"],
            })
            continue

        if c_key == "uneven_joists" and area_m2 is not None and area_m2 > 0:
            if match_tpl:
                suppressed_tpl_keys.add(match_tpl)
            assessments.append({
                "key": "uneven_joists",
                "canonicalDefect": "uneven_joists",
                "labelDa": f"{spec['labelDa']} ({area_m2:g} m²)",
                "detected": True,
                "regulatoryTier": spec["regulatoryTier"],
                "pricingStatus": "priced",
                "deduplicatedGroup": None,
                "incVatDkk": _make_range(5000.0 + 1200.0 * area_m2, 8500.0 + 1500.0 * area_m2),
                "unitRateDescription": spec["unitRateDescription"],
                "extraDays": spec["extraDays"],
                "permitLeadDaysEstimate": spec["permitLeadDaysEstimate"],
                "stopWorkRequired": False,
                "insuranceNotificationRequired": False,
                "requiresAuthorizedTrade": spec["requiresAuthorizedTrade"],
                "source": "dansk_byggeri_benchmark_2026",
                "noteDa": spec["noteDa"],
            })
            continue

        if spec["minIncVatDkk"] is not None and spec["maxIncVatDkk"] is not None:
            if match_tpl:
                suppressed_tpl_keys.add(match_tpl)
            assessments.append({
                "key": c_key,
                "canonicalDefect": spec["canonicalDefect"],
                "labelDa": spec["labelDa"],
                "detected": True,
                "regulatoryTier": spec["regulatoryTier"],
                "pricingStatus": "priced",
                "deduplicatedGroup": None,
                "incVatDkk": _make_range(spec["minIncVatDkk"], spec["maxIncVatDkk"]),
                "unitRateDescription": spec.get("unitRateDescription"),
                "extraDays": spec["extraDays"],
                "permitLeadDaysEstimate": spec["permitLeadDaysEstimate"],
                "stopWorkRequired": spec["stopWorkRequired"],
                "insuranceNotificationRequired": spec["insuranceNotificationRequired"],
                "requiresAuthorizedTrade": spec["requiresAuthorizedTrade"],
                "source": "dansk_byggeri_benchmark_2026",
                "noteDa": spec["noteDa"],
            })

    return {
        "assessments": assessments,
        "hazmat_screening_triggered": hazmat_triggered,
        "hazmat_screening_range_inc_vat": _make_range(2495, 12000) if hazmat_triggered else None,
        "suppressed_template_keys": suppressed_tpl_keys,
    }


def evaluate_media_access_and_safety_gates(
    *,
    video: dict[str, Any] | None,
    resolved_era: str,
    building_type: str,
    access: dict[str, Any] | None,
    active_risk_keys: list[str],
) -> list[dict[str, Any]]:
    gates: list[dict[str, Any]] = []
    v = video or {}
    acc = access or {}
    existing_codes = set(v.get("safety_gates") or [])
    risk_set = {k.lower() for k in active_risk_keys}

    if (
        "ASBESTOS_SUSPECT_LAB_TEST_MANDATORY" in existing_codes
        or bool(v.get("pre_1990_surface_unverified"))
        or "asbestos" in risk_set
        or "asbestos_abatement" in risk_set
        or "asbestos_suspect" in risk_set
    ):
        gates.append({
            "code": "ASBESTOS_SUSPECT_LAB_TEST_MANDATORY",
            "status": "blocked",
            "severity": "tier_2_authorization_gate",
            "messageDa": "Præ-1990 overflade/materiale kan ikke frikendes visuelt eller ved OCR alene. Akkrediteret asbestprøve (660–1.500 kr.) og evt. autoriseret sanering er påkrævet.",
            "blocksAutomatedQuoteExecution": True,
            "blocksManualStairHaul": False,
            "requiredActionDa": "Indsend DANAK-akkrediteret asbestanalyse eller autoriseret saneringsplan.",
        })

    if (
        "APARTMENT_STRUCTURAL_DRAWING_AND_STATIKER_REQUIRED" in existing_codes
        or (
            building_type == "apartment"
            and (
                bool(v.get("proposed_wall_removal"))
                or "apartment_structural_wall" in risk_set
                or "load_bearing_beam" in risk_set
            )
        )
    ):
        gates.append({
            "code": "APARTMENT_STRUCTURAL_DRAWING_AND_STATIKER_REQUIRED",
            "status": "blocked",
            "severity": "tier_2_authorization_gate",
            "messageDa": "Indgreb i væg i etageejendom kan aldrig godkendes ud fra video alene. Kræver originale konstruktionstegninger, certificeret statiker (KK2) og byggetilladelse (~3 mdr. i Kbh).",
            "blocksAutomatedQuoteExecution": True,
            "blocksManualStairHaul": False,
            "requiredActionDa": "Fremskaf bygningstegninger (Weblager/Filarkiv) og certificeret statiker-erklæring.",
        })

    if (
        "VERIFY_PE_CONTINUITY_AUTHORIZED_EL" in existing_codes
        or bool(v.get("pre_1975_grounded_socket_unverified"))
        or "missing_pe_continuity" in risk_set
    ):
        gates.append({
            "code": "VERIFY_PE_CONTINUITY_AUTHORIZED_EL",
            "status": "assessment_required",
            "severity": "tier_2_authorization_gate",
            "messageDa": "Stikkontakt med jordben i præ-1975 bolig kan ikke antages at have aktiv jordforbindelse ud fra dækslet alene.",
            "blocksAutomatedQuoteExecution": False,
            "blocksManualStairHaul": False,
            "requiredActionDa": "Autoriseret el-installatør skal måle og dokumentere virksom beskyttelsesleder (PE).",
        })

    if (
        "DRY_ROT_STOP_WORK_INSURANCE_GATE" in existing_codes
        or bool(v.get("dry_rot_suspected"))
        or "structural_dry_rot" in risk_set
        or "dry_rot" in risk_set
        or "aegte_hussvamp" in risk_set
    ):
        gates.append({
            "code": "DRY_ROT_STOP_WORK_INSURANCE_GATE",
            "status": "blocked",
            "severity": "tier_1_stop_work",
            "messageDa": "TIER 1 ARBEJDSSTOP: Mistanke om ægte hussvamp (art kan ikke bekræftes via video alene). Undlad at nedbryde eller tildække området, og anmeld til svampe-/ejerskifteforsikring straks.",
            "blocksAutomatedQuoteExecution": True,
            "blocksManualStairHaul": False,
            "requiredActionDa": "Anmeld til forsikringsselskab og afvent akkrediteret laboratorieanalyse.",
        })

    stair_w = _get_field(acc, "stair_width_cm", "stairWidthCm", v.get("stair_width_cm"))
    has_elev = _get_field(acc, "has_elevator", "hasElevator", v.get("has_elevator"))
    floor_num = _get_field(acc, "floor_number", "floorNumber", v.get("floor_number"))
    manual_ok = bool(_get_field(acc, "manual_haul_workaround_accepted", "manualHaulWorkaroundAccepted", False))
    narrow_unsafe = (stair_w is not None and float(stair_w) < 85.0) or (
        has_elev is False and floor_num is not None and int(floor_num) >= 2
    )

    if "NARROW_STAIR_MANUAL_HAUL_BLOCKED" in existing_codes or narrow_unsafe:
        gates.append({
            "code": "NARROW_STAIR_MANUAL_HAUL_BLOCKED",
            "status": "cleared_by_verified_evidence" if manual_ok else "blocked",
            "severity": "tier_2_authorization_gate",
            "messageDa": (
                "Adgangsvurdering gennemført og kvalificeret løfte-/hejseløsning godkendt for trappeadgang."
                if manual_ok
                else "Smal trappe (<85 cm) eller etagetransport uden elevator udløser ergonomisk arbejdspladsvurdering; manuel trappebæring er blokeret indtil hejs/skakt eller godkendt arbejdsmetode foreligger."
            ),
            "blocksAutomatedQuoteExecution": False,
            "blocksManualStairHaul": not manual_ok,
            "requiredActionDa": "Planlæg udvendigt materialehejs/nedfaldsskakt eller godkend dokumenteret transportplan.",
        })

    waste_kg = _get_field(acc, "estimated_waste_kg", "estimatedWasteKg", v.get("estimated_waste_kg"))
    if "WASTE_SORTING_OVER_1T_MANDATORY" in existing_codes or (waste_kg is not None and float(waste_kg) > 1000.0):
        gates.append({
            "code": "WASTE_SORTING_OVER_1T_MANDATORY",
            "status": "assessment_required",
            "severity": "tier_2_authorization_gate",
            "messageDa": f"Affaldsmængde overstiger 1 ton ({_round_half_up_int(float(waste_kg)) if waste_kg is not None else '>1.000'} kg): udløser lovpligtig kildesortering, miljøscreening og kommunal affaldsanmeldelse senest 14 dage før opstart.",
            "blocksAutomatedQuoteExecution": False,
            "blocksManualStairHaul": False,
            "requiredActionDa": "Udfyld kommunal affaldsanmeldelse og planlæg fraktionscontainere.",
        })

    return gates


@dataclass(frozen=True)
class UnitEconomicsQuote:
    catalog_item_id: str
    template_id: str | None
    service_name: str
    scope_value: float
    min_inc_vat_dkk: int
    max_inc_vat_dkk: int
    mid_inc_vat_dkk: int
    estimated_hours_min: float
    estimated_hours_max: float
    calendar_days_min: int
    calendar_days_max: int
    contingency_pct: float
    contingency_min_dkk: int
    contingency_max_dkk: int
    worst_case_max_dkk: int
    total_cogs_ex_vat_dkk: float
    projected_gross_profit_dkk: float
    target_gross_margin: float
    risk_factors: list[dict[str, Any]]
    inclusions_da: str
    exclusions_da: str
    is_emergency: bool
    pricing_unit: str = "fixed"
    roundtrip_km: float = 30.0
    costs_ex_vat_dkk: dict[str, float] = field(default_factory=dict)
    sell_price_ex_vat_min_dkk: float = 0.0
    sell_price_ex_vat_mid_dkk: float = 0.0
    sell_price_ex_vat_max_dkk: float = 0.0
    vat_rate: float = 0.25
    active_site_days_min: int = 1
    active_site_days_max: int = 1
    curing_and_lead_days: int = 0
    line_items: list[dict[str, Any]] = field(default_factory=list)
    labor_breakdown: list[dict[str, Any]] = field(default_factory=list)
    contingency_policy: dict[str, Any] = field(default_factory=dict)
    municipal_access: dict[str, Any] = field(default_factory=dict)
    hidden_defect_assessments: list[dict[str, Any]] = field(default_factory=list)
    safety_gates: list[dict[str, Any]] = field(default_factory=list)
    structured_ledger: dict[str, Any] = field(default_factory=dict)

    def to_canonical_dict(self) -> dict[str, Any]:
        return {
            "engineVersion": "unit-econ-v1",
            "templateId": self.template_id,
            "catalogItemId": self.catalog_item_id,
            "serviceName": self.service_name,
            "pricingUnit": self.pricing_unit,
            "scopeValue": self.scope_value,
            "roundtripKm": self.roundtrip_km,
            "isEmergency": self.is_emergency,
            "costsExVatDkk": self.costs_ex_vat_dkk,
            "economics": {
                "targetGrossMargin": self.target_gross_margin,
                "projectedGrossProfitDkk": self.projected_gross_profit_dkk,
                "sellPriceExVatMidDkk": self.sell_price_ex_vat_mid_dkk,
                "sellPriceExVatMinDkk": self.sell_price_ex_vat_min_dkk,
                "sellPriceExVatMaxDkk": self.sell_price_ex_vat_max_dkk,
                "vatRate": self.vat_rate,
                "sellPriceIncVatMidDkk": self.mid_inc_vat_dkk,
                "sellPriceIncVatMinDkk": self.min_inc_vat_dkk,
                "sellPriceIncVatMaxDkk": self.max_inc_vat_dkk,
            },
            "duration": {
                "estimatedHoursMin": self.estimated_hours_min,
                "estimatedHoursMax": self.estimated_hours_max,
                "activeSiteDaysMin": self.active_site_days_min,
                "activeSiteDaysMax": self.active_site_days_max,
                "curingAndLeadDays": self.curing_and_lead_days,
                "calendarDaysMin": self.calendar_days_min,
                "calendarDaysMax": self.calendar_days_max,
            },
            "riskAndContingency": {
                "contingencyPct": self.contingency_pct,
                "contingencyMinIncVatDkk": self.contingency_min_dkk,
                "contingencyMaxIncVatDkk": self.contingency_max_dkk,
                "worstCaseIncVatMaxDkk": self.worst_case_max_dkk,
                "riskFactors": self.risk_factors,
                "inclusionsDa": self.inclusions_da,
                "exclusionsDa": self.exclusions_da,
            },
            "lineItems": self.line_items,
            "laborBreakdown": self.labor_breakdown,
            "contingencyPolicy": self.contingency_policy,
            "municipalAccess": self.municipal_access,
            "hiddenDefectAssessments": self.hidden_defect_assessments,
            "safetyGates": self.safety_gates,
            "structuredLedger": self.structured_ledger,
        }


def compute_unit_economics_quote(
    ledger: dict[str, Any],
    *,
    catalog_item_id: str,
    scope_value: float | None = None,
    roundtrip_km: float | None = None,
    is_emergency: bool = False,
    complexity_factor: float | None = None,
    active_risk_keys: list[str] | None = None,
    recommended_contingency_pct: float | None = None,
    video_inspection: dict[str, Any] | None = None,
    work_mode: str | None = None,
    recompute_labor_from_ok25: bool = False,
    property_age_year: int | None = None,
    property_era: str | None = None,
    building_type: str | None = None,
    work_scope_type: str | None = None,
    includes_mep: bool | None = None,
    risk_severity: str | None = None,
    access: dict[str, Any] | None = None,
    affected_areas_by_hazard: dict[str, float] | None = None,
    adopt_recommended_contingency: bool = False,
    adopt_pre_inspection_package: bool = False,
    finish_tier: str | None = None,
    materials_supplied_by: str | None = None,
    pricing_lessons: list[dict[str, Any]] | None = None,
) -> UnitEconomicsQuote:
    templates = ledger.get("templates") or []
    template = next(
        (t for t in templates if t.get("catalog_item_id") == catalog_item_id),
        None,
    )
    if not template:
        raise ValueError(f"No trade template found for '{catalog_item_id}'.")

    profile = ledger.get("profile") or {}
    video = video_inspection

    vat_rate = float(profile.get("vat_rate", 0.25))
    mat_markup = float(profile.get("default_material_markup_pct", 0.15))
    sub_markup_default = float(profile.get("default_subcontractor_markup_pct", 0.12))
    overhead_pct = float(profile.get("overhead_allocation_pct", 0.05))
    default_contingency = float(profile.get("default_contingency_pct", 0.15))
    band = _clamp(_finite_or(profile.get("uncertainty_band_pct", 0.10), 0.10), 0.02, 0.40)
    raw_billable_per_day = _finite_or(profile.get("billable_hours_per_day", 6.5), 6.5)
    billable_per_day = raw_billable_per_day if raw_billable_per_day > 0 else 6.5
    emergency_ot_mult = float(profile.get("emergency_overtime_multiplier", 2.0))
    default_margin = float(profile.get("default_target_gross_margin", 0.30))

    pricing_unit = template.get("pricing_unit", "fixed")
    default_scope = float(template.get("default_scope_value", 1.0))
    min_scope = float(template.get("min_scope_value", 1.0))
    max_scope = float(template.get("max_scope_value", 2500.0))

    if pricing_unit == "hour" and (scope_value is None or not min_scope <= float(scope_value) <= max_scope or float(scope_value) <= 0):
        raise ValueError("Explicit hours within the configured range are required")
    video_scope = video.get("estimated_scope_value") if video else None
    if pricing_unit in ("fixed", "callout"):
        scope = 1.0
    else:
        raw_scope = (
            _finite_or(scope_value, default_scope)
            if scope_value is not None
            else (_finite_or(video_scope, default_scope) if video_scope is not None else default_scope)
        )
        scope = _clamp(raw_scope, min_scope, max_scope)

    raw_complexity = (
        complexity_factor
        if complexity_factor is not None
        else (video.get("complexity_factor", 1.0) if video else 1.0)
    )
    complexity = _clamp(_finite_or(raw_complexity, 1.0), 0.85, 1.35)
    emergency = bool(
        is_emergency
        or template.get("emergency_supported", False)
        or (video.get("active_emergency_detected", False) if video else False)
    )
    fleet_rules = _parse_json(template.get("fleet_rules"), {})
    default_km = _finite_or(fleet_rules.get("default_roundtrip_km", 30.0), 30.0)
    km = max(0.0, _finite_or(roundtrip_km, default_km))

    resolved_work_mode = (
        work_mode
        or template.get("work_mode")
        or ("service" if pricing_unit in ("hour", "callout") else "project")
    )

    materials = ledger.get("materials") or []
    labor_roles = _get_field(ledger, "labor_roles", "laborRoles", []) or []
    fleet_profiles = _get_field(ledger, "fleet_profiles", "fleetProfiles", []) or []
    subcontractors = ledger.get("subcontractors") or []

    line_items: list[dict[str, Any]] = []

    # 1. Materials
    finish_tier_mult = 0.80 if finish_tier == "budget" else (1.35 if finish_tier == "premium" else 1.0)
    customer_supplied_materials = materials_supplied_by == "customer"
    materials_cost = 0.0
    if not customer_supplied_materials:
        for rule in _parse_json(template.get("bom_material_rules"), []):
            qty = max(0.0, float(rule.get("qty_base", 0)) + float(rule.get("qty_per_unit", 0)) * scope)
            if qty <= 0:
                continue
            mat = next(
                (m for m in materials if m.get("canonical_category") == rule.get("canonical_category")),
                None,
            )
            if not mat:
                raise ValueError(f'Missing required supplier material category "{rule.get("canonical_category")}" in tenant cost ledger.')
            is_tile = is_tile_material(mat, rule.get("canonical_category"))
            waste_res = resolve_material_waste_factor(
                rule_waste_override=rule.get("waste_pct_override"),
                material_default_waste=mat.get("default_waste_pct"),
                profile=profile,
                is_tile=is_tile,
            )
            waste = waste_res["wastePct"]
            net_cost = float(mat["net_unit_cost_dkk"]) * finish_tier_mult
            line_cost = qty * (1.0 + waste) * net_cost * (1.0 + mat_markup)
            materials_cost += line_cost
            sku = str(mat.get("supplier_sku") or mat.get("canonical_category") or "MAT")
            sup_name = str(mat.get("supplier_name") or "Grossist")
            mat_name = str(mat.get("name") or mat.get("canonical_category") or sku)
            li: dict[str, Any] = {
                "kind": "material",
                "code": sku,
                "label": f"{mat_name} ({sup_name})",
                "quantity": _round2(qty),
                "unit": str(mat.get("base_unit") or "stk"),
                "unitCostExVatDkk": _round2(net_cost),
                "wasteFactorPct": _round2(waste),
                "markupPct": _round2(mat_markup),
                "lineCostExVatDkk": _round2(line_cost),
                "source": sup_name,
                "supplierSku": sku,
                "wasteSource": waste_res["wasteSource"],
                "ledgerSection": "base_renovation_scope",
            }
            if mat.get("cost_basis") is not None:
                li["costBasis"] = mat["cost_basis"]
            if "list_price_ex_vat_dkk" in mat:
                li["listPriceExVatDkk"] = mat["list_price_ex_vat_dkk"]
            if "discount_pct" in mat:
                li["discountPct"] = mat["discount_pct"]
            line_items.append(li)

    # 2. Labor
    labor_cost = 0.0
    total_man_hours = 0.0
    max_single_trade_hours = 0.0
    sum_trade_base_hours = 0.0
    active_trade_count = 0
    labor_breakdown: list[dict[str, Any]] = []
    for rule in _parse_json(template.get("labor_rules"), []):
        base_hrs = max(
            0.0,
            (float(rule.get("hours_base", 0)) + float(rule.get("hours_per_unit", 0)) * scope)
            * complexity,
        )
        crew = max(1.0, float(rule.get("crew_size", 1)))
        man_hours = base_hrs * crew
        if man_hours <= 0:
            continue
        role = next((r for r in labor_roles if r.get("role_code") == rule.get("role_code")), None)
        if not role:
            raise ValueError(f'Missing required labor role "{rule.get("role_code")}" in tenant cost ledger.')

        role_code = str(role["role_code"])
        role_name = str(role.get("role_name") or role_code)
        trade_agreement = role.get("trade_agreement") or infer_trade_agreement_from_role_code(role_code)
        base_wage = role.get("base_hourly_wage_dkk")
        explicit_eff = role.get("effective_billable_cost_per_hour_dkk")
        use_ok25 = (
            base_wage is not None
            and float(base_wage) > 0
            and (
                explicit_eff is None
                or bool(role.get("prefer_ok25_decomposition"))
                or recompute_labor_from_ok25
                or work_mode is not None
            )
        )

        if use_ok25:
            mode_util = (
                role.get("service_utilization_rate")
                if resolved_work_mode == "service"
                else role.get("project_utilization_rate")
            )
            cand_util = mode_util if mode_util is not None else (
                role.get("utilization_rate") if role.get("utilization_override_verified") else None
            )
            ok25 = compute_ok25_loaded_labor_rate(
                base_hourly_wage_dkk=float(base_wage),
                work_mode=resolved_work_mode,
                trade_agreement=trade_agreement,
                utilization_rate=float(cand_util) if cand_util is not None else None,
                allow_out_of_band_override=bool(role.get("utilization_override_verified")),
                productive_hours_base=float(role.get("productive_hours_per_year") or PRODUCTIVE_HOURS_PER_YEAR),
                feriepenge_pct=role.get("feriepenge_pct"),
                sh_fritvalg_pct=role.get("sh_fritvalg_pct"),
                employer_pension_pct=role.get("employer_pension_pct"),
                health_scheme_pct=role.get("health_scheme_pct"),
                annual_statutory_fixed_dkk=role.get("annual_statutory_fixed_dkk"),
                collective_fund_dkk_per_hour=role.get("collective_fund_dkk_per_hour"),
                workers_comp_pct=role.get("workers_comp_pct"),
                sick_pay_pct=role.get("sick_pay_pct"),
                g_days_pct=role.get("g_days_pct"),
            )
            base_eff_rate = ok25["effectiveBillableCostPerHourDkk"]
            labor_breakdown.append({
                "roleCode": role_code,
                "roleName": role_name,
                "workMode": resolved_work_mode,
                "tradeAgreement": trade_agreement,
                "rateSource": "ok25_decomposed",
                "productiveHoursBase": ok25["productiveHoursBase"],
                "utilizationRate": ok25["utilizationRate"],
                "utilizationWithinModeBand": ok25["utilizationWithinModeBand"],
                "billableHoursPerYear": ok25["billableHoursPerYear"],
                "baseHourlyWageDkk": ok25["baseHourlyWageDkk"],
                "directCompoundedBurdenPct": ok25["directCompoundedBurdenPct"],
                "statisticalLoadPct": ok25["statisticalLoadPct"],
                "statutoryFixedPerProductiveHourDkk": ok25["statutoryFixedPerProductiveHourDkk"],
                "collectiveFundPerProductiveHourDkk": ok25["collectiveFundPerProductiveHourDkk"],
                "totalEmployerBurdenPct": ok25["totalEmployerBurdenPct"],
                "loadedCostPerPresenceHourDkk": ok25["loadedCostPerPresenceHourDkk"],
                "effectiveBillableCostPerHourDkk": ok25["effectiveBillableCostPerHourDkk"],
            })
        else:
            base_eff_rate = float(explicit_eff)
            util_val = float(
                role.get("utilization_rate")
                if role.get("utilization_rate") is not None
                else WORK_MODE_UTILIZATION_POLICY[resolved_work_mode]["default_rate"]
            )
            band_policy = WORK_MODE_UTILIZATION_POLICY[resolved_work_mode]
            prod_hrs = float(role.get("productive_hours_per_year") or PRODUCTIVE_HOURS_PER_YEAR)
            labor_breakdown.append({
                "roleCode": role_code,
                "roleName": role_name,
                "workMode": resolved_work_mode,
                "tradeAgreement": trade_agreement,
                "rateSource": "explicit_effective_rate",
                "productiveHoursBase": prod_hrs,
                "utilizationRate": _round4(util_val),
                "utilizationWithinModeBand": band_policy["min_rate"] <= util_val <= band_policy["max_rate"],
                "billableHoursPerYear": _round2(prod_hrs * util_val),
                "baseHourlyWageDkk": float(base_wage) if base_wage is not None else None,
                "directCompoundedBurdenPct": None,
                "statisticalLoadPct": None,
                "statutoryFixedPerProductiveHourDkk": None,
                "collectiveFundPerProductiveHourDkk": None,
                "totalEmployerBurdenPct": None,
                "loadedCostPerPresenceHourDkk": None,
                "effectiveBillableCostPerHourDkk": _round2(base_eff_rate),
            })

        apply_ot = bool(rule.get("overtime") or (emergency and template.get("emergency_supported")))
        ot_mult = (
            max(float(role.get("overtime_multiplier", 1.5)), emergency_ot_mult)
            if apply_ot
            else 1.0
        )
        rate = base_eff_rate * ot_mult
        line_cost = man_hours * rate
        labor_cost += line_cost
        total_man_hours += man_hours
        max_single_trade_hours = max(max_single_trade_hours, base_hrs)
        sum_trade_base_hours += base_hrs
        active_trade_count += 1
        line_items.append({
            "kind": "labor",
            "code": role_code,
            "label": f"{role_name}{' (akut/overtid)' if apply_ot else ''}",
            "quantity": _round2(man_hours),
            "unit": "timer",
            "unitCostExVatDkk": _round2(rate),
            "wasteFactorPct": 0,
            "markupPct": 0,
            "lineCostExVatDkk": _round2(line_cost),
            "source": (
                f"ok25_labor:{role_code}:{resolved_work_mode}"
                if use_ok25
                else f"labor_ledger:{role_code}"
            ),
            "ledgerSection": "base_renovation_scope",
        })

    # 3. Fleet
    fleet_cost = 0.0
    fleet_parking_included_ex_vat = 0.0
    trips = max(
        1,
        math.ceil(
            float(fleet_rules.get("trips_base", 1))
            + float(fleet_rules.get("trips_per_unit", 0)) * scope
        ),
    )
    fleet = next(
        (f for f in fleet_profiles if f.get("vehicle_class") == fleet_rules.get("vehicle_class")),
        None,
    )
    if fleet is None and fleet_profiles:
        fleet = fleet_profiles[0]
    if fleet:
        fleet_parking_included_ex_vat = float(fleet.get("parking_toll_default_dkk", 0) or 0)
        per_trip = (
            float(fleet["fixed_dispatch_fee_dkk"])
            + km * float(fleet["variable_dkk_per_km"])
            + fleet_parking_included_ex_vat
        )
        fleet_cost = trips * per_trip
        v_class = str(fleet.get("vehicle_class") or "servicevogn")
        v_label = str(fleet.get("label") or v_class)
        km_str = f"{int(km)}" if km == int(km) else f"{km:g}"
        line_items.append({
            "kind": "fleet",
            "code": v_class,
            "label": f"{v_label} ({trips} besøg × {km_str} km t/r)",
            "quantity": trips,
            "unit": "kørsel",
            "unitCostExVatDkk": _round2(per_trip),
            "wasteFactorPct": 0,
            "markupPct": 0,
            "lineCostExVatDkk": _round2(fleet_cost),
            "source": f"fleet_profile:{v_class}",
            "ledgerSection": "base_renovation_scope",
        })

    # 4. Subcontractors
    sub_cost = 0.0
    existing_sub_codes: set[str] = set()
    for rule in _parse_json(template.get("subcontractor_rules"), []):
        qty = max(0.0, float(rule.get("qty_base", 0)) + float(rule.get("qty_per_unit", 0)) * scope)
        if qty <= 0:
            continue
        sub = next((s for s in subcontractors if s.get("rate_code") == rule.get("rate_code")), None)
        if not sub:
            raise ValueError(f'Missing required subcontractor rate "{rule.get("rate_code")}" in tenant cost ledger.')
        r_code = str(sub["rate_code"])
        existing_sub_codes.add(r_code)
        mk = sub.get("markup_pct_override")
        sub_mk = float(mk) if mk is not None else sub_markup_default
        unit_c = float(sub["unit_cost_ex_vat_dkk"])
        line_cost = qty * unit_c * (1.0 + sub_mk)
        sub_cost += line_cost
        line_items.append({
            "kind": "subcontractor",
            "code": r_code,
            "label": str(sub.get("label") or r_code),
            "quantity": _round2(qty),
            "unit": str(sub.get("unit") or "fixed"),
            "unitCostExVatDkk": _round2(unit_c),
            "wasteFactorPct": 0,
            "markupPct": _round2(sub_mk),
            "lineCostExVatDkk": _round2(line_cost),
            "source": f"subcontractor:{r_code}",
            "ledgerSection": "base_renovation_scope",
        })

    direct_cogs = materials_cost + labor_cost + fleet_cost + sub_cost
    overhead = direct_cogs * overhead_pct
    if overhead > 0:
        line_items.append({
            "kind": "overhead",
            "code": "overhead_allocation",
            "label": f"Administration, værktøj & garanti ({_round_half_up_int(overhead_pct * 100)}%)",
            "quantity": 1,
            "unit": "sats",
            "unitCostExVatDkk": _round2(overhead),
            "wasteFactorPct": 0,
            "markupPct": 0,
            "lineCostExVatDkk": _round2(overhead),
            "source": "economic_profile_overhead",
            "ledgerSection": "base_renovation_scope",
        })
    total_cogs = direct_cogs + overhead
    emergency_adder = 2200.0 if (emergency and not template.get("emergency_supported")) else 0.0
    if emergency_adder > 0:
        line_items.append({
            "kind": "overhead",
            "code": "emergency_dispatch_surcharge",
            "label": "Akut udrykningstillæg (ex. moms)",
            "quantity": 1,
            "unit": "sats",
            "unitCostExVatDkk": emergency_adder,
            "wasteFactorPct": 0,
            "markupPct": 0,
            "lineCostExVatDkk": emergency_adder,
            "source": "emergency_dispatch_policy",
            "ledgerSection": "base_renovation_scope",
        })

    margin_override = template.get("target_gross_margin_override")
    target_margin = _clamp(
        float(margin_override) if margin_override is not None else default_margin,
        0.0,
        0.85,
    )
    min_charge = float(template.get("min_charge_ex_vat_dkk", 0.0))

    base_sell_mid_ex_vat = (total_cogs + emergency_adder) / (1.0 - target_margin)
    matching_lessons = [
        l for l in (pricing_lessons or [])
        if isinstance(l, dict) and (not l.get("catalog_item_id") or l.get("catalog_item_id") == catalog_item_id)
    ]
    raw_sell_mid_ex_vat = base_sell_mid_ex_vat
    if matching_lessons:
        total_pct = _clamp(sum(_finite_or(l.get("adjustment_pct"), 0.0) for l in matching_lessons), -0.30, 0.50)
        total_fixed = _clamp(sum(_finite_or(l.get("fixed_adder_ex_vat_dkk"), 0.0) for l in matching_lessons), -50000.0, 150000.0)
        calibrated = max(0.0, base_sell_mid_ex_vat * (1.0 + total_pct) + total_fixed)
        delta = _round2(calibrated - base_sell_mid_ex_vat)
        if delta != 0:
            rules_str = " · ".join(str(l.get("correction_rule") or "") for l in matching_lessons)[:140]
            line_items.append({
                "kind": "overhead",
                "code": "learned_pricing_calibration",
                "label": f"Priskalibrering fra {len(matching_lessons)} læring(er): {rules_str}",
                "quantity": 1,
                "unit": "kalibrering",
                "unitCostExVatDkk": delta,
                "wasteFactorPct": 0,
                "markupPct": 0,
                "lineCostExVatDkk": delta,
                "source": "quote_pricing_lessons",
                "ledgerSection": "base_renovation_scope",
            })
        raw_sell_mid_ex_vat = calibrated

    sell_mid_ex_vat = max(min_charge, raw_sell_mid_ex_vat)
    sell_min_ex_vat = max(min_charge, sell_mid_ex_vat * (1.0 - band))
    sell_max_ex_vat = sell_mid_ex_vat * (1.0 + band)
    vat_mult = 1.0 + vat_rate

    inc_min = _round_half_up_int(sell_min_ex_vat * vat_mult)
    inc_mid = _round_half_up_int(sell_mid_ex_vat * vat_mult)
    inc_max = _round_half_up_int(sell_max_ex_vat * vat_mult)

    hours_min = _round2(max(1.0, total_man_hours * 0.9))
    hours_max = _round2(max(hours_min, total_man_hours * 1.15))
    effective_site_hours = (
        max_single_trade_hours + 0.35 * (sum_trade_base_hours - max_single_trade_hours)
        if active_trade_count >= 2
        else max_single_trade_hours
    )
    site_min = max(1, math.ceil((effective_site_hours * 0.9 or hours_min) / billable_per_day))
    site_max = max(site_min, math.ceil((effective_site_hours * 1.15 or hours_max) / billable_per_day))
    curing_days = int(template.get("curing_days_base", 0))
    lead_days = int(template.get("lead_time_days_base", 0))
    cal_min = max(1, site_min + curing_days + lead_days)
    cal_max = max(cal_min, site_max + curing_days + lead_days + math.ceil(site_max * 0.15))

    # Collect risk flags & video metadata
    video_hazards: list[str] = []
    merged_areas: dict[str, float] = dict(affected_areas_by_hazard or {})
    if video:
        for h in video.get("suspected_hazards") or []:
            if isinstance(h, str):
                video_hazards.append(h)
            elif isinstance(h, dict) and h.get("hazard"):
                video_hazards.append(str(h["hazard"]))
                if h.get("affected_area_m2") is not None:
                    merged_areas[str(h["hazard"])] = float(h["affected_area_m2"])

    combined_risks: list[str] = []
    seen_risks: set[str] = set()
    for k in [
        *(active_risk_keys or []),
        *((video.get("occluded_risk_flags") or []) if video else []),
        *video_hazards,
    ]:
        if k not in seen_risks:
            seen_risks.add(k)
            combined_risks.append(k)
    flag_set = set(combined_risks)

    eff_age_year = property_age_year if property_age_year is not None else (video.get("building_age_year") if video else None)
    eff_era = resolve_property_era_from_year(
        eff_age_year,
        property_era if property_era is not None else (video.get("building_era") if video else None),
    )
    eff_btype = building_type if building_type is not None else (video.get("building_type") if video else None) or "unknown"

    safety_gates = evaluate_media_access_and_safety_gates(
        video=video,
        resolved_era=eff_era,
        building_type=eff_btype,
        access=access,
        active_risk_keys=combined_risks,
    )

    muni_raw = _get_field(access or {}, "municipality", "municipality") or (video.get("municipality") if video else None)
    muni_canonical = normalize_municipality_name(muni_raw)
    hoist_sub = next(
        (s for s in subcontractors if s.get("rate_code") in ("materialehejs", "hoist")),
        None,
    )
    has_wall_permit = eff_btype == "apartment" and (
        "apartment_structural_wall" in flag_set
        or "load_bearing_beam" in flag_set
        or bool(video and video.get("proposed_wall_removal"))
    )

    merged_access: dict[str, Any] | None = None
    if access is not None or (
        video is not None
        and any(
            video.get(f) is not None
            for f in ("municipality", "stair_width_cm", "has_elevator", "estimated_waste_kg", "floor_number")
        )
    ):
        merged_access = dict(access or {})
        if "municipality" not in merged_access and video:
            merged_access["municipality"] = video.get("municipality")
        if _get_field(merged_access, "stair_width_cm", "stairWidthCm") is None and video:
            merged_access["stair_width_cm"] = video.get("stair_width_cm")
        if _get_field(merged_access, "has_elevator", "hasElevator") is None and video:
            merged_access["has_elevator"] = video.get("has_elevator")
        if _get_field(merged_access, "floor_number", "floorNumber") is None and video:
            merged_access["floor_number"] = video.get("floor_number")
        if _get_field(merged_access, "estimated_waste_kg", "estimatedWasteKg") is None and video:
            merged_access["estimated_waste_kg"] = video.get("estimated_waste_kg")

    municipal_access = compute_municipal_access_allowances(
        access=merged_access,
        site_days_min=site_min,
        site_days_max=site_max,
        billable_hours_per_day=billable_per_day,
        vat_rate=vat_rate,
        existing_subcontractor_codes=existing_sub_codes,
        fleet_parking_included_ex_vat_dkk=fleet_parking_included_ex_vat,
        verified_hoist_rate_ex_vat_dkk=float(hoist_sub["unit_cost_ex_vat_dkk"]) if hoist_sub else None,
        has_structural_wall_permit=has_wall_permit,
    )

    template_adders = _parse_json(template.get("risk_adders"), [])
    defect_eval = evaluate_hidden_defect_adders(
        active_risk_keys=combined_risks,
        building_type=eff_btype,
        municipality_canonical=muni_canonical,
        template_risk_adders=template_adders,
        vat_multiplier=vat_mult,
        affected_areas_by_hazard=merged_areas,
        has_pre_1990_asbestos_gate=any(g["code"] == "ASBESTOS_SUSPECT_LAB_TEST_MANDATORY" for g in safety_gates),
        has_apartment_wall_gate=any(g["code"] == "APARTMENT_STRUCTURAL_DRAWING_AND_STATIKER_REQUIRED" for g in safety_gates),
        has_dry_rot_gate=any(g["code"] == "DRY_ROT_STOP_WORK_INSURANCE_GATE" for g in safety_gates),
        has_cloth_wiring_gate=any(g["code"] == "VERIFY_PE_CONTINUITY_AUTHORIZED_EL" for g in safety_gates),
    )

    model_rec = (
        recommended_contingency_pct
        if recommended_contingency_pct is not None
        else (video.get("recommended_contingency_pct") if video else None)
    )
    contingency_policy = resolve_contingency_policy(
        property_age_year=eff_age_year,
        property_era=eff_era,
        building_type=eff_btype,
        work_scope_type=work_scope_type if work_scope_type is not None else (video.get("work_scope_type") if video else None),
        includes_mep=includes_mep,
        risk_severity=risk_severity,
        model_recommended_pct=model_rec,
        profile_default_contingency_pct=default_contingency,
        template_trade_type=template.get("trade_type"),
        active_hazard_count=len(defect_eval["assessments"]) + len(combined_risks),
        has_tier1_hazard=any(g["severity"] == "tier_1_stop_work" for g in safety_gates),
    )

    contingency_pct = contingency_policy["appliedContingencyPct"]
    cont_min = _round_half_up_int(inc_min * contingency_pct)
    cont_max = _round_half_up_int(inc_max * contingency_pct)

    risk_factors: list[dict[str, Any]] = []
    triggered_max = 0
    for adder in template_adders:
        triggered = adder.get("key") in flag_set
        r_min = _round_half_up_int(float(adder.get("min_ex_vat_dkk", 0)) * vat_mult)
        r_max = _round_half_up_int(float(adder.get("max_ex_vat_dkk", 0)) * vat_mult)
        if triggered:
            triggered_max += r_max
        risk_factors.append({
            "key": adder.get("key"),
            "labelDa": adder.get("label_da"),
            "triggeredByVideo": triggered,
            "minExtraIncVatDkk": r_min,
            "maxExtraIncVatDkk": r_max,
            "extraDays": int(adder.get("extra_days", 0)),
        })

    # Build Structured 3-Section Ledger
    sec2_items: list[dict[str, Any]] = []
    sec2_unpriced: list[dict[str, Any]] = []

    if municipal_access["streetOccupancyCostIncVatDkk"] is not None:
        occ_m2_val = _get_field(merged_access or {}, "street_occupancy_m2", "streetOccupancyM2")
        sec2_items.append({
            "code": "municipal_street_occupancy",
            "label": f"Råden over vejareal ({municipal_access['canonicalMunicipality']})",
            "source": municipal_access["streetOccupancyRateDescription"] or "municipal_schedule",
            "quantity": float(occ_m2_val) if occ_m2_val is not None else 1,
            "unit": "m2_dage",
            "incVatDkk": municipal_access["streetOccupancyCostIncVatDkk"],
            "pricingStatus": "priced",
            "adopted": True,
            "deduplicatedFrom": None,
        })
    if municipal_access["parkingCostIncVatDkk"] is not None:
        sec2_items.append({
            "code": "municipal_parking",
            "label": f"Gadeparkering servicebil ({municipal_access['parkingZone'] or 'zone'})",
            "source": municipal_access["parkingRateSource"] or "municipal_schedule",
            "quantity": site_max,
            "unit": "dage",
            "incVatDkk": municipal_access["parkingCostIncVatDkk"],
            "pricingStatus": "priced",
            "adopted": True,
            "deduplicatedFrom": None,
        })
    if municipal_access["municipalPermitFeeIncVatDkk"] is not None and municipal_access["municipalPermitFeeIncVatDkk"]["max"] > 0:
        sec2_items.append({
            "code": "municipal_permit_fee",
            "label": f"Kommunalt byggesagsgebyr ({municipal_access['canonicalMunicipality']})",
            "source": f"municipal_schedule:{municipal_access['canonicalMunicipality']}",
            "quantity": 1,
            "unit": "sag",
            "incVatDkk": municipal_access["municipalPermitFeeIncVatDkk"],
            "pricingStatus": "priced",
            "adopted": True,
            "deduplicatedFrom": None,
        })
    for eq in municipal_access["equipmentAllowances"]:
        if eq["pricingStatus"] == "deduplicated_in_base":
            continue
        item_dict = {
            "code": f"access_{eq['kind']}",
            "label": eq["labelDa"],
            "source": eq["source"],
            "quantity": 1,
            "unit": "sats",
            "incVatDkk": eq["incVatDkk"] if eq["incVatDkk"] is not None else _make_range(0, 0),
            "pricingStatus": "priced" if eq["pricingStatus"] == "priced" else "unpriced_assessment_required",
            "adopted": True,
            "deduplicatedFrom": None,
            "noteDa": eq["noteDa"],
        }
        if eq["pricingStatus"] == "priced":
            sec2_items.append(item_dict)
        else:
            sec2_unpriced.append(item_dict)

    if municipal_access["requiresManualLookup"]:
        sec2_unpriced.append({
            "code": "municipal_access_unknown",
            "label": f"Ukendte kommunale takster for \"{municipal_access['municipalityInput'] or 'ukendt kommune'}\"",
            "source": "municipal_lookup_required",
            "quantity": 1,
            "unit": "sag",
            "incVatDkk": _make_range(0, 0),
            "pricingStatus": "unpriced_assessment_required",
            "adopted": True,
            "deduplicatedFrom": None,
            "noteDa": f"Kommunale satser mangler for: {', '.join(municipal_access['unknownItems'])}",
        })

    for rf in risk_factors:
        if not rf["triggeredByVideo"]:
            continue
        if rf["key"] in defect_eval["suppressed_template_keys"]:
            continue
        sec2_items.append({
            "code": f"risk_{rf['key']}",
            "label": rf["labelDa"],
            "source": f"template_risk_adder:{rf['key']}",
            "quantity": 1,
            "unit": "tillæg",
            "incVatDkk": _make_range(rf["minExtraIncVatDkk"], rf["maxExtraIncVatDkk"]),
            "pricingStatus": "priced",
            "adopted": True,
            "deduplicatedFrom": None,
        })

    if defect_eval["hazmat_screening_triggered"] and defect_eval["hazmat_screening_range_inc_vat"] is not None:
        sec2_items.append({
            "code": "env_hazmat_screening",
            "label": "Lovpligtig miljøscreening & affaldsanmeldelse (bly / PCB / PAH)",
            "source": "dansk_byggeri_benchmark_2026_grouped_hazmat",
            "quantity": 1,
            "unit": "pakke",
            "incVatDkk": defect_eval["hazmat_screening_range_inc_vat"],
            "pricingStatus": "priced",
            "adopted": True,
            "deduplicatedFrom": None,
            "noteDa": "Grupperet én gang på tværs af udløste bly/PCB/PAH-detektioner for at undgå dobbelttælling.",
        })

    for defect in defect_eval["assessments"]:
        if defect["pricingStatus"] == "priced" and defect["incVatDkk"] is not None:
            sec2_items.append({
                "code": f"defect_{defect['key']}",
                "label": defect["labelDa"],
                "source": defect["source"],
                "quantity": 1,
                "unit": "tillæg",
                "incVatDkk": defect["incVatDkk"],
                "pricingStatus": "priced",
                "adopted": True,
                "deduplicatedFrom": None,
                "noteDa": defect["noteDa"],
            })
        else:
            unit_desc = defect.get("unitRateDescription")
            note = f"{unit_desc} — {defect['noteDa']}" if unit_desc else defect["noteDa"]
            sec2_unpriced.append({
                "code": f"defect_{defect['key']}",
                "label": defect["labelDa"],
                "source": defect["source"],
                "quantity": 1,
                "unit": "vurdering",
                "incVatDkk": _make_range(0, 0),
                "pricingStatus": "unpriced_assessment_required",
                "adopted": True,
                "deduplicatedFrom": defect.get("deduplicatedGroup"),
                "noteDa": note,
            })

    sec2_total = {"min": 0, "mid": 0, "max": 0}
    for it in sec2_items:
        sec2_total = _add_ranges(sec2_total, it["incVatDkk"])

    base_range = {"min": inc_min, "mid": inc_mid, "max": inc_max}
    contingency_range = _make_range(cont_min, cont_max)

    pre_inspect_recommended = (
        contingency_policy["effectiveScopeType"] != "cosmetic"
        or contingency_policy["isAgeUnknown"]
        or len(defect_eval["assessments"]) > 0
    )

    pre_env = _make_range(0, 0) if defect_eval["hazmat_screening_triggered"] else _make_range(10000, 15000)
    pre_sewer = (
        _make_range(0, 0)
        if any(a["canonicalDefect"] == "sewer_subslab" for a in defect_eval["assessments"])
        else _make_range(1500, 5000)
    )
    pre_el = _make_range(1250, 1771)
    pre_eng = (
        _make_range(0, 0)
        if any(a["canonicalDefect"] in ("apartment_structural_wall", "uneven_joists") for a in defect_eval["assessments"])
        else _make_range(3500, 3500)
    )
    pre_inspect_range = (
        _add_ranges(_add_ranges(pre_env, pre_sewer), _add_ranges(pre_el, pre_eng))
        if pre_inspect_recommended
        else _make_range(0, 0)
    )

    sec3_items: list[dict[str, Any]] = [
        {
            "code": "recommended_contingency_reserve",
            "label": f"Anbefalet uforudset-buffer ({_round_half_up_int(contingency_pct * 100)}%, {contingency_policy['resolvedEra']})",
            "source": "contingency_policy_val_cost_004",
            "quantity": 1,
            "unit": "reserve",
            "incVatDkk": contingency_range,
            "pricingStatus": "priced",
            "adopted": bool(adopt_recommended_contingency),
            "deduplicatedFrom": None,
            "noteDa": contingency_policy["rationaleDa"],
        }
    ]
    if pre_inspect_recommended:
        dedup_tag = (
            "triggered_compliance_deduplicated"
            if (
                defect_eval["hazmat_screening_triggered"]
                or any(a["canonicalDefect"] == "sewer_subslab" for a in defect_eval["assessments"])
            )
            else None
        )
        sec3_items.append({
            "code": "recommended_pre_inspection_package",
            "label": "Anbefalet forundersøgelsespakke (miljøscreening, TV-kloak, el-tjek & ingeniør)",
            "source": "dansk_byggeri_benchmark_2026_forundersoegelse",
            "quantity": 1,
            "unit": "pakke",
            "incVatDkk": pre_inspect_range,
            "pricingStatus": "priced",
            "adopted": bool(adopt_pre_inspection_package),
            "deduplicatedFrom": dedup_tag,
            "noteDa": "Reduktion af skjulte byggerisici før fastprisaftale; eventuelle allerede udløste delprøver i sektion 2 er fratrukket.",
        })

    total_rec_reserves = _add_ranges(contingency_range, pre_inspect_range)
    adopted_reserves = _add_ranges(
        contingency_range if adopt_recommended_contingency else _make_range(0, 0),
        pre_inspect_range if adopt_pre_inspection_package else _make_range(0, 0),
    )
    committed_subtotal = _add_ranges(base_range, sec2_total)
    binding_total = _add_ranges(committed_subtotal, adopted_reserves)
    rec_outside_binding = {
        "min": total_rec_reserves["min"] - adopted_reserves["min"],
        "mid": total_rec_reserves["mid"] - adopted_reserves["mid"],
        "max": total_rec_reserves["max"] - adopted_reserves["max"],
    }
    advisory_total = _add_ranges(committed_subtotal, total_rec_reserves)

    sec2_sum_min = sum(it["incVatDkk"]["min"] for it in sec2_items)
    sec2_sum_mid = sum(it["incVatDkk"]["mid"] for it in sec2_items)
    sec2_sum_max = sum(it["incVatDkk"]["max"] for it in sec2_items)
    sec3_sum_min = sum(it["incVatDkk"]["min"] for it in sec3_items)
    sec3_sum_mid = sum(it["incVatDkk"]["mid"] for it in sec3_items)
    sec3_sum_max = sum(it["incVatDkk"]["max"] for it in sec3_items)

    reconciliation_ok = (
        sec2_total["min"] == sec2_sum_min
        and sec2_total["mid"] == sec2_sum_mid
        and sec2_total["max"] == sec2_sum_max
        and total_rec_reserves["min"] == sec3_sum_min
        and total_rec_reserves["mid"] == sec3_sum_mid
        and total_rec_reserves["max"] == sec3_sum_max
        and committed_subtotal["min"] == base_range["min"] + sec2_total["min"]
        and committed_subtotal["mid"] == base_range["mid"] + sec2_total["mid"]
        and committed_subtotal["max"] == base_range["max"] + sec2_total["max"]
        and binding_total["min"] == committed_subtotal["min"] + adopted_reserves["min"]
        and binding_total["mid"] == committed_subtotal["mid"] + adopted_reserves["mid"]
        and binding_total["max"] == committed_subtotal["max"] + adopted_reserves["max"]
        and advisory_total["min"] == committed_subtotal["min"] + total_rec_reserves["min"]
        and advisory_total["mid"] == committed_subtotal["mid"] + total_rec_reserves["mid"]
        and advisory_total["max"] == committed_subtotal["max"] + total_rec_reserves["max"]
    )

    structured_ledger = {
        "roundingRule": "integer_dkk_round_half_up",
        "baseRenovationScope": {
            "titleDa": "1. Basisrenovering & Entrepriseomfang",
            "incVatDkk": base_range,
            "exVatExactDkk": {
                "min": _round2(sell_min_ex_vat),
                "mid": _round2(sell_mid_ex_vat),
                "max": _round2(sell_max_ex_vat),
            },
            "lineItemCount": len(line_items),
        },
        "triggeredComplianceAndLogistics": {
            "titleDa": "2. Udløste Myndigheds-, Sanerings- & Adgangstillæg",
            "incVatDkk": sec2_total,
            "items": sec2_items,
            "unpricedItems": sec2_unpriced,
        },
        "recommendedContingencyAndPreInspection": {
            "titleDa": "3. Anbefalet Uforudset-Buffer & Forundersøgelsespakke (uden for bindende tilbud)",
            "contingencyReserveIncVatDkk": contingency_range,
            "preInspectionPackageIncVatDkk": pre_inspect_range,
            "preInspectionRecommended": pre_inspect_recommended,
            "totalRecommendedIncVatDkk": total_rec_reserves,
            "adoptedReservesIncVatDkk": adopted_reserves,
            "adoptRecommendedContingency": bool(adopt_recommended_contingency),
            "adoptPreInspectionPackage": bool(adopt_pre_inspection_package),
            "items": sec3_items,
        },
        "reconciliation": {
            "baseRenovationIncVatDkk": base_range,
            "triggeredComplianceAndLogisticsIncVatDkk": sec2_total,
            "committedSubtotalIncVatDkk": committed_subtotal,
            "recommendedReservesOutsideBindingIncVatDkk": rec_outside_binding,
            "adoptedReservesIncVatDkk": adopted_reserves,
            "bindingTotalIncVatDkk": binding_total,
            "advisoryTotalIncludingReservesIncVatDkk": advisory_total,
            "reconciliationCheckPassed": reconciliation_ok,
        },
    }

    costs_ex_vat = {
        "materials": _round2(materials_cost),
        "labor": _round2(labor_cost),
        "fleet": _round2(fleet_cost),
        "subcontractors": _round2(sub_cost),
        "overhead": _round2(overhead),
        "totalCogs": _round2(total_cogs),
    }

    return UnitEconomicsQuote(
        catalog_item_id=catalog_item_id,
        template_id=str(template.get("id")) if template.get("id") else None,
        service_name=str(template.get("name", catalog_item_id)),
        scope_value=scope,
        min_inc_vat_dkk=inc_min,
        max_inc_vat_dkk=inc_max,
        mid_inc_vat_dkk=inc_mid,
        estimated_hours_min=hours_min,
        estimated_hours_max=hours_max,
        calendar_days_min=cal_min,
        calendar_days_max=cal_max,
        contingency_pct=_round2(contingency_pct),
        contingency_min_dkk=cont_min,
        contingency_max_dkk=cont_max,
        worst_case_max_dkk=inc_max + max(sec2_total["max"], triggered_max) + cont_max,
        total_cogs_ex_vat_dkk=_round2(total_cogs),
        projected_gross_profit_dkk=_round2(sell_mid_ex_vat - total_cogs),
        target_gross_margin=_round2(target_margin),
        risk_factors=risk_factors,
        inclusions_da=str(template.get("inclusions_da", "")),
        exclusions_da=str(template.get("exclusions_da", "")),
        is_emergency=emergency,
        pricing_unit=pricing_unit,
        roundtrip_km=km,
        costs_ex_vat_dkk=costs_ex_vat,
        sell_price_ex_vat_min_dkk=_round2(sell_min_ex_vat),
        sell_price_ex_vat_mid_dkk=_round2(sell_mid_ex_vat),
        sell_price_ex_vat_max_dkk=_round2(sell_max_ex_vat),
        vat_rate=vat_rate,
        active_site_days_min=site_min,
        active_site_days_max=site_max,
        curing_and_lead_days=curing_days + lead_days,
        line_items=line_items,
        labor_breakdown=labor_breakdown,
        contingency_policy=contingency_policy,
        municipal_access=municipal_access,
        hidden_defect_assessments=defect_eval["assessments"],
        safety_gates=safety_gates,
        structured_ledger=structured_ledger,
    )
