"""Sentence embeddings and a locally trained multinomial logistic-regression classifier."""
import json
import re
from pathlib import Path
from threading import Lock

import numpy as np

from multilingual import (COMMANDS, LANGUAGES, LANGUAGE_MODES, LOCAL_LATIN,
                          normalize, script_hint, exact_match, language_response,
                          rejection_message)

BASE_DIR = Path(__file__).resolve().parent
MODEL_FILE = BASE_DIR / "artifacts" / "intent_model.json"
EMBEDDING_MODEL = "sentence-transformers/all-MiniLM-L12-v2"
DIMENSIONS = 384
UNKNOWN = "unknown"
RESPONSES = {
    "volume_up": "Demo: increase audio volume.",
    "volume_down": "Demo: decrease audio volume.",
    "play_music": "Demo: play music.",
    "pause_music": "Demo: pause music.",
    "air_conditioning_on": "Demo: turn air conditioning on.",
    "air_conditioning_off": "Demo: turn air conditioning off.",
}
# Preserve compatibility with the existing trained artifact. Explicit vehicle
# controls use a strict grammar, not the small speech-embedding classifier.
LABELS = set(RESPONSES) | {UNKNOWN}
VEHICLE_RESPONSES = {
    "lights_on": "Demo: turn headlights on.",
    "lights_off": "Demo: turn headlights off.",
    "left_door_open": "Demo: open left door.",
    "left_door_close": "Demo: close left door.",
    "right_door_open": "Demo: open right door.",
    "right_door_close": "Demo: close right door.",
    "all_doors_open": "Demo: open both doors.",
    "all_doors_close": "Demo: close both doors.",
}
RESPONSES.update(VEHICLE_RESPONSES)
if set(COMMANDS) != set(RESPONSES):
    raise ValueError("Multilingual vocabulary must cover every supported intent")
VEHICLE_WORDS = re.compile(r"\b(?:lights?|headlights?|headlamps?|doors?)\b", re.I)


def vehicle_intent(text):
    # Strip only harmless boundary punctuation and polite prefixes/suffixes.
    # Match the full instruction: never infer a side, direction or extra action.
    phrase = " ".join(text.casefold().strip(" .!?").split())
    phrase = re.sub(r"^(?:(?:please|can you|could you|would you) )+", "", phrase)
    phrase = re.sub(r" please$", "", phrase)
    lights = r"(?:the )?(?:car )?(?:lights?|head\s?lights?|headlamps?)"
    for status in ("on", "off"):
        if re.fullmatch(
            rf"(?:(?:turn|switch) {status} {lights}|(?:turn|switch) {lights} {status}|{lights} {status}|{status} {lights})",
            phrase,
        ):
            return f"lights_{status}"
    for side, target in (("left", r"(?:the )?left(?: hand| side| front)? door"),
                         ("right", r"(?:the )?right(?: hand| side| front)? door"),
                         ("all", r"(?:both|all) (?:the )?doors")):
        for action in ("open", "close"):
            if re.fullmatch(rf"(?:{action} {target}|{target} {action})", phrase):
                return f"{side}_door_{action}" if side != "all" else f"all_doors_{action}"
    return None
MIN_CONFIDENCE = 0.45
MIN_MARGIN = 0.12
GUARD = re.compile(r"\b(?:not|never|don't|dont|do not|and|or|but|then|also|without|unless|instead)\b", re.I)


def load_embedder():
    from sentence_transformers import SentenceTransformer
    return SentenceTransformer(EMBEDDING_MODEL, device="cpu", trust_remote_code=False)


def embed(embedder, texts):
    matrix = np.asarray(embedder.encode(texts, normalize_embeddings=True,
                                        show_progress_bar=False), dtype=np.float64)
    if matrix.shape != (len(texts), DIMENSIONS) or not np.isfinite(matrix).all():
        raise ValueError("Embedding shape or values are invalid")
    return matrix


def train_weights(features, labels):
    from sklearn.linear_model import LogisticRegression
    estimator = LogisticRegression(C=12.0, max_iter=1000, random_state=42)
    estimator.fit(features, labels)
    return {
        "format": 1,
        "embedding_model": EMBEDDING_MODEL,
        "classes": estimator.classes_.tolist(),
        "coefficients": estimator.coef_.tolist(),
        "intercepts": estimator.intercept_.tolist(),
    }


def rejected(text, reason, score=None, margin=None, language="en"):
    return {"text": text, "intent": UNKNOWN, "accepted": False,
            "score": score, "margin": margin, "reason": reason,
            "response": rejection_message(language, reason),
            "response_language": language, "command_language": None,
            "canonical_command": None, "executed": False}


def recognized(text, intent, command_language, response_language, method="exact_command", score=None, margin=None):
    return {
        "text": text, "intent": intent, "accepted": True,
        "score": score, "margin": margin, "recognition_method": method,
        "command_language": command_language, "response_language": response_language,
        "canonical_command": COMMANDS[intent]["en"][0],
        "response": language_response(intent, response_language, RESPONSES[intent]),
        "executed": False,
    }


class IntentClassifier:
    def __init__(self, embedder, artifact):
        if artifact.get("format") != 1 or artifact.get("embedding_model") != EMBEDDING_MODEL:
            raise ValueError("Incompatible intent artifact")
        self.classes = artifact["classes"]
        if len(self.classes) != len(LABELS) or set(self.classes) != LABELS:
            raise ValueError("Invalid classifier label set")
        self.weights = np.asarray(artifact["coefficients"], dtype=np.float64)
        self.bias = np.asarray(artifact["intercepts"], dtype=np.float64)
        if (self.weights.shape != (len(LABELS), DIMENSIONS)
                or self.bias.shape != (len(LABELS),)
                or not np.isfinite(self.weights).all()
                or not np.isfinite(self.bias).all()
                or np.max(np.abs(self.weights)) > 1000
                or np.max(np.abs(self.bias)) > 1000):
            raise ValueError("Classifier parameters are invalid")
        self.embedder = embedder
        self.lock = Lock()

    @classmethod
    def from_file(cls, path=MODEL_FILE):
        if not path.is_file():
            raise FileNotFoundError("Run train_classifier.py first")
        if path.stat().st_size > 1_000_000:
            raise ValueError("Intent artifact is too large")
        artifact = json.loads(path.read_text(encoding="utf-8"))
        return cls(load_embedder(), artifact)

    def probabilities(self, texts):
        with self.lock:
            vectors = embed(self.embedder, texts)
        logits = vectors @ self.weights.T + self.bias
        p = np.exp(logits - logits.max(axis=1, keepdims=True))
        return p / p.sum(axis=1, keepdims=True)

    def classify(self, text, language="auto"):
        if language not in LANGUAGE_MODES:
            raise ValueError("Unsupported language mode")
        text = " ".join(text.strip().split())
        hint = script_hint(text)
        response_language = language if language in LANGUAGES else hint if hint in LANGUAGES else "en"
        if not text or len(text) > 500:
            return rejected(text, "empty_or_overlong_text", language=response_language)
        if hint in ("mixed", "other"):
            return rejected(text, "unsupported_language", language=response_language)
        if GUARD.search(text.replace("’", "'")):
            return rejected(text, "ambiguous_or_negated_command", language=response_language)

        match = exact_match(text, language)
        if match:
            intent, command_language = match
            return recognized(text, intent, command_language,
                              command_language if language == "auto" else response_language)

        # Explicitly selected Kannada/Hindi may use complete English vehicle
        # shortcuts; unmatched local speech must never reach the English ML
        # classifier. Auto also rejects local-script and common Roman markers.
        if hint in ("kn", "hi"):
            reason = "language_mismatch" if language not in ("auto", hint) else "unsupported_local_command"
            return rejected(text, reason, language=response_language)
        vehicle = vehicle_intent(text)
        if vehicle:
            return recognized(text, vehicle, "en", response_language)
        if language in ("kn", "hi") or LOCAL_LATIN.search(normalize(text)):
            return rejected(text, "unsupported_local_command", language=response_language)
        if VEHICLE_WORDS.search(text) or re.search(r"\bhead\s+lights?\b", text, re.I):
            return rejected(text, "unsupported_vehicle_command", language=response_language)
        return self.classify_embedding(text)

    def classify_embedding(self, text):
        """Legacy English ML path, also used by model-only held-out evaluation."""
        text = " ".join(text.strip().split())
        if not text or len(text) > 500:
            return rejected(text, "empty_or_overlong_text")
        if GUARD.search(text.replace("’", "'")):
            return rejected(text, "ambiguous_or_negated_command")
        scores = self.probabilities([text])[0]
        order = np.argsort(scores)[::-1]
        first, second = order[:2]
        score = float(scores[first])
        margin = float(score - scores[second])
        intent = self.classes[first]
        if intent == UNKNOWN or score < MIN_CONFIDENCE or margin < MIN_MARGIN:
            return rejected(text, "unsupported_or_uncertain", score, margin, "en")
        return recognized(text, intent, "en", "en",
                          method="embedding_classifier", score=score, margin=margin)
