from __future__ import annotations

from pathlib import Path
from typing import Any
import joblib
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline

MODEL_PATH = Path(__file__).resolve().parent.parent / "models" / "authority_classifier.joblib"


def train_authority_model(documents: list[dict[str, Any]], messages: list[dict[str, Any]]) -> dict[str, Any]:
    """
    Trains a scikit-learn TF-IDF + LogisticRegression classifier on the uploaded
    dataset to distinguish Authoritative (Approved) records vs Draft/Unapproved/
    Reference/Chat noise.
    """
    texts: list[str] = []
    labels: list[str] = []

    for d in documents:
        body = f"{d.get('title', '')} {d.get('body', '')}".strip()
        status = d.get("status")
        if body and status:
            texts.append(body)
            labels.append(status)

    for m in messages:
        body = (m.get("body") or "").strip()
        if body:
            texts.append(body)
            labels.append("ChatNoise")

    unique_labels = sorted(set(labels))
    if len(texts) < 6 or len(unique_labels) < 2:
        return {"trained": False, "reason": "Not enough labeled records to train classifier", "samples": len(texts)}

    pipeline = Pipeline([
        ("tfidf", TfidfVectorizer(ngram_range=(1, 2), max_features=3000)),
        ("clf", LogisticRegression(max_iter=500, class_weight="balanced")),
    ])
    pipeline.fit(texts, labels)

    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(pipeline, MODEL_PATH)

    return {
        "trained": True,
        "samples": len(texts),
        "classes": unique_labels,
        "model_path": str(MODEL_PATH),
    }


def predict_authority(text: str) -> dict[str, Any]:
    if not MODEL_PATH.exists():
        # Heuristic fallback prior to training
        low = text.lower()
        if "final revision:" in low or "approved as" in low:
            return {"predicted_status": "Approved", "confidence": 0.92}
        if "not approved" in low or "not signed off" in low:
            return {"predicted_status": "Unapproved", "confidence": 0.88}
        if "initial proposal:" in low:
            return {"predicted_status": "Draft", "confidence": 0.85}
        return {"predicted_status": "Reference", "confidence": 0.65}

    pipeline: Pipeline = joblib.load(MODEL_PATH)
    pred = pipeline.predict([text])[0]
    probs = pipeline.predict_proba([text])[0]
    confidence = float(max(probs))
    return {"predicted_status": str(pred), "confidence": round(confidence, 4)}
