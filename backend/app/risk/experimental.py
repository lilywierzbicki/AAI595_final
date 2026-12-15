"""Experimental NHANES model: model loading, eligibility, inference and SHAP explanations."""
from __future__ import annotations

import json
import logging
import threading
from functools import lru_cache
from typing import Any

import numpy as np
import pandas as pd

from ..config import ML_ARTIFACTS_DIR
from ..schemas import Completeness, Contributor, MissingInput, ModelResult, ResultMetrics, RiskEstimate
from ..validation import LABELS, Normalized

log = logging.getLogger("heart.ml")
MODEL_ID = "nhanes_prevalent_cvd_experimental"
MODEL_NAME = "Experimental survey-based model (NHANES)"
ARTIFACT = ML_ARTIFACTS_DIR / "nhanes_cvd_experimental.joblib"
METRICS = ML_ARTIFACTS_DIR / "metrics.json"
_lock = threading.Lock()

FEATURE_LABELS = {
    "age": ("Age", False), "sex_male": ("Sex", False), "bmi": ("Body mass index", True),
    "smoking_current": ("Current smoking", True), "smoking_former": ("Former smoking", False),
    "diabetes": ("Diabetes", True), "hypertension": ("High blood pressure diagnosis", True),
    "activity_level": ("Physical activity", True),
}
ACTIVITY = {"low": 0.0, "moderate": 1.0, "high": 2.0}


@lru_cache(maxsize=1)
def _artifact() -> dict | None:
    if not ARTIFACT.exists():
        return None
    import joblib
    with _lock:
        return joblib.load(ARTIFACT)


@lru_cache(maxsize=1)
def metrics() -> dict | None:
    if not METRICS.exists():
        return None
    return json.loads(METRICS.read_text())


def status() -> str:
    try:
        return "ready" if _artifact() is not None else "unavailable"
    except Exception:  # noqa: BLE001
        log.exception("experimental model failed to load")
        return "unavailable"


def eligibility(n: Normalized) -> tuple[Completeness, list[MissingInput]]:
    r = n.raw
    missing, reasons = [], []
    if status() != "ready":
        reasons.append("The experimental model has not been trained on this server.")
    for field, ok in [("age", n.age is not None), ("sex", n.sex is not None), ("bmi", n.bmi is not None),
                      ("smoking", r.smoking != "unknown"), ("diabetes", r.diabetes != "unknown"),
                      ("hypertension", r.hypertension != "unknown"), ("physicalActivity", r.physical_activity != "unknown")]:
        if not ok:
            missing.append(MissingInput(field="heightCm" if field == "bmi" else field, label=LABELS[field],
                                        impact="Required input of the experimental model."))
    if n.age is not None and not (30 <= n.age <= 79):
        reasons.append("The experimental model was developed in adults aged 30 to 79.")
    if r.known_cvd == "yes":
        reasons.append("This model describes how common diagnosed cardiovascular disease is among people with similar answers, so it has nothing to add when you already have a diagnosis.")
    return Completeness(eligible=not missing and not reasons, missing=[m.field for m in missing], reasons=reasons), missing


def _features(n: Normalized) -> pd.DataFrame:
    r = n.raw
    row = {
        "age": n.age, "sex_male": 1.0 if n.sex == "male" else 0.0, "bmi": n.bmi,
        "smoking_current": 1.0 if r.smoking == "current" else 0.0, "smoking_former": 1.0 if r.smoking == "former" else 0.0,
        "diabetes": 1.0 if r.diabetes == "yes" else 0.0, "hypertension": 1.0 if r.hypertension == "yes" else 0.0,
        "activity_level": ACTIVITY[r.physical_activity],
    }
    return pd.DataFrame([row])[_artifact()["features"]]


def _shap(art: dict, X: pd.DataFrame) -> np.ndarray:
    """Per-feature SHAP values (log-odds space for linear and tree models)."""
    import shap
    model, bg, alg = art["model"], art["background"], art["algorithm"]
    if alg in ("logistic_regression",):
        scale, clf = model.named_steps["scale"], model.named_steps["clf"]
        ex = shap.LinearExplainer(clf, shap.maskers.Independent(scale.transform(bg), max_samples=len(bg)))
        return np.asarray(ex.shap_values(scale.transform(X)))[0]
    if alg in ("xgboost", "lightgbm", "random_forest"):
        ex = shap.TreeExplainer(model, data=bg, model_output="raw" if alg != "random_forest" else "probability")
        vals = ex.shap_values(X)
        vals = vals[1] if isinstance(vals, list) else vals
        vals = np.asarray(vals)
        return vals[0, :, 1] if vals.ndim == 3 else vals[0]
    ex = shap.KernelExplainer(lambda d: model.predict_proba(pd.DataFrame(d, columns=X.columns))[:, 1], shap.sample(bg, 50))
    return np.asarray(ex.shap_values(X, nsamples=200))[0]


def _value_display(f: str, n: Normalized) -> str:
    r = n.raw
    return {
        "age": f"{n.age:.0f} years", "sex_male": n.sex or "", "bmi": f"{n.bmi:.1f}",
        "smoking_current": "Yes" if r.smoking == "current" else "No", "smoking_former": "Yes" if r.smoking == "former" else "No",
        "diabetes": r.diabetes.capitalize(), "hypertension": r.hypertension.capitalize(),
        "activity_level": r.physical_activity.capitalize(),
    }[f]


def model_card() -> dict[str, Any]:
    m = metrics() or {}
    nh = m.get("nhanes", {})
    return nh


def predict(n: Normalized) -> ModelResult:
    card = model_card()
    comp, missing = eligibility(n)
    base = dict(
        model_id=MODEL_ID, model_name=MODEL_NAME, model_version=card.get("model_version", "untrained"),
        kind="experimental_ml", experimental=True,
        prediction_type="Experimental: how common diagnosed cardiovascular disease is among US survey participants with similar answers (not a forecast)",
        outcome=card.get("outcome", "Self-reported physician-diagnosed cardiovascular disease (cross-sectional)."),
        horizon_years=None,
        eligible_population=card.get("population", "US adults aged 30–79 (NHANES)."),
        limitations=[
            "Experimental research model. It is not clinically validated and must not be used to make health decisions.",
            "It was trained on whether survey participants had ALREADY been told they have heart disease or stroke. It does not predict future events and does not detect disease.",
            "Self-reported diagnoses miss undiagnosed disease, and the model uses only eight simple inputs.",
            "Factor contributions (SHAP) describe how the model combines inputs; they are associations, not causes.",
        ],
    )
    if not comp.eligible:
        return ModelResult(**base, eligible=False, ineligible_reasons=comp.reasons, missing_inputs=missing,
                           interpretation=["The experimental model was not run for this assessment."])

    art = _artifact()
    X = _features(n)
    p = float(art["model"].predict_proba(X)[:, 1][0])
    contributors: list[Contributor] = []
    try:
        sv = _shap(art, X)
        for f, v in zip(art["features"], sv):
            if f == "smoking_former" and n.raw.smoking != "former":
                continue
            label, modifiable = FEATURE_LABELS[f]
            contributors.append(Contributor(
                factor=f, label=label, value_display=_value_display(f, n),
                direction="increases" if v > 0.02 else "decreases" if v < -0.02 else "neutral",
                modifiable=modifiable, magnitude=round(float(v), 4), method="shap",
                provenance="derived" if f == "bmi" else "user_entered"))
        contributors.sort(key=lambda c: -abs(c.magnitude or 0))
    except Exception:  # noqa: BLE001
        log.exception("SHAP explanation failed")

    ext = card.get("external_validation", {})
    test = card.get("internal_test", {})
    metric = ResultMetrics(
        auroc=ext.get("auroc"), auprc=ext.get("auprc"), brier=ext.get("brier"),
        ci_note=(f"External validation (NHANES 2021–2023): AUROC {ext.get('auroc')} (95% CI {ext.get('auroc_ci95')}); "
                 f"internal test AUROC {test.get('auroc')} (95% CI {test.get('auroc_ci95')}).") if ext else None,
    )
    return ModelResult(
        **base, eligible=True,
        risk_estimate=RiskEstimate(value=round(p, 4), display=f"{p * 100:.0f}%"),
        risk_category=None, contributors=contributors, missing_inputs=[],
        interpretation=[
            f"Among NHANES participants with answers similar to yours, about {p * 100:.0f} in 100 reported having been diagnosed with heart disease, heart failure, or stroke.",
            "This is a research illustration of how simple risk factors cluster with existing heart disease. It is not your risk of a future event; the PREVENT estimate (when available) is the validated measure for that.",
            f"Model: {card.get('selected_algorithm', 'unknown').replace('_', ' ')}, chosen by a documented rule on validation data.",
        ],
        next_steps=["Use this only as context. For decisions, rely on a validated estimate and a conversation with a clinician."],
        educational_topics=[], metrics=metric,
        details={"algorithm": card.get("selected_algorithm"), "preprocessingVersion": card.get("preprocessing_version"),
                 "shapNote": "SHAP values are in log-odds units relative to the average training participant."},
    )
