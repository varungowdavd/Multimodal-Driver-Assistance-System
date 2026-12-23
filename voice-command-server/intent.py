"""Sentence embeddings and a locally trained multinomial logistic-regression classifier."""
import json
import re
from pathlib import Path
from threading import Lock

import numpy as np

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
LABELS = set(RESPONSES) | {UNKNOWN}
MIN_CONFIDENCE = 0.45
MIN_MARGIN = 0.12
GUARD = re.compile(r"\b(?:not|never|don't|dont|do not|and|then|also|without|unless|instead)\b", re.I)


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


def rejected(text, reason, score=None, margin=None):
    return {"text": text, "intent": UNKNOWN, "accepted": False,
            "score": score, "margin": margin, "reason": reason,
            "response": "Command not recognized. Please use one supported command.",
            "executed": False}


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

    def classify(self, text):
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
            return rejected(text, "unsupported_or_uncertain", score, margin)
        return {
            "text": text, "intent": intent, "accepted": True,
            "score": score, "margin": margin,
            "response": RESPONSES[intent], "executed": False,
        }
