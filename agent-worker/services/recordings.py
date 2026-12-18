"""Call recording: verify, preserve, and record the outcome.

Why this module exists
----------------------
`AgentSession.start(record=...)` writes `audio.ogg` into the job's session
directory. That directory is the agents CLI's per-job temp folder, so it is not
storage — it disappears.

The previous implementation of recording in this repo was fake: it handed a
Supabase service-role JWT to LiveKit as both the S3 access key and the secret,
so every attempt raised and nothing ever said so. The lesson is not "use S3
properly", it is **failure must be visible**. So every path below ends in an
explicit status written to `call_logs`:

    ok       file verified and copied
    failed   something went wrong, and `recording_error` says what
    skipped  recording was switched off for this call

NULL means it was never attempted, which is a different thing again.
"""

from __future__ import annotations

import asyncio
import logging
import os
import shutil
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

logger = logging.getLogger("omni.recordings")

# A real conversation is never this small. An empty or header-only Ogg file is
# usually a few hundred bytes, so anything under 2 KB is treated as a failure
# rather than a recording.
MIN_VALID_BYTES = 2048

# The recorder task flushes on session close; give it a moment before declaring
# the file missing.
WAIT_ATTEMPTS = 10
WAIT_SECONDS = 0.5

# Statutory retention window for call audio & voice transcripts (3 months / 90 days)
DEFAULT_CALL_RETENTION_DAYS = 90

# Keys that must never be enabled in voice STT/LLM/session configs (EU AI Act Art. 5(1)(f) / Datatilsynet IDA Forsikring)
FORBIDDEN_EMOTION_OPTION_KEYS = frozenset({
    "emotion",
    "emotions",
    "emotion_analysis",
    "emotion_analysis_enabled",
    "emotion_recognition",
    "detect_emotion",
    "sentiment",
    "sentiment_analysis",
    "expressive",
    "affect_detection",
})


def validate_no_emotion_recognition(options: dict[str, Any] | None = None) -> dict[str, Any]:
    """Fail closed if any emotion/sentiment recognition option is enabled, and stamp disabled flags."""
    cleaned: dict[str, Any] = dict(options or {})
    for key in list(cleaned.keys()):
        if key.lower() in FORBIDDEN_EMOTION_OPTION_KEYS and bool(cleaned[key]):
            raise ValueError(f"Emotion/sentiment analysis option '{key}' is prohibited by voice privacy policy")
    cleaned["emotion_analysis_enabled"] = False
    cleaned["expressive"] = False
    return cleaned


@dataclass
class RecordingConsentController:
    """Tracks upfront AI disclosure and granular DTMF recording consent per call.

    - Key '1': consent to recording & AI transcription for quote/scope documentation
    - Key '2': separate consent to internal QA / staff training
    - Key '0', '*', '#', timeout, or disconnect: leaves recording & persistent transcription OFF
    """

    quote_recording_consented: bool = False
    qa_training_consented: bool = False
    dtmf_digits: list[str] = field(default_factory=list)
    outcome: str = "pending"
    ai_disclosed_at: datetime | None = None
    emotion_analysis_enabled: bool = False
    retention_days: int = DEFAULT_CALL_RETENTION_DAYS
    prompt_finished: bool = False

    def __post_init__(self) -> None:
        self._primary_event: asyncio.Event | None = None
        self._secondary_event: asyncio.Event | None = None
        self._revocation_event: asyncio.Event | None = None
        self._pending_prompt_digits: list[str] = []

    def _ensure_events(self) -> tuple[asyncio.Event, asyncio.Event]:
        if self._primary_event is None:
            self._primary_event = asyncio.Event()
        if self._secondary_event is None:
            self._secondary_event = asyncio.Event()
        return self._primary_event, self._secondary_event

    @property
    def revocation_event(self) -> asyncio.Event:
        """Set when the caller presses 0/*/# after granting consent."""
        if self._revocation_event is None:
            self._revocation_event = asyncio.Event()
        return self._revocation_event

    def mark_ai_disclosed(self, when: datetime | None = None) -> None:
        if self.ai_disclosed_at is None:
            self.ai_disclosed_at = when or datetime.now(timezone.utc)

    def mark_prompt_finished(self) -> None:
        """Release DTMF digits that arrived while the consent prompt was playing.

        The consent sentence must be fully spoken before a keypress has legal
        meaning. Digits pressed earlier are buffered, not acted on, and are
        replayed in order the moment the prompt finishes.
        """
        if self.prompt_finished:
            return
        self.prompt_finished = True
        pending, self._pending_prompt_digits = self._pending_prompt_digits, []
        for digit in pending:
            self._apply_dtmf(digit)

    def mark_tenant_disabled(self) -> None:
        self.quote_recording_consented = False
        self.qa_training_consented = False
        self.outcome = "tenant_disabled"

    def handle_dtmf(self, digit: str) -> None:
        clean = str(digit or "").strip()
        if not clean:
            return
        if not self.prompt_finished:
            # The consent prompt is still playing: remember the press but do
            # not let it start recording before the caller heard the sentence.
            self._pending_prompt_digits.append(clean)
            return
        self._apply_dtmf(clean)

    def _apply_dtmf(self, clean: str) -> None:
        primary_ev, secondary_ev = self._ensure_events()
        self.dtmf_digits.append(clean)

        if clean in ("0", "*", "#"):
            self.quote_recording_consented = False
            self.qa_training_consented = False
            self.outcome = "declined"
            primary_ev.set()
            secondary_ev.set()
            self.revocation_event.set()
            return

        if self.outcome == "declined":
            # A decline is final for this call: a later '1' must never turn
            # recording back on behind the caller's back.
            return

        if clean == "1":
            self.quote_recording_consented = True
            self.outcome = (
                "accepted_quote_and_qa" if self.qa_training_consented else "accepted_quote_only"
            )
            primary_ev.set()
            if self.qa_training_consented:
                secondary_ev.set()
            return

        if clean == "2":
            self.qa_training_consented = True
            if self.quote_recording_consented:
                self.outcome = "accepted_quote_and_qa"
                secondary_ev.set()

    def handle_disconnect(self) -> None:
        primary_ev, secondary_ev = self._ensure_events()
        if self.outcome in ("pending",):
            self.quote_recording_consented = False
            self.qa_training_consented = False
            self.outcome = "disconnected"
        primary_ev.set()
        secondary_ev.set()

    @property
    def should_record(self) -> bool:
        return bool(
            self.quote_recording_consented
            and self.outcome in ("accepted_quote_only", "accepted_quote_and_qa")
        )

    @property
    def should_persist_transcript(self) -> bool:
        return self.should_record

    @property
    def recording_consent_scope(self) -> str:
        if self.outcome == "accepted_quote_and_qa" and self.quote_recording_consented and self.qa_training_consented:
            return "quote_and_qa"
        if self.outcome == "accepted_quote_only" and self.quote_recording_consented:
            return "quote_only"
        return "none"

    @property
    def recording_consent_dtmf(self) -> str:
        if self.dtmf_digits:
            return ",".join(self.dtmf_digits)[:16]
        return self.outcome[:16]

    def snapshot(self) -> dict[str, Any]:
        return {
            "outcome": self.outcome,
            "should_record": self.should_record,
            "should_persist_transcript": self.should_persist_transcript,
            "recording_consent_scope": self.recording_consent_scope,
            "recording_consent_dtmf": self.recording_consent_dtmf,
            "quote_recording_consented": self.quote_recording_consented,
            "qa_training_consented": self.qa_training_consented,
            "ai_disclosed_at": self.ai_disclosed_at,
            "emotion_analysis_enabled": False,
            "retention_days": self.retention_days,
        }

    async def wait_for_consent(
        self,
        *,
        timeout_seconds: float = 4.0,
        secondary_grace_seconds: float = 1.5,
    ) -> dict[str, Any]:
        primary_ev, secondary_ev = self._ensure_events()
        if self.outcome in ("declined", "disconnected", "tenant_disabled"):
            return self.snapshot()

        if not primary_ev.is_set() and timeout_seconds > 0:
            try:
                await asyncio.wait_for(primary_ev.wait(), timeout=timeout_seconds)
            except asyncio.TimeoutError:
                pass

        if self.outcome in ("declined", "disconnected", "tenant_disabled"):
            return self.snapshot()

        if not self.quote_recording_consented:
            # No active keypress '1' -> fail closed with recording & persistent transcript OFF
            self.quote_recording_consented = False
            self.qa_training_consented = False
            self.outcome = "timeout"
            return self.snapshot()

        # Brief secondary window to capture optional separate '2' keypress for QA/training
        if not self.qa_training_consented and not secondary_ev.is_set() and secondary_grace_seconds > 0:
            try:
                await asyncio.wait_for(secondary_ev.wait(), timeout=secondary_grace_seconds)
            except asyncio.TimeoutError:
                pass

        if self.outcome in ("declined", "disconnected"):
            self.quote_recording_consented = False
            self.qa_training_consented = False
            return self.snapshot()

        self.outcome = (
            "accepted_quote_and_qa"
            if self.quote_recording_consented and self.qa_training_consented
            else "accepted_quote_only"
        )
        return self.snapshot()


def discard_unconsented_session_audio(source_dir: Path) -> bool:
    """Remove any session audio artifact if recording consent was not granted."""
    audio_path = Path(source_dir) / "audio.ogg"
    try:
        if audio_path.exists():
            audio_path.unlink()
            return True
    except OSError as exc:
        logger.warning("Could not remove unconsented audio %s: %s", audio_path, exc)
    return False


def recordings_root() -> Path:
    """Canonical permanent recording root; created only inside the configured base."""
    root = os.environ.get("RECORDINGS_DIR")
    base = Path(root) if root else Path.home() / "nordic-omni-recordings"
    base = base.expanduser().resolve()
    base.mkdir(parents=True, exist_ok=True)
    return base


def _wait_for(path: Path) -> bool:
    """Wait for two identical size/mtime samples, not merely a non-empty file."""
    previous: tuple[int, int] | None = None
    for attempt in range(WAIT_ATTEMPTS):
        try:
            stat = path.stat()
            current = (stat.st_size, stat.st_mtime_ns)
            if stat.st_size > 0 and current == previous:
                return True
            previous = current
        except OSError:
            previous = None
        if attempt + 1 < WAIT_ATTEMPTS:
            time.sleep(WAIT_SECONDS)
    return False


def _safe_component(value: str) -> str:
    """Room names and slugs become directory names, so strip anything unsafe."""
    cleaned = "".join(c if c.isalnum() or c in "-_" else "-" for c in value)
    return cleaned.strip("-")[:80] or "unknown"


def preserve(
    *,
    source_dir: Path,
    tenant_slug: str,
    room_name: str,
    consent_granted: bool = True,
) -> dict[str, Any]:
    """Copy the session recording somewhere permanent and prove it arrived.

    Returns a dict shaped for `Database.set_recording`.
    """
    if not consent_granted:
        discard_unconsented_session_audio(source_dir)
        return {
            "status": "skipped",
            "path": None,
            "bytes": None,
            "error": "recording consent not granted",
        }
    src = Path(source_dir) / "audio.ogg"

    if not _wait_for(src):
        try:
            size = src.stat().st_size
        except OSError:
            logger.error("Recording file never appeared: %s", src)
            return {
                "status": "failed",
                "error": f"audio.ogg not found in session directory ({src})",
            }
        if size < MIN_VALID_BYTES:
            return {
                "status": "failed",
                "error": f"file is only {size} bytes, below the {MIN_VALID_BYTES}-byte floor",
            }
        return {
            "status": "failed",
            "error": "audio.ogg did not reach a stable size and modification time",
        }

    try:
        source_stat = src.stat()
        expected = (source_stat.st_size, source_stat.st_mtime_ns)
        size = source_stat.st_size
    except OSError as exc:  # pragma: no cover - filesystem race
        return {"status": "failed", "error": f"could not stat recording: {exc}"}

    if size < MIN_VALID_BYTES:
        logger.error("Recording too small to be real audio: %s bytes", size)
        return {
            "status": "failed",
            "error": f"file is only {size} bytes, below the {MIN_VALID_BYTES}-byte floor",
        }

    temporary: Path | None = None
    try:
        day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        root = recordings_root()
        dest_dir = (root / _safe_component(tenant_slug) / day).resolve()
        try:
            dest_dir.relative_to(root)
        except ValueError:
            return {"status": "failed", "error": "recording destination escapes its root"}
        dest_dir.mkdir(parents=True, exist_ok=True)

        # Room names end in the attempt UUID. Truncating long slugs to
        # 80 characters can otherwise overwrite another call by the same lead.
        dest = dest_dir / f"{_safe_component(room_name)}-{uuid.uuid4().hex}.ogg"
        temporary = dest_dir / f".{dest.name}.{uuid.uuid4().hex}.tmp"
        with src.open("rb") as source, temporary.open("xb") as output:
            os.fchmod(output.fileno(), 0o600)
            shutil.copyfileobj(source, output, length=1024 * 1024)
            output.flush()
            os.fsync(output.fileno())

        # A growing recorder invalidates the snapshot even if the copy itself
        # succeeded. Never publish that partial file or report it as durable.
        after = src.stat()
        if (after.st_size, after.st_mtime_ns) != expected:
            return {"status": "failed", "error": "source recording changed during copy"}
        copied = temporary.stat().st_size
        if copied != size:
            return {
                "status": "failed",
                "error": f"size mismatch after copy: {size} -> {copied} bytes",
            }

        os.replace(temporary, dest)
        temporary = None
        # Persist the rename as well as the file contents where the filesystem
        # supports directory fsync. Failure remains visible in call_logs.
        directory_fd = os.open(dest_dir, os.O_RDONLY)
        try:
            os.fsync(directory_fd)
        finally:
            os.close(directory_fd)
    except OSError as exc:
        logger.exception("Could not durably preserve recording %s", src)
        return {"status": "failed", "error": f"atomic copy failed: {exc}"}
    finally:
        if temporary is not None:
            try:
                temporary.unlink(missing_ok=True)
            except OSError:
                logger.warning("Could not remove temporary recording %s", temporary)

    logger.info("Recording saved: %s (%s bytes)", dest, copied)
    return {
        "status": "ok",
        "path": str(dest),
        "bytes": copied,
        "error": None,
    }


def _content_to_text(content: Any) -> str:
    """ChatMessage.content is either a string or a list of content parts.

    Parts arrive as objects with `.text` in livekit-agents, but dicts appear in
    serialised histories, so both are handled rather than assuming one shape.
    """
    if isinstance(content, str):
        return content.strip()

    if isinstance(content, list):
        parts: list[str] = []
        for part in content:
            if isinstance(part, str):
                parts.append(part)
                continue
            text = getattr(part, "text", None)
            if text is None and isinstance(part, dict):
                text = part.get("text")
            if text:
                parts.append(str(text))
        return " ".join(parts).strip()

    return ""


def history_to_turns(
    history: Any,
    *,
    allow_persistent_transcript: bool = True,
) -> list[dict[str, str]]:
    """Flatten a ChatContext into [{role, content, at}] for `transcript_full`.

    Written locally so we never upload a caller's conversation to a third party
    just to read it back. Returns [] when persistent transcription consent was
    not granted.
    """
    if not allow_persistent_transcript:
        return []
    turns: list[dict[str, str]] = []

    for item in getattr(history, "items", []) or []:
        role = str(getattr(item, "role", None) or "unknown")
        if role not in {"assistant", "user"}:
            continue
        text = _content_to_text(getattr(item, "content", ""))
        if not text:
            continue
        turns.append({"role": role, "content": text})

    return turns


def duration_seconds(started_at: Optional[float]) -> int:
    if not started_at:
        return 0
    import time

    return max(0, int(time.time() - started_at))

