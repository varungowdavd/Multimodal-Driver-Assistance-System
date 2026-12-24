# Phase 10 — Multilingual voice intelligence

DriveSense now accepts English, Kannada and Hindi text and voice commands
for all 14 simulated vehicle actions. The original local CPU multilingual
Whisper base model is retained; the speech service transcribes the original
language rather than always translating to English. No new dependencies,
model download (if base is already cached), classifier retraining or
external API key are required.

## Update and run

Close all old DriveSense windows and manually launched services, then
open PowerShell at the existing project root.

```powershell
git switch drivesense-development
git pull --ff-only origin drivesense-development
cd voice-command-server
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
cd ..\geolocation-server
npm.cmd run test:dashboard
cd ..\desktop
npm.cmd start
```

Keep the existing Python environments and Node dependencies. Use
`git status` and preserve local work if a clean fast-forward is not possible.

Select **Voice**. Choose **Auto detect**, **English**, **ಕನ್ನಡ · Kannada**
or **हिन्दी · Hindi**. The matching language's text examples are shown
with an expandable full command list. Type a command, select a text
shortcut, or press **Record** once and speak for up to five seconds.
The microphone only opens with an explicit record action. One command
per utterance is required. Select a language explicitly when automatic
recognition is uncertain.

The original transcript, detected or selected language, canonical action
and intent result are separate. Exact phrases are shown as **Exact**,
not as a fabricated probability. Automatic language confidence is
shown separately; explicitly selected language has no detection
probability. The existing English embedding classifier is still used for
unmatched English phrasing. Its original held-out evaluation uses the ML-only
path, so the expanded command grammar does not distort that evaluation. Kannada and Hindi use an explicit command
vocabulary, including common Romanized and mixed English phrases, not
unrestricted translation.

## Sample commands

| Action | English | Kannada | Hindi |
| --- | --- | --- | --- |
| Headlights on | Light on | ಲೈಟ್ ಆನ್ ಮಾಡಿ | लाइट चालू करो |
| Headlights off | Light off | ಲೈಟ್ ಆಫ್ ಮಾಡಿ | लाइट बंद करो |
| Open left door | Open left door | ಎಡ ಬಾಗಿಲು ತೆರೆಯಿರಿ | बायाँ दरवाज़ा खोलो |
| Close left door | Close left door | ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ | बायाँ दरवाज़ा बंद करो |
| Open right door | Open right door | ಬಲ ಬಾಗಿಲು ತೆರೆಯಿರಿ | दायाँ दरवाज़ा खोलो |
| Close right door | Close right door | ಬಲ ಬಾಗಿಲು ಮುಚ್ಚಿ | दायाँ दरवाज़ा बंद करो |
| Open both doors | Open both doors | ಎರಡೂ ಬಾಗಿಲುಗಳನ್ನು ತೆರೆಯಿರಿ | दोनों दरवाज़े खोलो |
| Close both doors | Close both doors | ಎರಡೂ ಬಾಗಿಲುಗಳನ್ನು ಮುಚ್ಚಿ | दोनों दरवाज़े बंद करो |
| AC on | Turn on AC | ಎಸಿ ಆನ್ ಮಾಡಿ | एसी चालू करो |
| AC off | Turn off AC | ಎಸಿ ಆಫ್ ಮಾಡಿ | एसी बंद करो |
| Media play | Play music | ಹಾಡು ಹಾಕಿ | गाना चलाओ |
| Media pause | Pause music | ಹಾಡು ನಿಲ್ಲಿಸಿ | गाना रोक दो |
| Volume up | Increase the volume | ವಾಲ್ಯೂಮ್ ಹೆಚ್ಚಿಸಿ | आवाज़ बढ़ाओ |
| Volume down | Decrease the volume | ವಾಲ್ಯೂಮ್ ಕಡಿಮೆ ಮಾಡಿ | आवाज़ कम करो |

Romanized examples: `light on madi`, `left door close maadi`,
`ac off madi`, `light off karo`, `right door kholo`, `volume kam karo`.
Explicit language selection restricts local-language aliases to the
selected language; exact English vehicle shortcuts remain available.

## API

- `GET /commands`: 14 intents, locale examples and supported language codes.
- `POST /predict`: JSON `{"text":"ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ","language":"kn"}`.
- `POST /audio`: multipart WAV file plus optional `language` form field.
- Language codes: `auto` (default), `en`, `kn`, `hi`. Other values
  are rejected by request validation.
- Older callers may omit the language field. `mic_client.py` accepts
  `--language kn`, `--language hi` or `--language en`.

The speech adapter uses native-language transcription. Auto mode
rejects unsupported languages and language confidence below 0.45.
That threshold is an experimental guard, not a calibrated speech
accuracy metric. Explicit selection does not fabricate a detection
score. Non-matching Kannada/Hindi commands, negations and compound
instructions do not apply simulated state changes. The English ML
fallback retains its existing experimental confidence/margin guard.

## Validation and limitations

- 29 Python unit/API tests passed, including all 441 unique explicit
  aliases, Unicode handling, native text, selected-language and auto
  audio routing with synthetic transcriptions, and original-language
  Whisper adapter calls using a test double.
- 36 Node dashboard tests passed, including language selection,
  localized examples, multipart audio form wiring, and regression
  coverage for the earlier driver monitoring and vehicle studio.
- The optional Playwright browser smoke test was updated but not run;
  a Chromium executable was not available in the test environment.
- Real Kannada/Hindi ASR performance still needs stationary microphone
  trials on the Windows laptop. Accent, background noise, short
  commands and spelling variants can cause rejection. This is a
  fixed-vocabulary assistant, not a general multilingual chatbot;
  responses are displayed as localized text, not synthesized speech.

No microphone persistence, new network exposure, physical vehicle
actuation, real GPS or music playback is introduced. Continue to use
the prototype stationary; the LAN/phone test remains a separate task.
