"""Pitch-preserving streaming tempo for Azure receptionist speech."""
from contextlib import aclosing
import logging
import math

import av
from livekit import rtc
from livekit.agents import Agent

from agents.azure_tts import SafeAzureTTS


def speech_rate(agent):
    voice = agent.session.tts
    if not isinstance(voice, SafeAzureTTS):
        return 1.0
    # Dragon HD cannot apply the Azure SSML prosody rate. Choose after
    # synthesis starts so a switch to English uses the English baseline.
    base = .93 if voice._opts.voice == "da-DK-Christel:DragonLatestNeural" else 1.0
    profile = getattr(agent, "tenant", {}).get("sound_profile") or {}
    value = profile.get("speechRate") if isinstance(profile, dict) else None
    if type(value) in (float, int) and math.isfinite(value):
        base *= min(1.05, max(.95, value))
    return round(base, 4)


def tempo_graph(sample_rate, rate):
    graph = av.filter.Graph()
    graph.threads = 1
    source = graph.add_abuffer(sample_rate=sample_rate, format="s16",
                               layout="mono", time_base=f"1/{sample_rate}")
    graph.link_nodes(source, graph.add("atempo", str(rate)), graph.add("abuffersink"))
    graph.configure()
    return graph


def process(graph, frame):
    packet = None
    if frame is not None:
        packet = av.AudioFrame(format="s16", layout="mono", samples=frame.samples_per_channel)
        packet.sample_rate = frame.sample_rate
        memoryview(packet.planes[0])[:len(frame.data.cast("B"))] = frame.data.cast("B")
    graph.push(packet)
    while True:
        try:
            out = graph.pull()
        except (av.error.BlockingIOError, av.error.EOFError):
            return
        yield rtc.AudioFrame(bytes(out.planes[0])[:out.samples*2], out.sample_rate, 1, out.samples)


async def paced_tts(agent, text, model_settings):
    # A fresh filter per speech. Cancellation closes upstream immediately
    # and never flushes the interrupted tail into the next turn.
    async with aclosing(Agent.default.tts_node(agent, text, model_settings)) as stream:
        graph = None
        first = True
        async for frame in stream:
            if first:
                first = False
                rate = speech_rate(agent)
                if rate != 1 and frame.num_channels == 1:
                    try:
                        graph = tempo_graph(frame.sample_rate, rate)
                    except Exception:
                        logging.getLogger("omni.voice").warning("Tempo unavailable. Using native speed.", exc_info=True)
            if graph is None:
                yield frame
            else:
                for chunk in process(graph, frame):
                    yield chunk
        if graph is not None:
            for chunk in process(graph, None):
                yield chunk
