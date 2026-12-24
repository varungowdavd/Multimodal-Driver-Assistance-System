"""Local DriveSense voice-command API; results are display-only."""
import logging
from contextlib import asynccontextmanager
from time import perf_counter

import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile
from pydantic import BaseModel, Field
from intent import IntentClassifier, RESPONSES, rejected
from speech import WhisperTranscriber, MAX_AUDIO_BYTES, decode_wav

logger = logging.getLogger("drivesense.voice")


class TextCommand(BaseModel):
    text: str = Field(min_length=1, max_length=500)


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

    app = FastAPI(title="DriveSense Voice Intelligence", version="0.3.1", lifespan=lifespan)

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
                "supported_intents": list(RESPONSES), "vehicle_control": False}

    @app.get("/commands")
    def supported_commands():
        return {"commands": [{"intent": name, "response": desc} for name, desc in RESPONSES.items()],
                "vehicle_control": False}

    @app.post("/predict")
    def predict(request: TextCommand):
        classifier = require_classifier()
        started = perf_counter()
        try:
            result = classifier.classify(request.text)
            return {**result, "processing_ms": round((perf_counter()-started)*1000, 2)}
        except Exception:
            logger.exception("Text classification failed")
            raise HTTPException(500, "Text classification failed; inspect server logs")

    @app.post("/audio")
    def audio(file: UploadFile = File(...)):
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
                result = rejected("", "no_audible_speech")
                return {**result, "detected_language": None, "language_probability": None,
                        "transcript_language": "en", "processing_ms": round((perf_counter()-started)*1000, 2)}
            try:
                transcription = app.state.transcriber.transcribe(samples)
            except Exception:
                logger.exception("Speech transcription failed")
                raise HTTPException(503, "Speech model or transcription unavailable; inspect server logs")
            try:
                result = classifier.classify(transcription["text"])
                return {**transcription, **result, "processing_ms": round((perf_counter()-started)*1000, 2)}
            except Exception:
                logger.exception("Audio intent classification failed")
                raise HTTPException(500, "Intent classification failed; inspect server logs")
        finally:
            file.file.close()

    return app


app = create_app()
