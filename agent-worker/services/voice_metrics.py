"""Voice turn events and explicit interruption commands. Never serialize an SDK event, raw text or audio."""
import logging
import time
import uuid

log = logging.getLogger("omni.voice")
_TIMINGS = ("transcription_delay", "end_of_turn_delay", "llm_node_ttft",
            "tts_node_ttfb", "playback_latency", "e2e_latency")


_STOP = frozenset({"stop", "stop lige", "vent", "vent lige", "vent lidt", "et øjeblik",
                   "wait", "wait a second", "hold on", "please stop", "stop please"})


def observe_voice(session, *, allow_commands=True):
    tag = uuid.uuid4().hex[:12]
    started = time.monotonic()
    turn = 0

    def report(event, **values):
        log.info("voice=%s ms=%d turn=%d event=%s %s", tag,
                 (time.monotonic() - started) * 1000, turn, event, values)

    @session.on("user_state_changed")
    def user_state(ev):
        if ev.new_state == "speaking" and session.agent_state == "speaking":
            speech = session.current_speech
            report("overlap_started", interruptible=getattr(speech, "allow_interruptions", None))

    @session.on("user_input_transcribed")
    def command(ev):
        # The adaptive verdict can arrive before min_words is met. Only
        # cancel the currently audible handle, never queued tools or disclosure.
        if not allow_commands or session.agent_state != "speaking":
            return
        phrase = " ".join(ev.transcript.casefold().split()).strip(".,!?… ")
        if phrase not in _STOP:
            return
        speech = session.current_speech
        if not speech or speech.interrupted or speech.done():
            return
        if not speech.allow_interruptions:
            report("rejected", reason="protected_speech")
            return
        speech.interrupt()
        report("accepted", reason="spoken_stop")

    @session.on("overlapping_speech")
    def decision(ev):
        verdict = "accepted" if ev.is_interruption else "inconclusive" if ev.agent_ended else "rejected"
        report(verdict, reason="playback_ended" if ev.agent_ended else "adaptive_detector",
               delay_ms=round(ev.detection_delay * 1000), probability=round(ev.probability, 3))

    @session.on("agent_false_interruption")
    def false_alarm(ev):
        report("false_interruption", resumed=ev.resumed)

    @session.on("conversation_item_added")
    def item(ev):
        nonlocal turn
        message = ev.item
        role = getattr(message, "role", None)
        if role not in ("user", "assistant"):
            return
        turn += int(role == "user")
        metrics = getattr(message, "metrics", None) or {}
        report("turn", role=role, interrupted=bool(getattr(message, "interrupted", False)),
               timings_ms={k: round(metrics[k] * 1000) for k in _TIMINGS
                           if isinstance(metrics.get(k), (int, float))})

    return report
