"""Catalog-grounded estimate calculations, kept outside the LLM.

This is the Python counterpart of web/src/lib/estimation.ts. Structured values
are deliberately strict: JSON strings and booleans are not numeric prices.
"""

from __future__ import annotations

from dataclasses import dataclass
import math
import re
from typing import Any


class EstimateError(ValueError):
    """The requested work cannot be priced from the configured catalog."""


@dataclass(frozen=True)
class Estimate:
    catalog_item_id: str
    service: str
    minimum: float
    maximum: float
    midpoint: float
    square_meters: float | None
    vat_included: bool = False


def _number(value: Any, *, allow_zero: bool = False) -> float | None:
    """Mirror Zod's finite number checks without JavaScript-like coercion."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    try:
        result = float(value)
    except OverflowError:
        return None
    if not math.isfinite(result) or result < 0 or (result == 0 and not allow_zero):
        return None
    return result


def _legacy_number(token: str) -> float | None:
    """Parse a Danish display number such as 18.000,50 or 95000."""
    try:
        value = float(token.replace(".", "").replace(",", "."))
    except ValueError:
        return None
    return value if math.isfinite(value) and value > 0 else None


_LEGACY_NUMBER = r"(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?"


def _legacy_bracket(unit: str) -> tuple[float, float] | None:
    match = re.search(
        rf"typisk\s+({_LEGACY_NUMBER})\s*-\s*({_LEGACY_NUMBER})",
        unit,
        flags=re.IGNORECASE,
    )
    if not match:
        return None
    low = _legacy_number(match.group(1))
    high = _legacy_number(match.group(2))
    return (low, high) if low is not None and high is not None and low <= high else None


def _catalog_item(entry: Any, catalog_item_id: str) -> dict[str, Any]:
    if not isinstance(entry, dict) or not catalog_item_id:
        raise EstimateError("This project type is not configured for a valid estimate.")
    service = entry.get("service")
    unit = entry.get("unit")
    price = _number(entry.get("price_dkk"), allow_zero=True)
    if not isinstance(service, str) or len(service.strip()) < 2:
        raise EstimateError("This project type is not configured for a valid estimate.")
    if not isinstance(unit, str) or not unit.strip() or len(unit.strip()) > 240:
        raise EstimateError("This project type is not configured for a valid estimate.")
    if price is None:
        raise EstimateError("This project type is not configured for a valid estimate.")

    model = entry.get("estimate_model")
    if model is not None:
        if model not in ("fixed", "per_square_meter", "per_hour", "callout"):
            raise EstimateError("This project type is not configured for a valid estimate.")
        low = _number(entry.get("estimate_min_dkk"))
        high = _number(entry.get("estimate_max_dkk"))
        if low is None or high is None or low > high:
            raise EstimateError("This project type is not configured for a valid estimate.")
    else:
        for field in ("estimate_min_dkk", "estimate_max_dkk"):
            if entry.get(field) is not None and _number(entry.get(field)) is None:
                raise EstimateError("This project type is not configured for a valid estimate.")

    return {**entry, "service": service.strip(), "unit": unit.strip()}


def _infer_vat_included(item: dict[str, Any]) -> bool:
    if isinstance(item.get("vat_included"), bool):
        return bool(item["vat_included"])
    unit = str(item.get("unit") or "")
    has_ekskl = bool(re.search(r"ekskl\.?\s*moms", unit, flags=re.IGNORECASE))
    has_inkl = bool(re.search(r"inkl\.?\s*moms", unit, flags=re.IGNORECASE))
    if has_ekskl and has_inkl:
        raise EstimateError("Conflicting VAT labels")
    if has_ekskl and not has_inkl:
        return False
    return True


def calculate_estimate(
    catalog: list[dict[str, Any]],
    catalog_item_id: str,
    square_meters: Any = None,
) -> Estimate:
    """Validate the catalog item and scope, then compute a bounded integer range."""
    if not isinstance(catalog, list) or not isinstance(catalog_item_id, str):
        raise EstimateError("This project type is not configured for a valid estimate.")
    item = next(
        (
            entry
            for entry in catalog
            if isinstance(entry, dict) and entry.get("id") == catalog_item_id
        ),
        None,
    )
    item = _catalog_item(item, catalog_item_id)

    unit = item["unit"].strip()
    low = _number(item.get("estimate_min_dkk"))
    high = _number(item.get("estimate_max_dkk"))
    if low is None or high is None:
        legacy = _legacy_bracket(unit)
        if legacy is not None:
            low, high = legacy
    if low is None or high is None:
        raise EstimateError("No valid estimate bracket is configured for this project.")

    model = item.get("estimate_model")
    if model is None:
        lower = unit.lower()
        if "kvadratmeter" in lower or "m²" in lower:
            model = "per_square_meter"
        elif "pr. time" in lower or "timetakst" in lower or "hour" in lower:
            model = "per_hour"
        elif "udrykningsgebyr" in lower or "call-out" in lower or "udrykning" in lower:
            model = "callout"
        else:
            model = "fixed"

    scope = None
    if square_meters is not None:
        scope = _number(square_meters)
        if scope is None or scope > 100_000:
            raise EstimateError("Square meters must be a positive, realistic number.")

    if model == "per_square_meter":
        if scope is None:
            raise EstimateError("Square meters are required for this estimate.")
        low *= scope
        high *= scope
        if not math.isfinite(low) or not math.isfinite(high):
            raise EstimateError("The estimate exceeds the supported numeric range.")
    elif model == "per_hour":
        if scope is None:
            raise EstimateError("Explicit hours are required for hourly estimates.")
        hours = scope
        low *= hours
        high *= hours
        scope = None  # Billable hours are not an area.
        if not math.isfinite(low) or not math.isfinite(high):
            raise EstimateError("The estimate exceeds the supported numeric range.")
    else:
        # Scope can be useful dialogue context, but is not part of a fixed/callout price.
        scope = None

    return Estimate(
        catalog_item_id=catalog_item_id,
        service=item["service"],
        minimum=low,
        maximum=high,
        # All brackets are positive: floor(x + .5) is JS Math.round at midpoints.
        midpoint=math.floor((low + high) / 2 + 0.5),
        square_meters=scope,
        vat_included=_infer_vat_included(item),
    )
