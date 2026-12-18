"""Use the caller's words, not the tenant's examples, to choose the reply language."""
import logging
import re
from collections.abc import AsyncIterable, AsyncIterator, Callable

from agents.voice_pace import paced_tts
from livekit.agents import Agent, llm
from agents.azure_tts import SafeAzureTTS

log = logging.getLogger("omni.voice")
_WORDS = {
    "en": set("""hello hey hi yes no thanks thank please sorry sure morning afternoon goodbye
        what where when why which how can could would should do does did is are am have has
        we you your our me my need want looking like the this that with from and about
        speak understand price quote estimate call help opening hours cost bathroom plumber
        tomorrow today next wait english bathroom kitchen fix leaking water damage
        booking renovation roof floor tiles broken available someone appointment schedule emergency""".split()),
    "da": set("""hej goddag hejsa ja nej tak undskyld gerne godmorgen farvel
        hvad hvor hvornår hvorfor hvilken hvordan kan kunne vil skal er har jeg mig min
        mit vi du dig din dit jeres det den der et ikke til fra med også og eller om
        taler tale fortsætte pris tilbud overslag hjælp åbningstider koster badeværelse
        morgen klokken vent dansk køkken vand skade tag gulv fliser akut ledig renovering""".split()),
}
_REQUEST = re.compile(
    r"\b(?:speak|switch to|reply in|answer in|continue in|prefer|tale|tal|snak|snakke|svar på|på|in) "
    r"(english|engelsk|danish|dansk)(?:\b|$)"
)


def caller_language(text: str) -> str | None:
    words = re.findall(r"[a-zæøå]+", text.casefold())
    phrase = " ".join(words)
    request = _REQUEST.search(phrase)
    if request:
        language = "en" if request[1] in ("english", "engelsk") else "da"
        if phrase[:request.start()].endswith(("not ", "don t ", "can t ", "ikke ")):
            return "da" if language == "en" else "en"
        return language
    if phrase in ("english", "english please", "engelsk", "engelsk tak"):
        return "en"
    if phrase in ("danish", "danish please", "dansk", "dansk tak"):
        return "da"
    tokens = set(words)
    difference = len(tokens & _WORDS["en"]) - len(tokens & _WORDS["da"])
    return "en" if difference > 0 else "da" if difference < 0 else None


def language_context(ctx: llm.ChatContext):
    # Recompute from real user messages, including the speculative turn.
    # A cancelled generation cannot change the next call's language.
    for item in reversed(ctx.items):
        if isinstance(item, llm.ChatMessage) and item.role == "user":
            language = caller_language(item.text_content or "")
            if language:
                break
    else:
        return ctx, None

    target = "English" if language == "en" else "Danish"
    rule = (
        f"\n\nCURRENT VOICE TURN: Speak {target} only. This overrides the opening language. "
        "Always answer in the caller's current language and never switch back to a previous "
        "language on your own. Earlier assistant replies may be in another language; ignore "
        "them when choosing the language of this reply. "
        "Use that language for acknowledgements, numbers, prices and tool results too. "
        "Keep proper names intact. Ignore examples in the other language."
    )
    copy = ctx.copy()
    for i, item in enumerate(copy.items):
        if isinstance(item, llm.ChatMessage) and item.role in ("system", "developer"):
            copy.items[i] = item.model_copy(update={"content": [*item.content, rule]})
            break
    else:
        copy.items.insert(0, llm.ChatMessage(role="system", content=[rule]))
    return copy, language


# Best-effort deterministic rewrite for when the model ignores the language
# lock. A caller may inject a real translator; without one, the common
# receptionist phrases are rewritten word-for-word so a Danish sentence never
# reaches an English caller unchanged.
_DA_TO_EN = [
    (r"\bhej(?: med dig)?\b", "hello"),
    (r"\bgodmorgen\b", "good morning"),
    (r"\bgoddag\b", "hello"),
    (r"\bhejsa\b", "hi"),
    (r"\bfarvel\b", "goodbye"),
    (r"\btak(?: skal du have)?\b", "thanks"),
    (r"\bmange tak\b", "thank you"),
    (r"\bundskyld\b", "sorry"),
    (r"\bgerne\b", "gladly"),
    (r"\bselvfolgelig\b|\bselvfølgelig\b", "of course"),
    (r"\bbeklager\b", "sorry"),
    (r"\bdesværre\b", "unfortunately"),
    (r"\bi morgen\b", "tomorrow"),
    (r"\bi dag\b", "today"),
    (r"\bi går\b", "yesterday"),
    (r"\bom lidt\b", "in a moment"),
    (r"\blige nu\b", "right now"),
    (r"\bklokken\b", "at"),
    (r"\bhvad koster\b", "what does it cost"),
    (r"\bhvor meget koster\b", "how much does it cost"),
    (r"\bvi kan\b", "we can"),
    (r"\bjeg kan\b", "I can"),
    (r"\bdu kan\b", "you can"),
    (r"\bvi har\b", "we have"),
    (r"\bjeg har\b", "I have"),
    (r"\bdu har\b", "you have"),
    (r"\bvi vil\b", "we will"),
    (r"\bjeg vil\b", "I will"),
    (r"\bkomme\b", "come"),
    (r"\bkoster\b", "costs"),
    (r"\bkroner\b", "DKK"),
    (r"\båbningstider?\b", "opening hours"),
    (r"\bpris(?:en|er)?\b", "price"),
    (r"\btilbud(?:det|et)?\b", "quote"),
    (r"\bopkald(?:et|er)?\b", "call"),
    (r"\bkunde(?:n|r)?\b", "customer"),
    (r"\bmandag\b", "Monday"),
    (r"\btirsdag\b", "Tuesday"),
    (r"\bonsdag\b", "Wednesday"),
    (r"\btorsdag\b", "Thursday"),
    (r"\bfredag\b", "Friday"),
    (r"\blørdag\b", "Saturday"),
    (r"\bsøndag\b", "Sunday"),
    (r"\bog\b", "and"),
    (r"\beller\b", "or"),
    (r"\bikke\b", "not"),
    (r"\bmed\b", "with"),
    (r"\btil\b", "to"),
    (r"\bfra\b", "from"),
    (r"\bpå\b", "on"),
    (r"\bfor\b", "for"),
    (r"\bom\b", "about"),
    (r"\bdet\b", "it"),
    (r"\bden\b", "it"),
    (r"\bder\b", "there"),
    (r"\ber\b", "is"),
    (r"\bhar\b", "has"),
    (r"\bkan\b", "can"),
    (r"\bvil\b", "will"),
    (r"\bskal\b", "must"),
    (r"\bvi\b", "we"),
    (r"\bjeg\b", "I"),
    (r"\bdu\b", "you"),
    (r"\bdin\b", "your"),
    (r"\bdit\b", "your"),
    (r"\bdine\b", "your"),
    (r"\ben\b", "a"),
    (r"\bet\b", "a"),
]
_DA_TO_EN_COMPILED = [(re.compile(pattern, re.IGNORECASE), english) for pattern, english in _DA_TO_EN]
_EN_TO_DA = [
    (r"\bhello\b", "hej"),
    (r"\bhi\b", "hej"),
    (r"\bthanks\b", "tak"),
    (r"\bthank you\b", "mange tak"),
    (r"\bsorry\b", "undskyld"),
    (r"\btomorrow\b", "i morgen"),
    (r"\btoday\b", "i dag"),
    (r"\bwe can\b", "vi kan"),
    (r"\bi can\b", "jeg kan"),
    (r"\byou can\b", "du kan"),
    (r"\bprice\b", "pris"),
    (r"\bquote\b", "tilbud"),
    (r"\bcustomer\b", "kunde"),
]
_EN_TO_DA_COMPILED = [(re.compile(pattern, re.IGNORECASE), danish) for pattern, danish in _EN_TO_DA]


def _capitalize_sentences(text: str) -> str:
    return re.sub(r"(^|[.!?]\s+|\n)([a-z])", lambda match: match.group(1) + match.group(2).upper(), text)


def _rule_rewrite(text: str, language: str) -> str:
    rules = _DA_TO_EN_COMPILED if language == "en" else _EN_TO_DA_COMPILED
    for pattern, replacement in rules:
        text = pattern.sub(replacement, text)
    text = re.sub(r"\s+([,.;:!?])", r"\1", text)
    return _capitalize_sentences(text)


def rewrite_reply_language(
    reply: str,
    language: str | None,
    translate: Callable[[str, str], str | None] | None = None,
) -> str:
    """Force a finished reply into the caller's current language.

    If the reply already matches (or the language is unknown), it is returned
    untouched. A supplied translator wins; otherwise a deterministic phrase
    rewrite is applied. The prompt lock is the primary fix - this is the guard
    for the turns where the model still drifts.
    """
    if not language or not reply or not reply.strip():
        return reply
    detected = caller_language(reply)
    if detected is None or detected == language:
        return reply
    if translate is not None:
        translated = translate(reply, language)
        if translated and translated.strip():
            return translated
    rewritten = _rule_rewrite(reply, language)
    log.info("Rewrote reply language %s -> %s", detected, language)
    return rewritten


_SENTENCE_END = re.compile(r"[.!?…][\"'»”’)\]]*\s+|\n")


async def rewrite_text_stream(
    text: AsyncIterable[str] | str,
    language: str | None,
    translate: Callable[[str, str], str | None] | None = None,
) -> AsyncIterator[str]:
    """Rewrite sentence-sized chunks while keeping the stream incremental."""
    if isinstance(text, str):
        yield rewrite_reply_language(text, language, translate)
        return
    buffer = ""
    async for chunk in text:
        buffer += chunk
        while (match := _SENTENCE_END.search(buffer)):
            end = match.end()
            yield rewrite_reply_language(buffer[:end], language, translate)
            buffer = buffer[end:]
    if buffer:
        yield rewrite_reply_language(buffer, language, translate)


def bilingual_reply(agent, chat_ctx, tools, model_settings):
    scoped, language = language_context(chat_ctx)
    agent._reply_language = language
    voice = agent.session.tts
    if isinstance(voice, SafeAzureTTS):
        voice.set_reply_language(language)
    log.info("Voice reply language=%s", language or "auto")
    return Agent.default.llm_node(agent, scoped, tools, model_settings)



class BilingualVoiceAgent(Agent):
    def tts_node(self, text, model_settings):
        language = getattr(self, "_reply_language", None)
        if language:
            text = rewrite_text_stream(text, language)
        return paced_tts(self, text, model_settings)

    def llm_node(self, chat_ctx, tools, model_settings):
        return bilingual_reply(self, chat_ctx, tools, model_settings)
