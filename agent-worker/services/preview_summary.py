"""Sanitized observed test-call summary builder for prospect preview calls.

Strictly separates what the receptionist *asked* from what the caller *answered*
and what was *missed*, without retaining raw audio or full transcripts.
"""

from __future__ import annotations

from datetime import datetime, timezone
import re
from typing import Any, Optional

_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_PHONE_RE = re.compile(r"(?:\+45\s*)?\b\d{2}\s?\d{2}\s?\d{2}\s?\d{2}\b")
_CPR_RE = re.compile(r"\b\d{6}-?\d{4}\b")
_POSTCODE_RE = re.compile(r"\b([1-9]\d{3})\b")
_YEAR_PREFIX_RE = re.compile(r"\b(?:i|år|year|in)\s+(?:202[4-9]|203\d)\b", re.IGNORECASE)

_LOCATION_WORDS = (
    "københavn",
    "copenhagen",
    "aarhus",
    "århus",
    "odense",
    "aalborg",
    "ålborg",
    "frederiksberg",
    "roskilde",
    "lyngby",
    "valby",
    "amager",
    "vejle",
    "esbjerg",
    "kolding",
    "horsens",
    "randers",
    "herning",
    "silkeborg",
    "næstved",
    "helsingør",
    "slagelse",
    "vej ",
    "gade ",
    "allé",
)

_JOB_KEYWORDS = (
    "tag",
    "badeværelse",
    "køkken",
    "renovering",
    "tilbygning",
    "vindue",
    "dør",
    "gulv",
    "mur",
    "facade",
    "vand",
    "utæt",
    "skade",
    "reparation",
    "maling",
    "tømrer",
    "murer",
    "vvs",
    "roof",
    "bathroom",
    "kitchen",
    "renovation",
    "extension",
    "leak",
    "repair",
    "window",
    "floor",
    "brick",
)

_TIMELINE_ANSWER_KEYWORDS = (
    "i dag",
    "i morgen",
    "denne uge",
    "næste uge",
    "næste måned",
    "måned",
    "uger",
    "forår",
    "sommer",
    "efterår",
    "vinter",
    "haster",
    "akut",
    "snarest",
    "ikke travlt",
    "today",
    "tomorrow",
    "this week",
    "next week",
    "next month",
    "month",
    "weeks",
    "spring",
    "summer",
    "autumn",
    "winter",
    "urgent",
    "asap",
    "no rush",
)


def scrub_pii(text: str) -> str:
    cleaned = _EMAIL_RE.sub("[redacted-email]", text)
    cleaned = _PHONE_RE.sub("[redacted-phone]", cleaned)
    cleaned = _CPR_RE.sub("[redacted-id]", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()[:160]


def _caller_gave_postcode_or_area(caller_text: str) -> Optional[str]:
    without_years = _YEAR_PREFIX_RE.sub("", caller_text)
    for match in _POSTCODE_RE.finditer(without_years):
        code = match.group(1)
        if code in {"2024", "2025", "2026", "2027", "2028", "2029", "2030"}:
            continue
        return code
    lower = caller_text.lower()
    for word in _LOCATION_WORDS:
        if word in lower:
            return word.strip().capitalize()
    return None


def _assistant_asked(assistant_text: str, tokens: tuple[str, ...]) -> bool:
    return any(tok in assistant_text for tok in tokens)


def build_sanitized_preview_summary(
    *,
    turns: list[dict[str, Any]],
    preview: dict[str, Any],
    room_name: str,
    completed_at: Optional[str] = None,
) -> dict[str, Any]:
    language = "da" if str(preview.get("language") or "da") == "da" else "en"
    caller_turns = [scrub_pii(str(t.get("content") or "")) for t in turns if t.get("role") == "user"]
    caller_turns = [c for c in caller_turns if c]
    assistant_text = " ".join(
        str(t.get("content") or "").lower() for t in turns if t.get("role") == "assistant"
    )
    caller_text = " ".join(caller_turns)
    caller_lower = caller_text.lower()

    setup_items = preview.get("setup") or []
    screening_answer = " ".join(
        str(item.get("answer") or "").lower() for item in setup_items if isinstance(item, dict)
    )

    items: list[dict[str, Any]] = []
    asked_items: list[str] = []
    answered_items: list[str] = []
    missed: list[str] = []

    def _record_item(
        *,
        key: str,
        label_da: str,
        label_en: str,
        asked: bool,
        answered: bool,
        evidence: Optional[str] = None,
    ) -> None:
        label = label_da if language == "da" else label_en
        if asked:
            asked_items.append(label)
        if answered:
            answered_items.append(f"{label}: {evidence}" if evidence else label)
            items.append(
                {
                    "key": key,
                    "label": label,
                    "state": "answered",
                    **({"evidence": evidence} if evidence else {}),
                }
            )
        elif asked:
            items.append({"key": key, "label": label, "state": "asked_unanswered"})
            missed.append(
                f"{label} (spurgt, men ikke besvaret)"
                if language == "da"
                else f"{label} (asked, not answered)"
            )
        else:
            items.append({"key": key, "label": label, "state": "missed"})
            missed.append(
                f"{label} (ikke spurgt)"
                if language == "da"
                else f"{label} (not asked)"
            )

    # 1. Job type / scope (always tracked for contractor intake)
    job_asked = _assistant_asked(
        assistant_text,
        ("hjælpe", "opgave", "drejer sig om", "hvad skal", "help with", "type of job", "project", "work"),
    )
    job_answered = any(tok in caller_lower for tok in _JOB_KEYWORDS) or len(caller_turns) >= 2
    _record_item(
        key="job_type",
        label_da="Opgavetype",
        label_en="Job type",
        asked=job_asked,
        answered=job_answered,
    )

    # 2. Postcode / location (tracked whenever contractor setup mentions location/postcode)
    if any(tok in screening_answer for tok in ("postnummer", "postcode", "by", "adresse", "address", "område", "area", "km")):
        postcode_asked = _assistant_asked(
            assistant_text,
            ("postnummer", "postcode", "hvor i landet", "hvor bor", "hvilken by", "adresse", "address", "område", "which area", "located"),
        )
        postcode_evidence = _caller_gave_postcode_or_area(caller_text)
        _record_item(
            key="postcode",
            label_da="Postnummer / område",
            label_en="Postcode / area",
            asked=postcode_asked,
            answered=postcode_evidence is not None,
            evidence=postcode_evidence,
        )

    # 3. Timeline / urgency (tracked whenever contractor setup mentions timeline/urgency)
    if any(tok in screening_answer for tok in ("tidsplan", "hvornår", "haster", "akut", "timeline", "when", "urgent", "urgency")):
        timeline_asked = _assistant_asked(
            assistant_text,
            ("hvornår", "tidsplan", "haster", "akut", "when", "timeline", "urgent", "soon"),
        )
        timeline_answered = any(tok in caller_lower for tok in _TIMELINE_ANSWER_KEYWORDS)
        _record_item(
            key="timeline",
            label_da="Tidsplan / hastighed",
            label_en="Timeline / urgency",
            asked=timeline_asked,
            answered=timeline_answered,
        )

    if len(caller_turns) == 0:
        missed.insert(
            0,
            "Ingen kundedetaljer opfanget i testen"
            if language == "da"
            else "No caller details captured during test",
        )

    observed = caller_turns[:3]
    preview_mode = "quick_audio_check" if str(preview.get("mode") or "") == "quick_audio_check" else "custom_setup"
    status = "unavailable" if len(caller_turns) == 0 else ("observed" if not missed else "incomplete")

    return {
        "roomName": room_name,
        "completedAt": completed_at or datetime.now(timezone.utc).isoformat(),
        "mode": preview_mode,
        "status": status,
        "observedFacts": observed,
        "askedItems": asked_items[:4],
        "answeredItems": answered_items[:4],
        "missedOrUnconfirmed": missed[:4],
        "items": items[:4],
    }
