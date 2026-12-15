"""The team's neural-network model (aai595_model.ipynb), served without PyTorch.

ml/train_team_mlp.py trains it exactly as the notebook does and exports the preprocessing
parameters and network weights to ml/artifacts/team_mlp.json. This module re-applies them
in numpy: impute -> standardise / one-hot -> Linear(17,6) -> ReLU -> Linear(6,1) -> sigmoid.

Outcome it was trained on: coronary artery disease found on angiography (UCI `num` > 0),
in patients who had already been referred for that test. It is experimental and is never
presented as a diagnosis or as the user's own probability of disease.
"""
from __future__ import annotations

import json
import logging
import math
from functools import lru_cache
from itertools import combinations
from pathlib import Path
from typing import Any, Optional

import numpy as np

from ..config import ML_ARTIFACTS_DIR
from ..schemas import Completeness, Contributor, MissingInput, ModelResult, ResultMetrics, RiskEstimate
from ..validation import Normalized

log = logging.getLogger("heart.team_mlp")
MODEL_ID = "team_mlp_uci_experimental"
MODEL_NAME = "Team model: neural network (UCI Heart Disease)"
ARTIFACT = ML_ARTIFACTS_DIR / "team_mlp.json"

CHEST_PAIN = {"typical": "typical angina", "atypical": "atypical angina", "non_anginal": "non-anginal", "none": "asymptomatic"}
RESTING_ECG = {"normal": "normal", "st_t_abnormality": "st-t abnormality", "lv_hypertrophy": "lv hypertrophy"}

# feature -> (label, modifiable)
FEATURES = {
    "age": ("Age", False),
    "trestbps": ("Resting blood pressure (top number)", True),
    "chol": ("Total cholesterol", True),
    "thalch": ("Highest heart rate on an exercise test", False),
    "sex": ("Sex", False),
    "cp": ("Type of chest pain", False),
    "fbs": ("Fasting blood sugar over 120 mg/dL", True),
    "restecg": ("Resting ECG result", False),
    "exang": ("Chest pain brought on by exercise", False),
}
INPUT_FIELD = {"age": "age", "sex": "sex", "trestbps": "systolicBp", "chol": "totalCholesterol",
               "thalch": "maxHeartRate", "cp": "chestPainType", "fbs": "glucose", "restecg": "restingEcg",
               "exang": "symptoms"}


class TeamMLP:
    """Numpy runner for the exported network."""

    def __init__(self, path: Path):
        a = json.loads(Path(path).read_text())
        self.card = a
        self.numerical: list[str] = a["numerical"]
        self.categorical: list[str] = a["categorical"]
        self.features = self.numerical + self.categorical
        self.median = np.array(a["num_median"], float)
        self.mean = np.array(a["num_mean"], float)
        self.scale = np.array(a["num_scale"], float)
        self.most_frequent = a["cat_most_frequent"]
        self.categories = a["cat_categories"]
        self.W1, self.b1 = np.array(a["W1"], float), np.array(a["b1"], float)
        self.W2, self.b2 = np.array(a["W2"], float), np.array(a["b2"], float)
        # column block of each raw feature in the 17-wide encoded vector
        self.blocks: dict[str, list[int]] = {}
        col = 0
        for f in self.numerical:
            self.blocks[f] = [col]
            col += 1
        for f, cats in zip(self.categorical, self.categories):
            self.blocks[f] = list(range(col, col + len(cats)))
            col += len(cats)
        self.width = col
        self.background = np.stack([self.encode(r) for r in a["background"]])

    @staticmethod
    def _missing(v: Any) -> bool:
        return v is None or (isinstance(v, float) and math.isnan(v))

    def encode(self, row: dict) -> np.ndarray:
        out = np.zeros(self.width)
        for i, f in enumerate(self.numerical):
            v = row.get(f)
            v = self.median[i] if self._missing(v) else float(v)
            out[self.blocks[f][0]] = (v - self.mean[i]) / self.scale[i]
        for j, f in enumerate(self.categorical):
            v = row.get(f)
            if self._missing(v):
                v = self.most_frequent[j]
            cats = self.categories[j]
            if v in cats:  # handle_unknown="ignore": unknown -> all zeros
                out[self.blocks[f][cats.index(v)]] = 1.0
        return out

    def _forward(self, X: np.ndarray) -> np.ndarray:
        h = np.maximum(X @ self.W1.T + self.b1, 0.0)
        z = (h @ self.W2.T + self.b2)[:, 0]
        return 1.0 / (1.0 + np.exp(-z))

    def probability(self, row: dict) -> float:
        return float(self._forward(self.encode(row)[None, :])[0])

    def shap(self, row: dict) -> dict[str, float]:
        """Exact interventional Shapley values over the 9 raw inputs, in probability units."""
        x = self.encode(row)
        feats = self.features
        M = len(feats)
        cache: dict[frozenset, float] = {}

        def value(S: frozenset) -> float:
            if S not in cache:
                X = self.background.copy()
                for f in S:
                    cols = self.blocks[f]
                    X[:, cols] = x[cols]
                cache[S] = float(self._forward(X).mean())
            return cache[S]

        fact = [math.factorial(k) for k in range(M + 1)]
        phi = {}
        for f in feats:
            others = [g for g in feats if g != f]
            total = 0.0
            for k in range(M):
                w = fact[k] * fact[M - k - 1] / fact[M]
                for S in combinations(others, k):
                    s = frozenset(S)
                    total += w * (value(s | {f}) - value(s))
            phi[f] = total
        return phi


@lru_cache(maxsize=1)
def _runner() -> Optional[TeamMLP]:
    if not ARTIFACT.exists():
        return None
    try:
        return TeamMLP(ARTIFACT)
    except Exception:  # noqa: BLE001
        log.exception("team model failed to load")
        return None


def status() -> str:
    return "ready" if _runner() is not None else "unavailable"


def card() -> dict:
    r = _runner()
    return r.card if r else {}


def to_row(n: Normalized) -> tuple[dict, list[str]]:
    """Map the website's answers onto the notebook's columns. Returns (row, inputs left to the model's fill-in)."""
    r = n.raw
    exang: Optional[bool]
    # Typical angina is, by definition, chest pain brought on by exertion and relieved by rest.
    if "chest_pain_exertion" in r.symptoms or r.chest_pain_type == "typical":
        exang = True
    elif r.chest_pain_type == "none":
        exang = False
    else:
        exang = None
    row = {
        "age": n.age,
        "trestbps": n.sbp,
        "chol": n.total_c_mg,
        "thalch": r.max_heart_rate,
        "sex": {"male": "Male", "female": "Female"}.get(n.sex or ""),
        "cp": CHEST_PAIN.get(r.chest_pain_type or ""),
        "fbs": (n.glucose_mg > 120) if n.glucose_mg is not None else None,
        "restecg": RESTING_ECG.get(r.resting_ecg or ""),
        "exang": exang,
    }
    filled = [f for f, v in row.items() if v is None]
    return row, filled


def eligibility(n: Normalized) -> tuple[Completeness, list[MissingInput]]:
    reasons, missing = [], []
    if status() != "ready":
        reasons.append("The team model has not been trained on this server (run backend/ml/train_team_mlp.py).")
    if n.age is None:
        missing.append(MissingInput(field="age", label="Age", impact="Required by the team model."))
    if n.sex is None:
        missing.append(MissingInput(field="sex", label="Sex assigned at birth", impact="Required by the team model."))
    if n.age is not None and not (28 <= n.age <= 77):
        reasons.append("The team model only saw patients aged 28 to 77.")
    return Completeness(eligible=not reasons and not missing, missing=[m.field for m in missing], reasons=reasons), missing


def _display(f: str, row: dict) -> str:
    v = row[f]
    if v is None:
        return "not answered, filled in"
    return {
        "age": lambda: f"{v:.0f} years", "trestbps": lambda: f"{v:.0f} mmHg", "chol": lambda: f"{v:.0f} mg/dL",
        "thalch": lambda: f"{v:.0f} bpm", "sex": lambda: v, "cp": lambda: v.capitalize(),
        "fbs": lambda: "Yes" if v else "No", "restecg": lambda: v.upper() if v == "st-t abnormality" else v.capitalize(),
        "exang": lambda: "Yes" if v else "No",
    }[f]()


LIMITATIONS = [
    "Experimental class project model. It is not clinically validated and must not be used to make health decisions.",
    "It was trained on 920 patients from the 1980s who had ALREADY been referred for an angiogram because doctors suspected heart disease, so it does not describe the general public.",
    "In that data, many patients with no chest pain still had disease (they were referred for other reasons), so the model can score people without symptoms higher than you might expect.",
    "Any answer you skip is filled in with the most typical value from the training data, which makes the score less specific to you.",
    "Factor contributions (SHAP) show how the model combined your answers; they are associations, not causes.",
]


def predict(n: Normalized) -> ModelResult:
    c = card()
    comp, missing = eligibility(n)
    base = dict(
        model_id=MODEL_ID, model_name=MODEL_NAME, model_version=c.get("model_version", "untrained"),
        kind="experimental_ml", experimental=True,
        prediction_type="Experimental team model: how closely your answers match patients whose angiogram found coronary artery disease",
        outcome="Coronary artery disease on angiography (UCI num > 0: at least one major vessel narrowed by more than 50%), among patients referred for angiography.",
        horizon_years=None,
        eligible_population="Adults aged 28–77 like those referred for coronary angiography in Cleveland, Budapest, Zurich/Basel and Long Beach (1981–1988).",
        limitations=LIMITATIONS,
    )
    if not comp.eligible:
        return ModelResult(**base, eligible=False, ineligible_reasons=comp.reasons, missing_inputs=missing,
                           interpretation=["The team model was not run for this assessment."])

    runner = _runner()
    row, filled = to_row(n)
    p = runner.probability(row)
    contributors: list[Contributor] = []
    try:
        for f, v in runner.shap(row).items():
            label, modifiable = FEATURES[f]
            contributors.append(Contributor(
                factor=f, label=label, value_display=_display(f, row),
                direction="increases" if v > 0.01 else "decreases" if v < -0.01 else "neutral",
                modifiable=modifiable, magnitude=round(v, 4), method="shap",
                provenance="derived" if f in ("fbs", "exang") or row[f] is None else "user_entered"))
        contributors.sort(key=lambda x: -abs(x.magnitude or 0))
    except Exception:  # noqa: BLE001
        log.exception("team model SHAP failed")

    test = c.get("metrics", {}).get("test", {})
    filled_missing = [MissingInput(field=INPUT_FIELD[f], label=FEATURES[f][0],
                                   impact="Not answered, so the model used the most typical value from its training data.")
                      for f in filled]
    interp = [
        f"The team's neural network gives your answers a score of {p * 100:.0f}%. "
        f"Higher means your answers look more like the patients in its training data whose angiogram found narrowed heart arteries.",
        "It is not your chance of having heart disease, and it cannot see inside your heart.",
    ]
    if filled:
        interp.append(f"{len(filled)} of its 9 inputs were not answered and were filled in with typical values.")
    return ModelResult(
        **base, eligible=True,
        risk_estimate=RiskEstimate(value=round(p, 4), display=f"{p * 100:.0f}%"),
        risk_category=None, contributors=contributors, missing_inputs=filled_missing,
        interpretation=interp,
        next_steps=["Treat this as a class-project demonstration. For decisions, use a validated estimate and talk to a clinician."],
        educational_topics=[],
        metrics=ResultMetrics(
            auroc=test.get("auroc"), auprc=test.get("auprc"), brier=test.get("brier"),
            ci_note=(f"Held-out test set ({test.get('n')} patients): accuracy {test.get('accuracy')}, AUROC {test.get('auroc')} "
                     f"(95% CI {test.get('auroc_95ci')}), sensitivity {test.get('recall_sensitivity')}, specificity {test.get('specificity')}.") if test else None,
        ),
        details={"architecture": c.get("architecture"), "sourceNotebook": c.get("source_notebook"),
                 "inputsFilledIn": filled, "shapNote": "SHAP values are in probability units (0.10 = 10 percentage points) relative to an average training patient."},
    )
