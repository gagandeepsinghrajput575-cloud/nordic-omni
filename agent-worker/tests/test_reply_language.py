import unittest
from unittest.mock import patch
from livekit.agents import llm
from agents.azure_tts import SafeAzureTTS
from agents.reply_language import caller_language, language_context, rewrite_reply_language


class LanguageTests(unittest.TestCase):
    def test_switches(self):
        for text, expected in [
            ('Can we speak English please?', 'en'),
            ('Jeg taler ikke dansk, kan vi tage den på engelsk?', 'en'),
            ('I do not speak Danish', 'en'),
            ('Can you speak Danish please?', 'da'),
            ('I live in København and need a plumber', 'en'),
            ('What does that cost including moms?', 'en'),
            ('I need a bathroom renovation', 'en'),
            ('I morgen klokken to', 'da'),
            ('Kan du give mig et tilbud?', 'da'),
            ('Søren Østergaard', None), ('2100 København Ø', None),
            ('Okay', None), ('42 m²', None),
        ]:
            with self.subTest(text=text):
                self.assertEqual(caller_language(text), expected)

    def test_no_drift_or_history_mutation(self):
        ctx = llm.ChatContext()
        ctx.add_message(role='system', content='Start in Danish.')
        for text in ['What are your opening hours?', 'Søren', '2100 København', 'OK']:
            ctx.add_message(role='user', content=text)
            ctx.add_message(role='assistant', content='Hvad mere?')
            copy, lang = language_context(ctx)
            self.assertEqual(lang, 'en')
            self.assertIn('English only', copy.items[0].text_content)
            self.assertIn('never switch back', copy.items[0].text_content)
            self.assertEqual(ctx.items[0].text_content, 'Start in Danish.')
            self.assertEqual(len(copy.items), len(ctx.items))
        ctx.add_message(role='user', content='Vi kan fortsætte på dansk.')
        self.assertEqual(language_context(ctx)[1], 'da')

    def test_danish_reply_is_rewritten_for_an_english_caller(self):
        danish = 'Hej, vi kan komme i morgen.'
        self.assertEqual(caller_language(danish), 'da')
        english = rewrite_reply_language(danish, 'en')
        self.assertNotEqual(english, danish)
        self.assertIn('tomorrow', english)
        self.assertEqual(caller_language(english), 'en')

    def test_matching_reply_and_unknown_language_are_untouched(self):
        english = 'Hello, we can come tomorrow.'
        self.assertEqual(rewrite_reply_language(english, 'en'), english)
        self.assertEqual(rewrite_reply_language('Hej.', None), 'Hej.')

    def test_a_supplied_translator_wins_over_the_rule_table(self):
        seen = {}

        def translate(text, language):
            seen['args'] = (text, language)
            return 'Translated by the model.'

        self.assertEqual(
            rewrite_reply_language('Hej, vi kan komme i morgen.', 'en', translate),
            'Translated by the model.',
        )
        self.assertEqual(seen['args'], ('Hej, vi kan komme i morgen.', 'en'))

    def test_voice_keeps_language_for_names(self):
        with patch.object(SafeAzureTTS, '__init__', return_value=None):
            voice = SafeAzureTTS()
            voice.set_reply_language('en')
            voice.set_caller_language('da-DK')
            self.assertEqual(voice.utterance_language('Søren fra København.'), 'en-US')
            voice.set_reply_language('da')
            self.assertEqual(voice.utterance_language('42'), 'da-DK')

    def test_both_voice_paths_share_language_with_azure(self):
        from types import SimpleNamespace
        from livekit.agents import Agent
        from agents.customer_agent import CustomerAgent
        from agents.reply_language import BilingualVoiceAgent

        for cls in (CustomerAgent, BilingualVoiceAgent):
            with self.subTest(cls=cls), patch.object(Agent.default, 'llm_node') as generate:
                voice = object.__new__(SafeAzureTTS)
                agent = SimpleNamespace(session=SimpleNamespace(tts=voice))
                ctx = llm.ChatContext()
                ctx.add_message(role='system', content='Start in Danish.')
                for text, lang, locale in [('Can you help me?', 'English', 'en-US'),
                                           ('København', 'English', 'en-US'),
                                           ('Kan vi tale dansk?', 'Danish', 'da-DK')]:
                    ctx.add_message(role='user', content=text)
                    cls.llm_node(agent, ctx, [], None)
                    scoped = generate.call_args.args[1]
                    self.assertIn(lang + ' only', scoped.items[0].text_content)
                    self.assertEqual(voice.utterance_language('2100'), locale)
