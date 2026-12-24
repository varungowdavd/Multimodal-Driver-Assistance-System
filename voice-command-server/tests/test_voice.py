import io
import sys
import unittest
import wave
from pathlib import Path
from unittest.mock import patch
import numpy as np
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import create_app
from intent import IntentClassifier, LABELS, DIMENSIONS, EMBEDDING_MODEL, train_weights, RESPONSES
from speech import decode_wav
from train_classifier import load_examples, normalized

CLASSES = sorted(LABELS)


class SyntheticEncoder:
    def encode(self, texts, **kwargs):
        matrix = np.zeros((len(texts), DIMENSIONS))
        for i, text in enumerate(texts):
            label = {"turn the volume up": "volume_up",
                     "play a song": "play_music",
                     "turn off ac": "air_conditioning_off"}.get(text.lower())
            if label:
                matrix[i, CLASSES.index(label)] = 1.0
        return matrix


def mock_classifier():
    weights = np.zeros((len(CLASSES), DIMENSIONS))
    for i in range(len(CLASSES)):
        weights[i, i] = 6.0
    return IntentClassifier(SyntheticEncoder(), {
        "format": 1, "embedding_model": EMBEDDING_MODEL,
        "classes": CLASSES, "coefficients": weights.tolist(),
        "intercepts": [0.0]*len(CLASSES),
    })


class SyntheticSpeech:
    loaded = False
    fail = False

    def transcribe(self, audio):
        if self.fail:
            raise RuntimeError("synthetic failure")
        self.loaded = True
        return {"text": "play a song", "detected_language": "en",
                "language_probability": .99, "transcript_language": "en"}


def wave_bytes(rate=16000, seconds=1, silent=False, channels=1, width=2):
    signal = np.zeros((rate*seconds, channels), dtype="<i2")
    if not silent:
        signal[:] = 500
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setnchannels(channels)
        wav.setsampwidth(width)
        wav.setframerate(rate)
        wav.writeframes(signal.tobytes())
    return buf.getvalue()


class ModelTests(unittest.TestCase):
    def test_supported_command(self):
        result = mock_classifier().classify("turn the volume up")
        self.assertEqual(result["intent"], "volume_up")
        self.assertTrue(result["accepted"])
        self.assertFalse(result["executed"])

    def test_low_confidence_rejection(self):
        result = mock_classifier().classify("do something else")
        self.assertEqual(result["intent"], "unknown")
        self.assertFalse(result["accepted"])

    def test_negation_and_multi_intent_rejection(self):
        for text in ["do not play a song", "play a song and turn off AC"]:
            self.assertEqual(mock_classifier().classify(text)["reason"], "ambiguous_or_negated_command")

    def test_real_logistic_training_on_synthetic_vectors(self):
        features = np.repeat(np.eye(DIMENSIONS)[:len(CLASSES)], 3, axis=0)
        labels = [name for name in CLASSES for _ in range(3)]
        artifact = train_weights(features, labels)
        result = IntentClassifier(SyntheticEncoder(), artifact).classify("play a song")
        self.assertEqual(result["intent"], "play_music")
        self.assertTrue(result["accepted"])

    def test_training_and_eval_data_disjoint(self):
        train, test = load_examples("train.json"), load_examples("evaluation.json")
        self.assertEqual(len(train), 94)
        self.assertEqual(len(test), 24)
        self.assertFalse({normalized(r["text"]) for r in train} & {normalized(r["text"]) for r in test})
        self.assertEqual(set(r["intent"] for r in train), LABELS)

    def test_wav_resamples_and_downmixes(self):
        decoded = decode_wav(wave_bytes(rate=48000, channels=2))
        self.assertEqual(decoded.size, 16000)
        self.assertTrue(np.isfinite(decoded).all())

    def test_invalid_wav_and_duration(self):
        for audio in [b"invalid", wave_bytes(seconds=13), wave_bytes(rate=4000)]:
            with self.assertRaises(ValueError):
                decode_wav(audio)


class VoiceAPITests(unittest.TestCase):
    def setUp(self):
        self.speech = SyntheticSpeech()
        self.client = TestClient(create_app(mock_classifier,
                                             lambda: self.speech))
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)

    def upload(self, data):
        return self.client.post("/audio", files={"file": ("command.wav", data, "audio/wav")})

    def test_health_and_list_commands(self):
        r = self.client.get("/health")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["speech_model"], "loads_on_first_audio")
        self.assertEqual(len(self.client.get("/commands").json()["commands"]), 14)
        self.assertEqual(set(r["intent"] for r in self.client.get("/commands").json()["commands"]), set(RESPONSES))

    def test_text_api(self):
        r = self.client.post("/predict", json={"text":"turn the volume up"})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["intent"], "volume_up")
        self.assertFalse(r.json()["executed"])

    def test_explicit_vehicle_commands_use_existing_artifact(self):
        for text, expected in [
            ("light on", "lights_on"), ("Turn on the headlights.", "lights_on"),
            ("Switch the lights off", "lights_off"), ("left door close", "left_door_close"),
            ("Please open the left door", "left_door_open"),
            ("right door open", "right_door_open"), ("close right door", "right_door_close"),
            ("open both doors", "all_doors_open"), ("close all doors", "all_doors_close"),
        ]:
            r = self.client.post("/predict", json={"text": text})
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r.json()["intent"], expected, text)
            self.assertTrue(r.json()["accepted"])
            self.assertFalse(r.json()["executed"])
            self.assertIsNone(r.json()["score"])
            self.assertEqual(r.json()["recognition_method"], "exact_command")

    def test_ambiguous_vehicle_commands_do_not_fall_through(self):
        for text in ["light on left door close", "open door", "do not close left door",
                     "left door close and right door open", "lights on or off", "is the left door open",
                     "left door close then play music", "turn the lights on? no"]:
            r = self.client.post("/predict", json={"text": text}).json()
            self.assertFalse(r["accepted"], text)
            self.assertEqual(r["intent"], "unknown")

    def test_transcribed_vehicle_command_uses_same_grammar(self):
        self.speech.transcribe = lambda samples: {
            "text": "Left door close.", "detected_language": "en",
            "language_probability": .98, "transcript_language": "en"
        }
        r = self.upload(wave_bytes()).json()
        self.assertEqual(r["intent"], "left_door_close")
        self.assertFalse(r["executed"])

    def test_request_validation(self):
        self.assertEqual(self.client.post("/predict", json={"text":""}).status_code, 422)
        self.assertEqual(self.client.post("/predict", json={"text":"x"*501}).status_code, 422)

    def test_audio_to_intent(self):
        r = self.upload(wave_bytes())
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["intent"], "play_music")
        self.assertFalse(r.json()["executed"])
        self.assertEqual(self.client.get("/health").json()["speech_model"], "ready")

    def test_silence_rejected_without_transcription(self):
        r = self.upload(wave_bytes(silent=True))
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.json()["accepted"])
        self.assertEqual(r.json()["reason"], "no_audible_speech")
        self.assertFalse(self.speech.loaded)

    def test_bad_file(self):
        self.assertEqual(self.upload(b"bad").status_code, 422)
        with patch("app.MAX_AUDIO_BYTES", 20):
            self.assertEqual(self.upload(wave_bytes()).status_code, 413)

    def test_speech_failure(self):
        self.speech.fail = True
        self.assertEqual(self.upload(wave_bytes()).status_code, 503)

    def test_missing_classifier(self):
        def missing():
            raise FileNotFoundError()
        with TestClient(create_app(missing, SyntheticSpeech)) as client:
            self.assertEqual(client.get("/health").status_code, 503)
            self.assertEqual(client.post("/predict", json={"text":"play a song"}).status_code, 503)


if __name__ == "__main__":
    unittest.main()
