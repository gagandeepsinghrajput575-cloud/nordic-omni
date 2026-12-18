"""Deterministic lookup against Denmark's official public DAWA API (Dataforsyningen)."""

from __future__ import annotations

import asyncio
import json
import logging
import re
import urllib.parse
import urllib.request
from typing import Any

_LOG = logging.getLogger(__name__)


def parse_danish_floor(etage: str | None) -> int | None:
    if not etage:
        return None
    clean = str(etage).strip().lower()
    if not clean:
        return None
    if clean in ("st", "stuen", "kl", "kælder"):
        return 0
    if clean.isdigit():
        num = int(clean)
        if 0 <= num <= 50:
            return num
    return None


def normalize_dawa_address_payload(raw: dict[str, Any] | None) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    normalized = str(raw.get("adressebetegnelse") or "").strip()
    if not normalized:
        return None
    adgang = raw.get("adgangsadresse") if isinstance(raw.get("adgangsadresse"), dict) else {}
    kommune = adgang.get("kommune") if isinstance(adgang.get("kommune"), dict) else {}
    postnr = adgang.get("postnummer") if isinstance(adgang.get("postnummer"), dict) else {}

    etage = raw.get("etage")
    doer = raw.get("dør")
    has_unit = bool(str(etage or "").strip() or str(doer or "").strip())

    return {
        "normalized_address": normalized,
        "municipality": str(kommune.get("navn") or "").strip() or None,
        "postal_code": str(postnr.get("nr") or "").strip() or None,
        "city": str(postnr.get("navn") or "").strip() or None,
        "floor_number": parse_danish_floor(etage),
        "building_type_hint": "apartment" if has_unit else None,
    }


def lookup_danish_address_dawa(address_query: str | None, *, timeout_sec: float = 3.0) -> dict[str, Any] | None:
    query = str(address_query or "").strip()
    # Structured street + number only. Never forward free-text job notes,
    # contact details or identity numbers to the geocoder.
    if len(query) > 120 or re.search(r"\b(?:kl|efter|kontakt|telefon|cpr|ring til)\b", query, re.I):
        return None
    if not re.fullmatch(
        r"[A-Za-zÆØÅæøåÉé][-A-Za-zÆØÅæøåÉé. ']{1,70} [1-9][0-9]{0,3}[A-Za-z]?"
        r"(?:,? (?:st|kl|[0-9]{1,2})\.?(?: (?:th|tv|mf)\.?)?)?"
        r"(?:,? [1-9][0-9]{3}(?: [A-Za-zÆØÅæøåÉé -]+)?)?", query, re.I
    ):
        return None
    url = f"https://api.dataforsyningen.dk/adresser?q={urllib.parse.quote(query)}&per_side=1&struktur=mini"
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            if getattr(resp, "status", 200) != 200:
                return None
            payload = json.loads(resp.read().decode("utf-8"))
            if not isinstance(payload, list) or not payload:
                return None
            return normalize_dawa_address_payload(payload[0])
    except Exception as exc:
        _LOG.warning("DAWA address lookup skipped: %s", type(exc).__name__)
        return None


async def async_lookup_danish_address_dawa(
    address_query: str | None, *, timeout_sec: float = 3.0
) -> dict[str, Any] | None:
    """Non-blocking wrapper around lookup_danish_address_dawa for async LiveKit workers."""
    return await asyncio.to_thread(lookup_danish_address_dawa, address_query, timeout_sec=timeout_sec)
