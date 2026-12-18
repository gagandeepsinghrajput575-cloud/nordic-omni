"""Structured, non-verbatim call enquiry summary extractor.

Lawful call-memory split (Danish GDPR / Datatilsynet compliance):
- Raw audio recordings (`audio.ogg`) and verbatim transcripts (`call_logs.transcript_full`
  + `messages` rows) remain strictly opt-in behind explicit DTMF '1' consent.
- Regardless of recording consent, when a real conversation took place, we extract a
  concise, non-verbatim structured enquiry note (job type, approximate area/m2, Danish
  postcode, urgency/timeline, callback/visit intent, and any intake refusals) under
  GDPR Art. 6(1)(b) pre-contractual intake / Art. 6(1)(f) enquiry handling.
- Never copies raw transcript prose, and strips any accidental PII (phone numbers,
  emails, Danish CPR numbers, payment card digits).
"""

from __future__ import annotations

import re
from typing import Any

_JOB_TYPES: tuple[tuple[str, str, str, re.Pattern[str]], ...] = (
    (
        "bathroom",
        "badeværelse",
        "bathroom renovation",
        re.compile(r"\b(badev[æa]relse\w*|baderum\w*|bruseniche\w*|v[åa]drum\w*|bathroom\w*)\b", re.I),
    ),
    (
        "kitchen",
        "køkken",
        "kitchen renovation",
        re.compile(r"\b(k[øo]kken\w*|kitchen\w*)\b", re.I),
    ),
    (
        "roofing",
        "tagarbejde",
        "roofing work",
        re.compile(r"\b(tagrenovering\w*|nyt tag|tagsten\w*|eternittag\w*|tagarbejde\w*|roof\w*)\b", re.I),
    ),
    (
        "plumbing",
        "VVS / vandskade",
        "plumbing / water leak",
        re.compile(r"\b(vvs|vandskade\w*|spr[æa]ngt r[øo]r|ut[æa]t r[øo]r|afl[øo]b\w*|faldstamme\w*|plumb\w*|burst pipe|water leak)\b", re.I),
    ),
    (
        "electrical",
        "el-arbejde",
        "electrical work",
        re.compile(r"\b(elektriker\w*|el-arbejde|eltavle\w*|stikkontakt\w*|str[øo]msvigt|electric\w*)\b", re.I),
    ),
    (
        "flooring",
        "gulvarbejde",
        "flooring work",
        re.compile(r"\b(gulv\w*|parket\w*|slibning|floor\w*)\b", re.I),
    ),
    (
        "painting",
        "malerarbejde",
        "painting work",
        re.compile(r"\b(maler\w*|maling|spartl\w*|paint\w*)\b", re.I),
    ),
    (
        "carpentry",
        "tømrerarbejde",
        "carpentry / windows / doors",
        re.compile(r"\b(t[øo]mrer\w*|vindue\w*|d[øo]r\w*|terrasse\w*|carpent\w*|window\w*|terrace\w*)\b", re.I),
    ),
    (
        "masonry",
        "murerarbejde",
        "masonry / facade work",
        re.compile(r"\b(murer\w*|facade\w*|flise\w*|klinke\w*|mason\w*|tile\w*)\b", re.I),
    ),
)

_AREA_RE = re.compile(
    r"\b(\d{1,4}(?:[.,]\d{1,2})?)\s*(m²|m2|kvm|kvadratmeter|sq\.?\s*m|square\s*met(?:er|re)s?|sq\.?\s*ft\.?|square\s*(?:feet|foot)|ft²|ft2)(?!\w)",
    re.I,
)
_SQ_FT_PER_M2 = 0.09290304
_ROOF_AREA_HINT_RE = re.compile(
    r"\b(?:sloped\s+roof|pitched\s+roof|roof\s+area|roof\s+surface|roof\s+size|tagflade\w*|tagareal\w*|skråt\s+tag|tag\s+på|roof)\b",
    re.I,
)
_FOOTPRINT_HINT_RE = re.compile(
    r"\b(?:house\s+footprint|building\s+footprint|footprint|ground\s+area|ground\s+floor|floor\s+area|grundplan\w*|boligareal\w*|fodaftryk\w*)\b",
    re.I,
)
_POSTCODE_CONTEXT_RE = re.compile(
    r"(?:\b(?:in|i|postcode|postnr\.?|postnummer|zip|dk[-\s]?)\s+|(?:Glostrup|Rødovre|Albertslund|København|Aarhus|Odense|Aalborg|Frederiksberg|Hvidovre|Ballerup|Herlev|Brøndby|Taastrup|Lyngby|Gentofte|Roskilde)\s+)([1-9]\d{3})\b",
    re.I,
)
_STANDALONE_POSTCODE_RE = re.compile(r"\b([1-9]\d{3})\b")
_YEAR_OR_MONEY_RE = re.compile(
    r"\b(?:20[23]\d)\b|\b\d{4}\s*(?:kr|dkk|kroner|m2|m²|kvm)\b",
    re.I,
)
_EMERGENCY_RE = re.compile(
    r"\b(akut|vandskade|spr[æa]ngt|oversv[øo]mm\w*|brand|gaslugt|emergency|flood\w*|burst pipe|gas leak)\b",
    re.I,
)
# "lækker" is also the Danish adjective "delicious"; only leak context counts.
_LEAK_RE = re.compile(
    r"\b(?:vand|gas|olie|kloak|r[øo]r|tag|taget|varmer?)\w*\s+l[æa]kker\b|\bl[æa]kker\s+(?:vand|gas|olie|kloak)\b",
    re.I,
)
# A keyword inside a negation ("det er ikke akut", "no emergency") is not an emergency.
_NEGATION_RE = re.compile(r"\b(?:ikke|ingen|no|not|uden|aldrig|never)\b[^.!?]{0,12}$", re.I)


def _is_negated(text: str, start: int) -> bool:
    return bool(_NEGATION_RE.search(text[max(0, start - 20):start]))


def _any_unnegated(pattern: re.Pattern[str], text: str) -> bool:
    return any(not _is_negated(text, match.start()) for match in pattern.finditer(text))


def _detect_emergency(text: str) -> bool:
    return _any_unnegated(_EMERGENCY_RE, text) or bool(_LEAK_RE.search(text))
_TIMELINE_SOON_RE = re.compile(
    r"\b(i dag|i morgen|denne uge|hurtigst muligt|snarest|asap|today|tomorrow|this week)\b",
    re.I,
)
_TIMELINE_MONTH_RE = re.compile(
    r"\b(n[æa]ste m[åa]ned|inden for en m[åa]ned|for[åa]r|sommer|efter[åa]r|vinter|next month|next week)\b",
    re.I,
)
_VISIT_RE = re.compile(
    r"\b(besigtigelse\w*|komme ud|kigge forbi|site visit|inspection|come by)\b",
    re.I,
)
_CALLBACK_RE = re.compile(
    r"\b(ring(?:e)? tilbage|tale med (?:ejeren|mesteren|en menneske|et menneske)|call(?: me)? back|speak to (?:the owner|a human))\b",
    re.I,
)

# Intake refusal keys are the shared cross-channel vocabulary used by web
# (web/src/lib/identity/customer-linking.ts): budget, exact_address, photos.
# The web surface never emits an email refusal, so the worker must not either.
_REFUSAL_RULES: tuple[tuple[str, str, str, re.Pattern[str]], ...] = (
    (
        "photos",
        "ønsker ikke at sende fotos",
        "declined sharing photos",
        re.compile(
            r"(?:ikke|ingen|vil ikke|kan ikke|nej|no|don't|do not|can't|won't|skip|rather not)[^.!?]{0,45}\b(foto\w*|billed\w*|video\w*|photo\w*|picture\w*)\b"
            r"|\b(foto\w*|billed\w*|photo\w*|picture\w*)\b[^.!?]{0,35}(?:vil jeg ikke|kan jeg ikke|har jeg ikke|nej tak|no thanks|not now|skip)",
            re.I,
        ),
    ),
    (
        "exact_address",
        "ønsker ikke at oplyse adresse",
        "declined sharing address",
        re.compile(
            r"(?:vil ikke|ønsker ikke|deler ikke|ikke give|ikke oplyse|decline|prefer not|rather not|don't want|kan ikke|nej|no)[^.!?]{0,45}\b(adresse\w*|vejnavn\w*|husnummer\w*|exact address|address\w*)\b",
            re.I,
        ),
    ),
    (
        "budget",
        "ønsker ikke at oplyse budget",
        "declined sharing budget",
        re.compile(
            r"\b(?:vil ikke|ønsker ikke|ikke oplyse|nej tak|no thanks|don't want|do not want|rather not|prefer not)\b(?:(?!\b(?:og jeg|and I|ved ikke)\b)[^.!?]){0,45}\b(budget\w*|prisramme\w*)\b",
            re.I,
        ),
    ),
)

_PII_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"),
    re.compile(r"\b\d{6}[-\s]?\d{4}\b"),  # Danish CPR pattern
    re.compile(r"(?:\+|00)?\d[\d\s\-()]{6,15}\d"),  # Phone / card numbers
)


def scrub_pii(text: str) -> str:
    cleaned = text
    for pattern in _PII_PATTERNS:
        cleaned = pattern.sub("[redacted]", cleaned)
    return " ".join(cleaned.split()).strip()


def _postcode_rejected(text: str, candidate: str, start: int) -> bool:
    """Mirror customer-linking.ts: a 4-digit number is a postcode only when it
    is not a plausible year and is not followed by a currency or area unit."""
    value = int(candidate)
    if not (1000 <= value <= 9999):
        return True
    # Only 2020-2039 are treated as years: 1900-2019 overlap real Danish
    # postcodes (e.g. 2000 Frederiksberg).
    if 2020 <= value <= 2039:
        return True
    if 1900 <= value <= 2019 and re.search(
        r"\b(?:bygget|opført|renoveret|built|renovated|år|year|siden|since)\s+(?:(?:i|in)\s+)?$",
        text[:start], re.I,
    ):
        return True
    trailing = text[start + len(candidate): start + len(candidate) + 18]
    if re.match(
        r"\s*(?:liter|litres?|liters?|l|kr\.?|dkk|kroner|m2|m²|kvm|sq\.?\s*ft\.?|square\s*(?:feet|foot)|ft²|ft2)\b",
        trailing,
        re.I,
    ):
        return True
    return False


def _extract_postcode(text: str) -> str | None:
    text = re.sub(r"\b\d{6}[-\s]?\d{4}\b", " ", text)
    match = _POSTCODE_CONTEXT_RE.search(text)
    if match and not _postcode_rejected(text, match.group(1), match.start(1)):
        return match.group(1)
    stripped = _AREA_RE.sub(" ", text)
    stripped = _YEAR_OR_MONEY_RE.sub(" ", stripped)
    for m in _STANDALONE_POSTCODE_RE.finditer(stripped):
        candidate = m.group(1)
        if not _postcode_rejected(stripped, candidate, m.start(1)):
            return candidate
    return None


def build_structured_call_summary(
    turns: list[dict[str, Any]],
    *,
    language: str = "da",
    recorded: bool = False,
) -> dict[str, Any]:
    """Extract a concise, non-verbatim structured enquiry summary from call turns.

    Returns:
        {
            "summary_text": str,   # empty string if no caller speech was present
            "scope_patch": dict,   # structured fields for customer_projects.current_scope_json
            "refusals": list[str], # normalized refusal keys (e.g. ["photos", "budget"])
        }
    """
    danish = str(language or "da").lower().startswith("da")
    caller_chunks: list[str] = []
    for turn in turns or []:
        if str(turn.get("role") or "") != "user":
            continue
        content = str(turn.get("content") or "").strip()
        if content:
            caller_chunks.append(content)

    if not caller_chunks:
        return {"summary_text": "", "scope_patch": {}, "refusals": []}

    joined = " ".join(caller_chunks)

    job_key: str | None = None
    job_label: str | None = None
    for key, da_label, en_label, pattern in _JOB_TYPES:
        if pattern.search(joined):
            job_key = key
            job_label = da_label if danish else en_label
            break

    # Prefer explicit sloped-roof area over house footprint when both appear;
    # bound each match's local context so adjacent measurements do not bleed into each other.
    area_matches = list(_AREA_RE.finditer(joined))
    square_meters: float | None = None
    house_footprint_meters: float | None = None
    roof_area_meters: float | None = None
    for idx, match in enumerate(area_matches):
        raw_area = match.group(1).replace(",", ".")
        try:
            parsed_area = float(raw_area)
        except ValueError:
            continue
        # Square feet are converted to m² exactly like customer-linking.ts.
        if re.search(r"ft|feet|foot", match.group(2), re.I):
            parsed_area = round(parsed_area * _SQ_FT_PER_M2, 2)
        if not (0 < parsed_area <= 5000):
            continue
        rounded = round(parsed_area, 2)
        prev_end = area_matches[idx - 1].end() if idx > 0 else 0
        next_start = area_matches[idx + 1].start() if idx + 1 < len(area_matches) else len(joined)
        before_raw = joined[max(prev_end, match.start() - 32):match.start()]
        after_raw = joined[match.end():min(next_start, match.end() + 32)]
        before = re.split(r"[,;.!?]|\b(?:and|og|with|med)\b", before_raw, flags=re.I)[-1]
        after = re.split(r"[,;.!?]|\b(?:and|og|with|med|on|på)\b", after_raw, flags=re.I)[0]
        # Prefer the trailing noun phrase right after the number (e.g. "140 m2 sloped roof",
        # "121 m2 house footprint"), falling back to the preceding phrase ("footprint is 121 m2").
        after_footprint = bool(_FOOTPRINT_HINT_RE.search(after))
        after_roof = bool(_ROOF_AREA_HINT_RE.search(after))
        before_footprint = bool(_FOOTPRINT_HINT_RE.search(before))
        before_roof = bool(_ROOF_AREA_HINT_RE.search(before))
        if after_roof and not after_footprint:
            roof_area_meters = rounded
        elif after_footprint and not after_roof:
            house_footprint_meters = rounded
        elif before_roof and not before_footprint:
            roof_area_meters = rounded
        elif before_footprint and not before_roof:
            house_footprint_meters = rounded
        else:
            square_meters = rounded
    if roof_area_meters is not None:
        square_meters = roof_area_meters

    postcode = _extract_postcode(joined)
    is_emergency = _detect_emergency(joined)
    timeline_bucket: str | None = None
    if is_emergency:
        timeline_bucket = "urgent"
    elif _TIMELINE_SOON_RE.search(joined):
        timeline_bucket = "soon"
    elif _TIMELINE_MONTH_RE.search(joined):
        timeline_bucket = "planned"

    visit_requested = _any_unnegated(_VISIT_RE, joined)
    callback_requested = bool(_CALLBACK_RE.search(joined))

    refusals: list[str] = []
    refusal_labels: list[str] = []
    for r_key, da_label, en_label, pattern in _REFUSAL_RULES:
        if pattern.search(joined):
            refusals.append(r_key)
            refusal_labels.append(da_label if danish else en_label)

    scope_patch: dict[str, Any] = {"source_channel": "voice"}
    if job_key:
        scope_patch["job_type"] = job_key
    if square_meters is not None:
        scope_patch["square_meters"] = square_meters
    if house_footprint_meters is not None:
        scope_patch["house_footprint_meters"] = house_footprint_meters
    if postcode:
        scope_patch["postcode"] = postcode
    if timeline_bucket:
        scope_patch["urgency"] = "emergency" if is_emergency else timeline_bucket
    if visit_requested:
        scope_patch["inspection_requested"] = True
    if callback_requested:
        scope_patch["callback_requested"] = True

    parts: list[str] = []
    if job_label:
        parts.append(f"Opgave: {job_label}" if danish else f"Job: {job_label}")
    if square_meters is not None:
        area_str = f"{square_meters:g}"
        parts.append(f"Omfang: ca. {area_str} m²" if danish else f"Area: approx. {area_str} m²")
    if postcode:
        parts.append(f"Postnummer: {postcode}" if danish else f"Postcode: {postcode}")
    if is_emergency:
        parts.append("Prioritet: akut henvendelse" if danish else "Priority: urgent enquiry")
    elif timeline_bucket == "soon":
        parts.append("Tidsplan: hurtigst muligt" if danish else "Timeline: soon")
    elif timeline_bucket == "planned":
        parts.append("Tidsplan: planlagt projekt" if danish else "Timeline: planned project")
    if visit_requested:
        parts.append("Ønsker besigtigelse" if danish else "Requested site visit")
    if callback_requested:
        parts.append("Ønsker opringning fra ejer" if danish else "Requested owner callback")
    if refusal_labels:
        prefix = "Fravalgt: " if danish else "Declined: "
        parts.append(prefix + ", ".join(refusal_labels))

    if not parts:
        parts.append(
            "Telefonhenvendelse modtaget (generel forespørgsel)"
            if danish
            else "Phone enquiry received (general inquiry)"
        )

    tag = (
        ""
        if recorded
        else (
            "[Uden lydoptagelse/transskription — struktureret henvendelsesnotat] "
            if danish
            else "[Unrecorded call — structured enquiry note] "
        )
    )
    summary_text = scrub_pii(tag + "; ".join(parts) + ".")[:600]
    return {
        "summary_text": summary_text,
        "scope_patch": scope_patch,
        "refusals": refusals,
    }
