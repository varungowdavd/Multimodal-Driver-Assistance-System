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
from speech import decode_wav, WhisperTranscriber
from multilingual import COMMANDS, ALIASES, LANGUAGES, normalize as normalize_phrase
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

    def transcribe(self, audio, language="auto"):
        if self.fail:
            raise RuntimeError("synthetic failure")
        self.loaded = True
        return {"text": "play a song", "detected_language": "en" if language == "auto" else None,
                "language_probability": .99 if language == "auto" else None,
                "transcript_language": "en" if language == "auto" else language,
                "language_source": "detected" if language == "auto" else "selected"}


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

    def test_legacy_model_evaluation_excludes_new_command_grammar(self):
        c = mock_classifier()
        self.assertEqual(c.classify("Turn on the headlights")["intent"], "lights_on")
        self.assertEqual(c.classify_embedding("Turn on the headlights")["intent"], "unknown")

    def test_training_and_eval_data_disjoint(self):
        train, test = load_examples("train.json"), load_examples("evaluation.json")
        self.assertEqual(len(train), 94)
        self.assertEqual(len(test), 24)
        self.assertFalse({normalized(r["text"]) for r in train} & {normalized(r["text"]) for r in test})
        self.assertEqual(set(r["intent"] for r in train), LABELS)

    def test_every_intent_has_native_and_roman_aliases(self):
        classifier = mock_classifier()
        with patch.object(classifier, "probabilities", side_effect=AssertionError("Exact command invoked English model")):
            for intent, variants in COMMANDS.items():
                self.assertEqual(set(variants), set(LANGUAGES))
                for lang, phrases in variants.items():
                    for text in phrases:
                        for mode in ("auto", lang):
                            result = classifier.classify(text, mode)
                            self.assertEqual(result["intent"], intent, (text, mode))
                            self.assertTrue(result["accepted"], (text, mode))
                            self.assertEqual(result["recognition_method"], "exact_command")
                            self.assertEqual(result["command_language"], lang)
                            self.assertIsNone(result["score"])
                            self.assertFalse(result["executed"])
                            self.assertEqual(result["canonical_command"], variants["en"][0])
        self.assertGreater(len(ALIASES), 200)

    def test_unicode_whitespace_and_politeness(self):
        c = mock_classifier()
        for text, intent in [
            ("   ದಯವಿಟ್ಟು ಎಡ ಬಾಗಿಲು  ಮುಚ್ಚಿ. ", "left_door_close"),
            ("कृपया लाइट चालू करो।", "lights_on"),
            ("HEADLIGHT ON MADI!", "lights_on"),
            ("ಎಸಿ ಆನ್ ಮಾಡಿ", "air_conditioning_on"),
            ("AC बंद करो।", "air_conditioning_off"),
            ("ಹೆಡ್‌ಲೈಟ್ ಆನ್ ಮಾಡಿ", "lights_on"),
        ]:
            self.assertEqual(c.classify(text)["intent"], intent, text)

    def test_local_negation_compounds_and_missing_side_rejected(self):
        classifier = mock_classifier()
        with patch.object(classifier, "probabilities", side_effect=AssertionError("Unexpected ML fallback")):
            for text, language in [
                ("ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಬೇಡಿ", "auto"),
                ("ಲೈಟ್ ಆನ್ ಮಾಡಿ ಮತ್ತು ಎಸಿ ಆಫ್ ಮಾಡಿ", "auto"),
                ("ಬಾಗಿಲು ತೆರೆಯಿರಿ", "kn"),
                ("बायाँ दरवाज़ा मत खोलो", "hi"),
                ("लाइट चालू करो और एसी बंद करो", "hi"),
                ("दरवाजा खोलो", "auto"),
                ("left door close madi beda", "auto"),
                ("light on karo nahi", "auto"),
                ("left door close madi right door open madi", "auto"),
                ("left door close madi", "hi"),
                ("ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ", "en"),
                ("ಲೈಟ್ चालू करो", "auto"),
                ("ferme la porte", "kn"),
            ]:
                result = classifier.classify(text, language)
                self.assertFalse(result["accepted"], (text, language))
                self.assertFalse(result["executed"])

    def test_english_shortcuts_in_selected_local_language(self):
        for language in ("kn", "hi"):
            result = mock_classifier().classify("Close left door", language)
            self.assertEqual(result["intent"], "left_door_close")
            self.assertEqual(result["response_language"], language)
            self.assertEqual(result["command_language"], "en")

    def test_whisper_uses_original_language_and_does_not_invent_probability(self):
        class FakeWhisper:
            def __init__(self):
                self.kwargs = []
            def transcribe(self, audio, **kwargs):
                from types import SimpleNamespace
                self.kwargs.append(kwargs)
                return [SimpleNamespace(text=" ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ ")], SimpleNamespace(language="kn", language_probability=.73)
        t = WhisperTranscriber()
        t.model = FakeWhisper()
        auto = t.transcribe(np.ones(16000), language="auto")
        forced = t.transcribe(np.ones(16000), language="kn")
        self.assertEqual(auto["text"], "ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ")
        self.assertEqual(auto["detected_language"], "kn")
        self.assertEqual(auto["language_probability"], .73)
        self.assertEqual(forced["transcript_language"], "kn")
        self.assertIsNone(forced["language_probability"])
        self.assertIsNone(forced["detected_language"])
        self.assertEqual(forced["language_source"], "selected")
        self.assertEqual([x["task"] for x in t.model.kwargs], ["transcribe", "transcribe"])
        self.assertEqual([x["language"] for x in t.model.kwargs], [None, "kn"])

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

    def upload(self, data, language="auto"):
        return self.client.post("/audio", data={"language": language},
                                files={"file": ("command.wav", data, "audio/wav")})

    def test_wake_transcription_forces_english_without_classification(self):
        seen = []
        self.speech.transcribe = lambda audio, language="auto": seen.append(language) or {
            "text": "Hey DriveSense, turn on headlights", "transcript_language": language
        }
        result = self.client.post("/transcribe", files={"file": ("wake.wav", wave_bytes(), "audio/wav")})
        self.assertEqual(result.status_code, 200)
        self.assertEqual(seen, ["en"])
        self.assertEqual(result.json()["text"], "Hey DriveSense, turn on headlights")
        self.assertNotIn("intent", result.json())
        self.assertNotIn("accepted", result.json())

    def test_wake_transcription_rejects_invalid_and_skips_silence(self):
        def unexpected(*args, **kwargs):
            self.fail("Silence/invalid WAV must not invoke transcription")
        self.speech.transcribe = unexpected
        for data, expected in [(b"bad", 422), (wave_bytes(silent=True), 200)]:
            response = self.client.post("/transcribe", files={"file": ("wake.wav", data, "audio/wav")})
            self.assertEqual(response.status_code, expected)
            if expected == 200:
                self.assertEqual(response.json()["text"], "")

    def test_health_and_list_commands(self):
        r = self.client.get("/health")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["speech_model"], "loads_on_first_audio")
        self.assertEqual(len(self.client.get("/commands").json()["commands"]), 14)
        catalog = self.client.get("/commands").json()
        self.assertEqual(set(row["intent"] for row in catalog["commands"]), set(RESPONSES))
        self.assertEqual(set(catalog["languages"]), {"en","kn","hi"})
        for row in catalog["commands"]:
            self.assertEqual(set(row["examples"]), {"en","kn","hi"})
        self.assertEqual(r.json()["language_modes"], ["auto","en","kn","hi"])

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
        self.speech.transcribe = lambda samples, language="auto": {
            "text": "Left door close.", "detected_language": "en",
            "language_probability": .98, "transcript_language": "en"
        }
        r = self.upload(wave_bytes()).json()
        self.assertEqual(r["intent"], "left_door_close")
        self.assertFalse(r["executed"])

    def test_native_text_api_and_response_language(self):
        for text, lang, expected in [
            ("ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ", "kn", "left_door_close"),
            ("लाइट चालू करो", "hi", "lights_on"),
            ("left door close madi", "auto", "left_door_close"),
            ("volume kam karo", "auto", "volume_down"),
        ]:
            r = self.client.post("/predict", json={"text": text, "language": lang})
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r.json()["intent"], expected)
            self.assertFalse(r.json()["executed"])
            self.assertEqual(r.json()["requested_language"], lang)

    def test_audio_selected_language_and_auto_native_transcript(self):
        for lang, text, intent in [
            ("kn", "ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ", "left_door_close"),
            ("hi", "लाइट चालू करो", "lights_on"),
        ]:
            for mode in ("auto", lang):
                def transcribe(samples, language="auto"):
                    self.assertEqual(language, mode)
                    return {"text": text, "detected_language": lang if mode=="auto" else None,
                            "transcript_language": lang, "language_probability": .92 if mode=="auto" else None,
                            "language_source": "detected" if mode=="auto" else "selected"}
                self.speech.transcribe = transcribe
                r = self.upload(wave_bytes(), mode)
                self.assertEqual(r.status_code, 200, r.text)
                self.assertEqual(r.json()["intent"], intent)
                self.assertEqual(r.json()["text"], text)
                self.assertEqual(r.json()["response_language"], lang)
                self.assertEqual(r.json()["requested_language"], mode)
                self.assertFalse(r.json()["executed"])
                if mode != "auto":
                    self.assertIsNone(r.json()["language_probability"])

    def test_auto_detected_english_allows_exact_romanized_command(self):
        self.speech.transcribe = lambda samples, language="auto": {
            "text": "left door close maadu", "detected_language": "en",
            "transcript_language": "en", "language_probability": .91, "language_source": "detected"
        }
        r = self.upload(wave_bytes()).json()
        self.assertEqual(r["intent"], "left_door_close")
        self.assertEqual(r["command_language"], "kn")
        self.assertEqual(r["transcript_language"], "en")
        self.assertFalse(r["executed"])

    def test_auto_uncertain_or_unsupported_language_never_applies_command(self):
        for detected, probability, reason in [
            ("kn", .22, "uncertain_language"), ("hi", None, "uncertain_language"),
            ("fr", .95, "unsupported_language"), ("en", float("nan"), "uncertain_language"),
        ]:
            # Non-finite probability is sanitized by the actual Whisper adapter;
            # here exercise the normal boundary using None instead of NaN JSON.
            self.speech.transcribe = lambda samples, language="auto": {
                "text": "Turn on AC", "detected_language": detected,
                "transcript_language": detected,
                "language_probability": probability if probability is None or np.isfinite(probability) else None,
                "language_source": "detected"
            }
            result = self.upload(wave_bytes()).json()
            self.assertFalse(result["accepted"])
            self.assertEqual(result["reason"], reason)
            self.assertFalse(result["executed"])

    def test_invalid_language_fields_rejected(self):
        self.assertEqual(self.client.post("/predict", json={"text":"Light on","language":"fr"}).status_code, 422)
        self.assertEqual(self.upload(wave_bytes(), "fr").status_code, 422)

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
