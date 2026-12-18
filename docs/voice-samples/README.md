# Danish voice samples for the receptionist

Same sentence in every file:
> Hej, det er receptionen hos Aarhus Murer. Hvordan kan jeg hjælpe dig i dag?

Open the `.mp3` files next to this README and compare by ear.

| File | Provider / voice | Tier | Price | Full-sentence synth time |
|---|---|---|---|---|
| `azure-christel-standard.mp3` | Azure `da-DK-ChristelNeural` | Standard neural | $15 / 1M chars, **free 0.5M/mo** | 1.36 s |
| `azure-jeppe-standard.mp3` | Azure `da-DK-JeppeNeural` (male) | Standard neural | $15 / 1M chars, **free 0.5M/mo** | 1.06 s |
| `azure-christel-hd.mp3` | Azure `da-DK-Christel:DragonLatestNeural` | Neural HD | $22 / 1M chars | 1.08 s |
| `azure-harper-mai.mp3` | Azure `da-DK-Harper:MAI-Voice-2.1` | Neural HD | $22 / 1M chars | 1.42 s |
| `google-gemini-25-pro.mp3` | Google Gemini TTS `Kore` (`gemini-2.5-pro-tts`) | Gemini TTS | $20 / 1M audio tokens | 5.11 s |
| `google-gemini-31-flash.mp3` | Google Gemini TTS `Kore` (`gemini-3.1-flash-tts-preview`) | Gemini TTS | $9 / 1M audio tokens | 2.58 s |

Notes:
- Synth time is one non-streaming request for the whole sentence on this Mac; in a call the audio streams, so time-to-first-audio is lower, but the ranking holds.
- Azure voices are native Danish. Gemini TTS is multilingual with Danish in preview - listen for accent or odd stress.
- HD and MAI are not covered by the 0.5M free characters; standard Christel and Jeppe are.
- Cost per 4-minute call (~1,800 spoken chars): $0.027 on standard, $0.040 on HD.

## How to decide

1. Listen to all six files.
2. Pick the voice you would trust on a real customer call, not the one that sounds best in isolation.
3. If a paid voice wins, switch with `TTS_VOICE=azure:...` (or `google:...` for Gemini) in `agent-worker/.env` and restart the worker.
