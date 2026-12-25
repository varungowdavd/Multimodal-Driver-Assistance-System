"""Local DriveSense voice-command API; results are display-only."""
import logging
from contextlib import asynccontextmanager
from time import perf_counter

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from intent import IntentClassifier, RESPONSES, rejected
from multilingual import LanguageMode, LANGUAGES, COMMANDS
from speech import WhisperTranscriber, MAX_AUDIO_BYTES, decode_wav

logger = logging.getLogger("drivesense.voice")


class TextCommand(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    language: LanguageMode = "auto"


def create_app(classifier_loader=IntentClassifier.from_file, transcriber_factory=WhisperTranscriber):
    @asynccontextmanager
    async def lifespan(app):
        app.state.classifier = None
        app.state.transcriber = transcriber_factory()
        try:
            app.state.classifier = classifier_loader()
        except Exception:
            logger.exception("Intent classifier could not load; train or inspect configuration")
        yield

    app = FastAPI(title="DriveSense Voice Intelligence", version="0.4.0", lifespan=lifespan)

    def require_classifier():
        if app.state.classifier is None:
            raise HTTPException(503, "Intent classifier unavailable; run train_classifier.py and restart")
        return app.state.classifier

    @app.get("/")
    def home():
        return {"service": "DriveSense voice intelligence", "mode": "display-only research prototype"}

    @app.get("/health")
    def health():
        require_classifier()
        return {"status": "healthy", "device": "cpu", "intent_model": "ready",
                "speech_model": "ready" if app.state.transcriber.loaded else "loads_on_first_audio",
                "supported_intents": list(RESPONSES), "supported_languages": LANGUAGES,
                "language_modes": ["auto", *LANGUAGES], "vehicle_control": False}

    @app.get("/commands")
    def supported_commands():
        return {"commands": [{"intent": name, "response": desc,
                              "examples": {code: COMMANDS[name][code][0] for code in LANGUAGES}}
                             for name, desc in RESPONSES.items()],
                "languages": LANGUAGES, "vehicle_control": False}

    @app.post("/predict")
    def predict(request: TextCommand):
        classifier = require_classifier()
        started = perf_counter()
        try:
            result = classifier.classify(request.text, request.language)
            return {**result, "requested_language": request.language, "processing_ms": round((perf_counter()-started)*1000, 2)}
        except Exception:
            logger.exception("Text classification failed")
            raise HTTPException(500, "Text classification failed; inspect server logs")

    @app.post("/transcribe")
    def transcribe(file: UploadFile = File(...)):
        """English wake-mode transcription only; never classify or apply an intent."""
        started = perf_counter()
        try:
            data = file.file.read(MAX_AUDIO_BYTES + 1)
            if len(data) > MAX_AUDIO_BYTES:
                raise HTTPException(413, "Audio exceeds 3 MiB")
            try:
                samples = decode_wav(data)
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from exc
            if float(np.sqrt(np.mean(samples * samples))) < 0.0005:
                return {"text": "", "language": "en"}
            try:
                result = app.state.transcriber.transcribe(samples, language="en")
                return {"text": str(result.get("text", ""))[:500], "language": "en",
                        "processing_ms": round((perf_counter() - started) * 1000, 2)}
            except Exception:
                logger.exception("Wake-mode transcription unavailable")
                raise HTTPException(503, "Local speech transcription unavailable")
        finally:
            file.file.close()

    @app.post("/audio")
    def audio(file: UploadFile = File(...), language: LanguageMode = Form("auto")):
        started = perf_counter()
        try:
            classifier = require_classifier()
            data = file.file.read(MAX_AUDIO_BYTES+1)
            if len(data) > MAX_AUDIO_BYTES:
                raise HTTPException(413, "Audio exceeds 3 MiB")
            try:
                samples = decode_wav(data)
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from exc
            # A near-silent clip is not an actionable speech command.
            if float(np.sqrt(np.mean(samples*samples))) < 0.0005:
                result = rejected("", "no_audible_speech", language=language if language in LANGUAGES else "en")
                return {**result, "detected_language": None, "language_probability": None,
                        "transcript_language": None, "language_source": "none",
                        "requested_language": language, "processing_ms": round((perf_counter()-started)*1000, 2)}
            try:
                transcription = app.state.transcriber.transcribe(samples, language=language)
            except Exception:
                logger.exception("Speech transcription failed")
                raise HTTPException(503, "Speech model or transcription unavailable; inspect server logs")
            try:
                transcript_language = transcription.get("transcript_language")
                probability = transcription.get("language_probability")
                if language == "auto" and transcript_language not in LANGUAGES:
                    result = rejected(transcription["text"], "unsupported_language")
                elif language == "auto" and (not isinstance(probability, (int, float))
                                              or not np.isfinite(probability) or probability < 0.45 or probability > 1):
                    result = rejected(transcription["text"], "uncertain_language",
                                      language=transcript_language)
                elif transcript_language != (language if language != "auto" else transcription.get("detected_language")):
                    result = rejected(transcription["text"], "language_mismatch",
                                      language=language if language in LANGUAGES else "en")
                else:
                    # English auto-detected speech may contain Romanized Kannada/Hindi
                    # aliases; auto resolves exact aliases before English ML fallback.
                    mode = "auto" if language == "auto" and transcript_language == "en" else transcript_language
                    result = classifier.classify(transcription["text"], mode)
                return {**transcription, **result, "requested_language": language,
                        "processing_ms": round((perf_counter()-started)*1000, 2)}
            except Exception:
                logger.exception("Audio intent classification failed")
                raise HTTPException(500, "Intent classification failed; inspect server logs")
        finally:
            file.file.close()

    return app


app = create_app()
