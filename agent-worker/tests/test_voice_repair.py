import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock
import main
from services.call_memory import _extract_postcode, build_structured_call_summary
from services.retrieval import retrieve
from services.recordings import RecordingConsentController


class VoiceRepair(unittest.IsolatedAsyncioTestCase):
    async def test_interrupted_prompt_never_starts_recorder(self):
        ctrl = RecordingConsentController()
        ctrl.handle_dtmf('1')
        session = SimpleNamespace(on=lambda *_: None, off=lambda *_: None, say=AsyncMock(side_effect=[
            SimpleNamespace(interrupted=False), SimpleNamespace(interrupted=True)]))
        ok = await main.play_opening(session, {'name':'Test','language':'da'}, {}, ctrl, simulator=False)
        self.assertFalse(ok)
        self.assertFalse(ctrl.should_record)
        first, second = session.say.await_args_list
        self.assertFalse(first.kwargs['allow_interruptions'])
        self.assertTrue(second.kwargs['allow_interruptions'])
        self.assertIn('1', second.args[0])

    async def test_simulator_short_opening(self):
        ctrl = RecordingConsentController()
        ctrl.handle_dtmf('1')
        ctrl.handle_dtmf('2')
        session = SimpleNamespace(on=lambda *_: None, off=lambda *_: None, say=AsyncMock(return_value=SimpleNamespace(interrupted=False)))
        async def attach():
            self.assertEqual(session.say.await_count, 1)
            self.assertIsNotNone(ctrl.ai_disclosed_at)
        record = AsyncMock(side_effect=attach)
        self.assertTrue(await main.play_opening(session, {'name':'Test'}, {}, ctrl, simulator=True, start_test_audio=record))
        record.assert_awaited_once()
        self.assertEqual(ctrl.recording_consent_scope, 'quote_and_qa')
        self.assertEqual(session.say.await_count, 2)
        self.assertTrue(session.say.await_args.kwargs['allow_interruptions'])
        self.assertNotIn('1', session.say.await_args.args[0])

    def test_postcodes(self):
        for text in ('CPR 010180-1234', '3000 liter', 'bygget i 1998'):
            with self.subTest(text=text):
                self.assertIsNone(_extract_postcode(text))
        self.assertEqual(_extract_postcode('2000 Frederiksberg'), '2000')

    def test_uncertain(self):
        for phrase, expected in [('Jeg ved ikke mit budget', []), ('Jeg vil ikke oplyse mit budget', ['budget'])]:
            self.assertEqual(build_structured_call_summary([dict(role='user',content=phrase)])['refusals'], expected)

    def test_unrelated_prices(self):
        self.assertEqual(retrieve(['fliser'], 'varmepumpe', str, 12), [])

    def test_address_lookup_rejects_notes(self):
        from services.dawa import lookup_danish_address_dawa
        from unittest.mock import patch
        with patch('urllib.request.urlopen') as request:
            for text in ('Ring efter kl 15', 'CPR 010180-1234', 'Testvej 9, kontakt mig på 12345678'):
                self.assertIsNone(lookup_danish_address_dawa(text))
            request.assert_not_called()

    async def test_stereo_backend_recording(self):
        import asyncio
        import os
        import tempfile
        import time
        from pathlib import Path
        from unittest.mock import patch
        import numpy as np
        import av
        from livekit import rtc
        from livekit.agents.voice import io
        from services.recordings import preserve

        class Sink(io.AudioOutput):
            async def capture_frame(self, frame):
                await super().capture_frame(frame)

            def flush(self):
                super().flush()

            def clear_buffer(self):
                pass

        class Source(io.AudioInput):
            async def __anext__(self):
                await asyncio.sleep(.02)
                return tone(400)

        def tone(hz):
            pcm = (np.sin(2*np.pi*hz*np.arange(480)/24000)*12000).astype('int16')
            return rtc.AudioFrame(pcm.tobytes(), 24000, 1, 480)

        session = main.AgentSession()
        session.input.audio = Source(label='test')
        session.output.audio = Sink(label='test', capabilities=io.AudioOutputCapabilities(pause=False))
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, RECORDINGS_DIR=tmp+'/saved'):
            self.assertTrue(await main.start_post_consent_recording(session, Path(tmp)/'audio.ogg'))
            try:
                out = session.output.audio
                started = time.time()
                for _ in range(50):
                    await out.capture_frame(tone(800))
                out.flush()
                out.on_playback_started(created_at=started)
                await asyncio.sleep(1.1)
                out.on_playback_finished(playback_position=1., interrupted=False)
            finally:
                await main.stop_post_consent_recording(session)
                session._forward_audio_atask.cancel()
                await asyncio.gather(session._forward_audio_atask, return_exceptions=True)
            saved = await asyncio.to_thread(preserve, source_dir=Path(tmp), tenant_slug='fixture',
                                            room_name='test', consent_granted=True)
            self.assertEqual(saved['status'], 'ok')
            with av.open(saved['path']) as container:
                samples = np.concatenate([frame.to_ndarray() for frame in container.decode(audio=0)], axis=1)
            self.assertEqual(samples.shape[0], 2)
            self.assertTrue((np.max(np.abs(samples), axis=1) > .05).all())

    def test_explicit_stop_respects_protected_speech(self):
        from services.voice_metrics import observe_voice
        from unittest.mock import Mock
        handlers = {}
        speech = SimpleNamespace(interrupted=False, allow_interruptions=True, done=lambda: False, interrupt=Mock())
        session = SimpleNamespace(agent_state='speaking', current_speech=speech,
                                  on=lambda name: lambda fn: handlers.update({name:fn}))
        observe_voice(session)
        for command in ['Vent lige!', 'Stop.', 'Wait a second', 'Hold on']:
            handlers['user_input_transcribed'](SimpleNamespace(transcript=command))
        self.assertEqual(speech.interrupt.call_count, 4)
        for command in ['ja', 'okay', 'stoppet af vand', 'do not stop']:
            handlers['user_input_transcribed'](SimpleNamespace(transcript=command))
        speech.allow_interruptions = False
        handlers['user_input_transcribed'](SimpleNamespace(transcript='stop'))
        self.assertEqual(speech.interrupt.call_count, 4)

    async def test_demo_allowance(self):
        from services.db import Database
        for used, left in [(0,2100), (2099,1), (2110,0)]:
            db = SimpleNamespace(pool=SimpleNamespace(fetchval=AsyncMock(return_value=used)))
            self.assertEqual(await Database.demo_seconds_remaining(db, 'tenant'), left)
