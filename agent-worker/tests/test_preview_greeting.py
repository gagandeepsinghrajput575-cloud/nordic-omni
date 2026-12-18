import unittest
from unittest.mock import AsyncMock, MagicMock
from main import start_voice_preview


class PreviewGreeting(unittest.IsolatedAsyncioTestCase):
    async def test_greets_without_model_and_keeps_recording_off(self):
        for lang, phrase in [('da', 'AI-receptionisten'), ('en', 'AI receptionist')]:
            session = MagicMock(start=AsyncMock(), say=AsyncMock())
            room = object()
            await start_voice_preview(session, 'Demo', room, lang)
            self.assertIs(session.start.await_args.kwargs['room'], room)
            self.assertIs(session.start.await_args.kwargs['record'], False)
            self.assertIn(phrase, session.say.await_args_list[0].args[0])
            self.assertFalse(session.say.await_args_list[0].kwargs['allow_interruptions'])
            self.assertTrue(session.say.await_args.kwargs['allow_interruptions'])
            session.generate_reply.assert_not_called()
