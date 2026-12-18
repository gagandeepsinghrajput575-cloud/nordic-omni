import unittest
from unittest.mock import patch
from types import SimpleNamespace
import numpy as np
from livekit import rtc
from livekit.agents import Agent
from agents.azure_tts import SafeAzureTTS
from agents.customer_agent import CustomerAgent
from agents.reply_language import BilingualVoiceAgent


class PaceTests(unittest.IsolatedAsyncioTestCase):
    async def test_hd_duration_pitch_and_stream_cleanup(self):
        for cls, voice, rate in [
            (CustomerAgent, 'da-DK-Christel:DragonLatestNeural', .93),
            (BilingualVoiceAgent, 'da-DK-Christel:DragonLatestNeural', .93),
            (CustomerAgent, 'en-US-JennyNeural', 1.0),
        ]:
            with self.subTest(cls=cls, voice=voice):
                tts = object.__new__(SafeAzureTTS)
                tts._opts = SimpleNamespace(voice=voice)
                agent = SimpleNamespace(session=SimpleNamespace(tts=tts), tenant={})
                pcm = (np.sin(2*np.pi*400*np.arange(480)/24000)*13000).astype('int16')
                closed = []
                sent = []
                async def frames(*args):
                    try:
                        for i in range(100):
                            sent.append(i)
                            yield rtc.AudioFrame(pcm.tobytes(), 24000, 1, 480)
                    finally:
                        closed.append(True)
                with patch.object(Agent.default, 'tts_node', frames):
                    stream = cls.tts_node(agent, None, None)
                    first = await anext(stream)
                    self.assertLess(len(sent), 10)
                    result = [first] + [frame async for frame in stream]
                    data = np.concatenate([np.frombuffer(frame.data, dtype=np.int16) for frame in result])
                    self.assertAlmostEqual(len(data)/24000, 2/rate, delta=.04)
                    self.assertAlmostEqual(np.argmax(abs(np.fft.rfft(data)))*24000/len(data), 400, delta=2)
                    stream = cls.tts_node(agent, None, None)
                    await anext(stream)
                    await stream.aclose()
                    self.assertEqual(len(closed), 2)
