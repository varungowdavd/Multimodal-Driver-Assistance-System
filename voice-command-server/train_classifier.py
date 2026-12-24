"""Train and evaluate on the original notebook examples plus synthetic additions."""
import json
from collections import Counter
from sklearn.metrics import classification_report, confusion_matrix, accuracy_score
from intent import BASE_DIR, MODEL_FILE, LABELS, load_embedder, embed, train_weights, IntentClassifier


def load_examples(name):
    rows = json.loads((BASE_DIR / "data" / name).read_text(encoding="utf-8"))
    if not rows or any(not isinstance(r["text"], str) or not r["text"].strip()
                    or r["intent"] not in LABELS for r in rows):
        raise ValueError(f"Invalid {name} dataset")
    return rows


def normalized(text):
    return " ".join(text.casefold().split())


def main():
    train = load_examples("train.json")
    evaluation = load_examples("evaluation.json")
    train_texts = {normalized(r["text"]) for r in train}
    eval_texts = {normalized(r["text"]) for r in evaluation}
    if train_texts & eval_texts:
        raise ValueError("Train/evaluation overlap")
    counts = Counter(r["intent"] for r in train)
    if set(counts) != LABELS:
        raise ValueError("Every intent requires training examples")
    print(f"Training examples: {len(train)}; held-out examples: {len(evaluation)}")
    print("Loading embedding model (first use may download weights)...", flush=True)
    encoder = load_embedder()
    x = embed(encoder, [r["text"] for r in train])
    artifact = train_weights(x, [r["intent"] for r in train])
    classifier = IntentClassifier(encoder, artifact)
    expected = [r["intent"] for r in evaluation]
    predicted = [classifier.classify_embedding(r["text"])["intent"] for r in evaluation]
    labels = sorted(LABELS)
    report = classification_report(expected, predicted, labels=labels,
                                   zero_division=0, output_dict=True)
    MODEL_FILE.parent.mkdir(parents=True, exist_ok=True)
    temp = MODEL_FILE.with_suffix(".tmp")
    temp.write_text(json.dumps(artifact), encoding="utf-8")
    temp.replace(MODEL_FILE)
    (MODEL_FILE.parent / "evaluation.json").write_text(json.dumps({
        "scope": "Small, synthetic held-out English ML-only commands; excludes exact multilingual grammar, not speech or road validation",
        "train_examples": len(train), "evaluation_examples": len(evaluation),
        "labels": labels, "accuracy": accuracy_score(expected, predicted),
        "classification_report": report,
        "confusion_matrix": confusion_matrix(expected, predicted, labels=labels).tolist(),
    }, indent=2), encoding="utf-8")
    print(classification_report(expected, predicted, labels=labels, zero_division=0))
    print("Saved classifier and evaluation to artifacts/.")


if __name__ == "__main__":
    main()
