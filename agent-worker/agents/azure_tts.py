"""Azure TTS with safe SSML, automatic Danish/English voice switching, and explicit socket ownership."""

from __future__ import annotations

import asyncio
import math
import os
import re
import weakref
from dataclasses import replace
from typing import Any

import aiohttp
from livekit.agents import tts
from livekit.agents.types import APIConnectOptions, DEFAULT_API_CONNECT_OPTIONS
from livekit.plugins import azure
from livekit.plugins.azure.tts import ProsodyConfig, StyleConfig


# --- Speech pacing -----------------------------------------------------------
# A long answer read in one breath sounds rushed, especially with an expressive
# Azure style. Past a length threshold we slow the utterance slightly and insert
# short pauses at sentence (and long-clause) boundaries. Short replies are left
# byte-for-byte unchanged. Every knob is env-overridable, and nothing can ever
# speed delivery up beyond the configured base rate.

DEFAULT_PACING_THRESHOLD = 180  # characters
DEFAULT_LONG_TEXT_RATE = 0.92  # -8 %
MIN_PACING_RATE = 0.85
DEFAULT_SENTENCE_BREAK_MS = 220
DEFAULT_CLAUSE_BREAK_MS = 110
CLAUSE_SPLIT_MIN_LENGTH = 90

DEFAULT_STYLE_DEGREE = 0.9
MAX_STYLE_DEGREE = 1.0

# Danish/English abbreviations that end with a full stop but are not sentences.
_ABBREVIATIONS = (
    "f.eks.",
    "bl.a.",
    "ca.",
    "osv.",
    "dvs.",
    "fx.",
    "m.m.",
    "mfl.",
    "pga.",
    "ift.",
    "tlf.",
    "kr.",
)

_SENTENCE_BOUNDARY = re.compile(r"(?<=[.!?…])\s+")
_CLAUSE_BOUNDARY = re.compile(r"(?<=[,;:])\s+")

_DANISH_CHARS = re.compile(r"[æøåÆØÅ]")
_DANISH_WORDS = re.compile(
    r"\b(hej|hejsa|goddag|godmorgen|ja|nej|tak|selvfølgelig|gerne|ikke|også|hvordan|hvad|kan|jeg|vi|du|jer|jeres|det|den|er|har|vil|skal|på|med|til|fra|eller|moms|overslag|besigtigelse|opkald|optaget|kroner)\b",
    re.IGNORECASE,
)
_ENGLISH_WORDS = re.compile(
    r"\b(hello|hi|yes|no|sure|absolutely|goodbye|morning|afternoon|evening|thanks|thank|please|how|what|can|would|should|could|the|and|with|from|your|our|you|we|this|that|estimate|inspection|recorded|call|help|price|quote|hours|open|closed|english)\b",
    re.IGNORECASE,
)


def escape_ssml_text(text: str) -> str:
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )


def _env_float(name: str, default: float, minimum: float, maximum: float) -> float:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        value = float(raw)
    except ValueError:
        return default
    if not math.isfinite(value):
        return default
    return max(minimum, min(maximum, value))


def _pacing_threshold() -> int:
    raw = os.getenv("TTS_PACING_THRESHOLD", "").strip()
    try:
        value = int(raw)
    except ValueError:
        return DEFAULT_PACING_THRESHOLD
    return max(60, min(4000, value))


def _ends_with_abbreviation(segment: str) -> bool:
    lowered = segment.rstrip().lower()
    return any(lowered.endswith(abbreviation) for abbreviation in _ABBREVIATIONS)


def split_for_pacing(text: str) -> list[tuple[str, int]]:
    """Split text into (chunk, pause_ms_after) at sentence and long-clause boundaries.

    The final chunk always has a zero pause so the utterance does not end with
    trailing silence. A long sentence without sentence punctuation is still
    broken at commas/semicolons/colons, which is exactly the run-on case that
    sounded rushed.
    """
    sentences = [part for part in _SENTENCE_BOUNDARY.split(text.strip()) if part]
    merged: list[str] = []
    for sentence in sentences:
        if merged and _ends_with_abbreviation(merged[-1]):
            merged[-1] = f"{merged[-1]} {sentence}"
        else:
            merged.append(sentence)

    pieces: list[tuple[str, int]] = []
    for sentence in merged:
        if len(sentence) >= CLAUSE_SPLIT_MIN_LENGTH:
            clauses = [part for part in _CLAUSE_BOUNDARY.split(sentence) if part]
        else:
            clauses = [sentence]
        for index, clause in enumerate(clauses):
            is_last = index == len(clauses) - 1
            pieces.append(
                (clause, DEFAULT_SENTENCE_BREAK_MS if is_last else DEFAULT_CLAUSE_BREAK_MS)
            )
    if pieces:
        pieces[-1] = (pieces[-1][0], 0)
    return pieces


def paced_rate(
    text: str,
    *,
    base_rate: float = 1.0,
    threshold: int | None = None,
    pacing_rate: float | None = None,
) -> float:
    """Prosody rate for this utterance. Never faster than ``base_rate``.

    Short text is returned untouched. Long text is slowed by ``pacing_rate``
    (default -8 %), bounded below so a very slow base cannot collapse to
    unintelligible.
    """
    limit = _pacing_threshold() if threshold is None else threshold
    if len(text.strip()) <= limit:
        return base_rate
    factor = (
        _env_float("TTS_PACING_RATE", DEFAULT_LONG_TEXT_RATE, MIN_PACING_RATE, 1.0)
        if pacing_rate is None
        else max(MIN_PACING_RATE, min(1.0, pacing_rate))
    )
    target = base_rate * factor
    floor = min(MIN_PACING_RATE, base_rate)
    return round(min(base_rate, max(floor, target)), 4)


def build_paced_ssml_text(text: str, *, threshold: int | None = None) -> str:
    """Escape ``text`` for SSML and insert pauses when it is long.

    Splitting happens on the raw text and each chunk is escaped separately, so
    an ``&`` inside a sentence can never be split into a broken entity, and the
    only unescaped markup in the result is our own ``<break/>`` tags.
    """
    limit = _pacing_threshold() if threshold is None else threshold
    stripped = text.strip()
    if len(stripped) <= limit:
        return escape_ssml_text(text)

    pieces = split_for_pacing(stripped)
    if len(pieces) <= 1:
        return escape_ssml_text(text)

    rendered: list[str] = []
    for chunk, pause_ms in pieces:
        rendered.append(escape_ssml_text(chunk))
        if pause_ms:
            rendered.append(f'<break time="{pause_ms}ms"/>')
    return " ".join(rendered)


def detect_utterance_language(text: str, default_language: str = "da-DK") -> str:
    """Detect whether an outbound utterance is Danish or English for native voice switching."""
    if not text or not text.strip():
        return default_language
    da_hits = len(_DANISH_WORDS.findall(text))
    en_hits = len(_ENGLISH_WORDS.findall(text))
    if en_hits > da_hits:
        return "en-US"
    if da_hits > en_hits:
        return "da-DK"
    if not en_hits and _DANISH_CHARS.search(text):
        return "da-DK"
    return default_language


class SafeAzureTTS(azure.TTS):
    """Own Azure HTTP resources and seamlessly switch Danish/English neural voices mid-call.

    LiveKit cancels each ChunkedStream on barge-in. The weak set is a final
    shutdown guard only; streams are not closed between normal conversation
    turns, so the per-call connection pool remains warm.
    """

    def __init__(
        self,
        *args: Any,
        danish_voice: str = "da-DK-ChristelNeural",
        english_voice: str = "en-US-JennyNeural",
        **kwargs: Any,
    ) -> None:
        super().__init__(*args, **kwargs)
        self._reply_language = None
        self._default_language = str(kwargs.get("language") or "da-DK")
        voice = kwargs.get("voice") or ""
        self._danish_voice = voice if voice.startswith("da-") else danish_voice
        self._english_voice = voice if voice.startswith("en-") else english_voice
        self._owns_session = False
        self._closed = False
        self._close_lock = asyncio.Lock()
        self._live_streams: weakref.WeakSet[tts.ChunkedStream] = weakref.WeakSet()
        # Emotional delivery: every utterance is spoken with an expressive style
        # so the voice sounds like a person, not a reader. Verified accepted by
        # da-DK-Christel:DragonLatestNeural; override with TTS_STYLE="" to disable.
        self._style = os.getenv("TTS_STYLE", "friendly").strip()
        # Style intensity is capped: a strong emotion makes Azure accelerate
        # long sentences. Keep the warmth, lose the rush.
        requested_degree = _env_float(
            "TTS_STYLE_DEGREE", DEFAULT_STYLE_DEGREE, 0.1, 2.0
        )
        degree_cap = _env_float("TTS_STYLE_DEGREE_MAX", MAX_STYLE_DEGREE, 0.1, 2.0)
        self._style_degree = round(min(requested_degree, degree_cap), 2)

        # Baseline prosody (TTS_RATE via main.py, or an explicit ProsodyConfig).
        # It is never mutated; each utterance gets a derived copy.
        base_prosody = kwargs.get("prosody")
        self._base_prosody = (
            base_prosody if isinstance(base_prosody, ProsodyConfig) else None
        )
        if self._base_prosody is not None and isinstance(
            self._base_prosody.rate, (int, float)
        ):
            self._base_rate = float(self._base_prosody.rate)
        else:
            self._base_rate = _env_float("TTS_RATE", 1.0, 0.5, 2.0)

    def set_caller_language(self, language: str) -> None:
        base = language.lower().split("-")[0]
        if base in ("da", "en"):
            self._default_language = "da-DK" if base == "da" else "en-US"

    def set_reply_language(self, language: str | None) -> None:
        self._reply_language = {"en": "en-US", "da": "da-DK"}.get(language)

    def utterance_language(self, text: str) -> str:
        return self._reply_language or detect_utterance_language(text, self._default_language)

    def synthesize(
        self,
        text: str,
        *,
        conn_options: APIConnectOptions = DEFAULT_API_CONNECT_OPTIONS,
    ) -> tts.ChunkedStream:
        if self._closed:
            raise RuntimeError("Azure TTS is closed")
        language = self.utterance_language(text)
        voice = self._danish_voice if language.startswith("da") else self._english_voice
        # Azure snapshots the selected options synchronously in each ChunkedStream,
        # so the per-utterance prosody below applies to this stream only.
        style = StyleConfig(style=self._style, degree=self._style_degree) if self._style else None
        rate = paced_rate(text, base_rate=self._base_rate)
        if self._base_prosody is not None:
            prosody: ProsodyConfig | None = replace(self._base_prosody, rate=rate)
        elif rate != 1.0:
            prosody = ProsodyConfig(rate=rate)
        else:
            prosody = None
        options: dict[str, Any] = {"voice": voice, "language": language}
        if style:
            options["style"] = style
        self.update_options(**options)
        # Prosody is per utterance: restore it immediately after the stream has
        # snapshotted the options, so a short reply never inherits the slower
        # rate of a preceding long explanation.
        previous_prosody = self._opts.prosody
        try:
            if prosody is not None:
                self.update_options(prosody=prosody)
            stream = super().synthesize(build_paced_ssml_text(text), conn_options=conn_options)
        finally:
            self._opts.prosody = previous_prosody
        self._live_streams.add(stream)
        return stream

    def _ensure_session(self) -> aiohttp.ClientSession:
        if self._closed:
            raise RuntimeError("Azure TTS is closed")
        if self._session is not None and not self._session.closed:
            return self._session

        # Four connections are ample for one non-streaming voice session. Fifty
        # calls therefore cannot create an unbounded global aiohttp connector.
        self._session = aiohttp.ClientSession(
            connector=aiohttp.TCPConnector(
                limit=4,
                limit_per_host=4,
                ttl_dns_cache=300,
                enable_cleanup_closed=True,
            ),
            timeout=aiohttp.ClientTimeout(total=35, sock_connect=10, sock_read=30),
        )
        self._owns_session = True
        return self._session

    async def aclose(self) -> None:
        async with self._close_lock:
            if self._closed:
                return
            self._closed = True
            first_error: BaseException | None = None

            for stream in list(self._live_streams):
                try:
                    await stream.aclose()
                except BaseException as exc:  # finish releasing siblings
                    first_error = first_error or exc
            self._live_streams.clear()

            try:
                await super().aclose()
            except BaseException as exc:
                first_error = first_error or exc

            if self._owns_session and self._session is not None:
                try:
                    await self._session.close()
                except BaseException as exc:
                    first_error = first_error or exc
            self._session = None

            if first_error is not None:
                raise first_error
