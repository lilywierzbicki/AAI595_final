"""AHA PREVENT base equations (10- and 30-year total CVD, ASCVD, heart failure).

Reference: Khan SS, Matsushita K, Sang Y, et al. Development and Validation of the American Heart
Association's PREVENT Equations. Circulation. 2024;149(6):430-449. doi:10.1161/CIRCULATIONAHA.123.067626
(coefficients: Supplemental Tables S12A/S12B). Coefficients were transcribed from the MIT-licensed R package
`preventr` 0.12.2 (Martin Mayer; https://github.com/martingmayer/preventr), objects `base_10yr` and `base_30yr`,
and stored verbatim in `prevent_coefficients.json`. Variable transformations follow the paper and `preventr`.

The model is a logistic function of centred/scaled predictors: risk = exp(x) / (1 + exp(x)).
"""
from __future__ import annotations

import json
import math
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

MG_DL_PER_MMOL_CHOL = 38.67  # preventr uses mmol = mg/dL * 0.02586 (== / 38.67)
CHOL_MG_TO_MMOL = 0.02586

# Valid input ranges used by the PREVENT developers / preventr (mg/dL, mmHg, mL/min/1.73m2, kg/m2)
VALID_RANGES = {
    "age": (30, 79),
    "sbp": (90, 180),
    "total_c_mg": (130, 320),
    "hdl_c_mg": (20, 100),
    "egfr": (15, 140),
    "bmi": (18.5, 39.9),
}

OUTCOMES = {
    "total_cvd": "Total cardiovascular disease (ASCVD or heart failure)",
    "ascvd": "Atherosclerotic cardiovascular disease (coronary heart disease or stroke)",
    "heart_failure": "Heart failure",
}

# Row labels in prevent_coefficients.json -> term keys used below
TERM_LABELS = {
    "Age per 10 years": "age",
    "Age per 10 years squared": "age_squared",
    "non-HDL-C per 1 mmol/L": "non_hdl_c",
    "HDL-C per 0.3 mmol/L": "hdl_c",
    "SBP <110 per 20 mmHg": "sbp_lt_110",
    "SBP ≥110 per 20 mmHg": "sbp_gte_110",
    "Diabetes": "dm",
    "Current smoking": "smoking",
    "BMI <30, per 5 kg/m2": "bmi_lt_30",
    "BMI 30+, per 5 kg/m2": "bmi_gte_30",
    "eGFR <60, per -15 ml": "egfr_lt_60",
    "eGFR 60+, per -15 ml": "egfr_gte_60",
    "Anti-hypertensive use": "bp_tx",
    "Statin use": "statin",
    "Treated SBP ≥110 mm Hg per 20 mm Hg": "bp_tx_sbp_gte_110",
    "Treated non-HDL-C": "statin_non_hdl_c",
    "Age per 10yr * non-HDL-C per 1 mmol/L": "age_non_hdl_c",
    "Age per 10yr * HDL-C per 0.3 mmol/L": "age_hdl_c",
    "Age per 10yr * SBP ≥110 mm Hg per 20 mmHg": "age_sbp_gte_110",
    "Age per 10yr * diabetes": "age_dm",
    "Age per 10yr * current smoking": "age_smoking",
    "Age per 10yr * BMI 30+ per 5 kg/m2": "age_bmi_gte_30",
    "Age per 10yr * eGFR <60, per -15 ml": "age_egfr_lt_60",
    "Constant": "const",
}


@lru_cache(maxsize=1)
def coefficients() -> dict:
    path = Path(__file__).with_name("prevent_coefficients.json")
    raw = json.loads(path.read_text(encoding="utf-8"))
    out: dict = {}
    for horizon_key, by_model in raw["models"].items():  # base_10yr / base_30yr
        for model_col, rows in by_model.items():  # e.g. female_total_cvd
            out[(horizon_key, model_col)] = {TERM_LABELS[label]: beta for label, beta in rows.items()}
    return out


@dataclass(frozen=True)
class PreventInputs:
    age: float
    sex: str  # 'female' | 'male'
    sbp: float
    bp_tx: bool
    total_c_mg: float
    hdl_c_mg: float
    statin: bool
    dm: bool
    smoking: bool  # current smoking
    egfr: float
    bmi: float


def transformed_terms(p: PreventInputs, thirty_year: bool) -> dict[str, float]:
    """Centred/scaled predictors exactly as defined for the PREVENT base model."""
    age = (p.age - 55) / 10
    non_hdl = (p.total_c_mg - p.hdl_c_mg) * CHOL_MG_TO_MMOL - 3.5
    hdl = (p.hdl_c_mg * CHOL_MG_TO_MMOL - 1.3) / 0.3
    sbp_lt = (min(p.sbp, 110) - 110) / 20
    sbp_gte = (max(p.sbp, 110) - 130) / 20
    bmi_lt = (min(p.bmi, 30) - 25) / 5
    bmi_gte = (max(p.bmi, 30) - 30) / 5
    egfr_lt = (min(p.egfr, 60) - 60) / -15
    egfr_gte = (max(p.egfr, 60) - 90) / -15
    dm, smk, bptx, statin = float(p.dm), float(p.smoking), float(p.bp_tx), float(p.statin)
    terms = {
        "age": age,
        "non_hdl_c": non_hdl,
        "hdl_c": hdl,
        "sbp_lt_110": sbp_lt,
        "sbp_gte_110": sbp_gte,
        "dm": dm,
        "smoking": smk,
        "bmi_lt_30": bmi_lt,
        "bmi_gte_30": bmi_gte,
        "egfr_lt_60": egfr_lt,
        "egfr_gte_60": egfr_gte,
        "bp_tx": bptx,
        "statin": statin,
        "bp_tx_sbp_gte_110": bptx * sbp_gte,
        "statin_non_hdl_c": statin * non_hdl,
        "age_non_hdl_c": age * non_hdl,
        "age_hdl_c": age * hdl,
        "age_sbp_gte_110": age * sbp_gte,
        "age_dm": age * dm,
        "age_smoking": age * smk,
        "age_bmi_gte_30": age * bmi_gte,
        "age_egfr_lt_60": age * egfr_lt,
        "const": 1.0,
    }
    if thirty_year:
        terms["age_squared"] = age ** 2
    return terms


def _logistic(x: float) -> float:
    return math.exp(x) / (1 + math.exp(x))


def term_contributions(p: PreventInputs, outcome: str, years: int) -> dict[str, float]:
    """Per-term contribution (beta * value) to the log-odds, relative to the reference profile at value 0."""
    key = ("base_10yr" if years == 10 else "base_30yr", f"{p.sex}_{outcome}")
    betas = coefficients()[key]
    terms = transformed_terms(p, thirty_year=(years == 30))
    return {k: betas[k] * v for k, v in terms.items() if k in betas}


def risk(p: PreventInputs, outcome: str, years: int) -> float:
    return _logistic(sum(term_contributions(p, outcome, years).values()))


def all_risks(p: PreventInputs, include_30yr: bool) -> dict[tuple[str, int], float]:
    out: dict[tuple[str, int], float] = {}
    for outcome in OUTCOMES:
        out[(outcome, 10)] = risk(p, outcome, 10)
        if include_30yr:
            out[(outcome, 30)] = risk(p, outcome, 30)
    return out


# ---- unit conversions & derived values ----

def chol_to_mg_dl(value: float, unit: str) -> float:
    u = unit.strip().lower()
    if u in ("mg/dl", "mg"):
        return value
    if u in ("mmol/l", "mmol"):
        return value / CHOL_MG_TO_MMOL
    raise ValueError(f"unsupported cholesterol unit: {unit}")


def creatinine_to_mg_dl(value: float, unit: str) -> float:
    u = unit.strip().lower().replace("μ", "u").replace("µ", "u")
    if u in ("mg/dl", "mg"):
        return value
    if u in ("umol/l", "umol"):
        return value / 88.4
    raise ValueError(f"unsupported creatinine unit: {unit}")


def ckd_epi_2021(creatinine_mg_dl: float, age: float, sex: str) -> float:
    """Race-free CKD-EPI 2021 creatinine equation (Inker LA et al., NEJM 2021;385:1737-1749)."""
    female = sex == "female"
    k = 0.7 if female else 0.9
    a = -0.241 if female else -0.302
    ratio = creatinine_mg_dl / k
    egfr = 142 * min(ratio, 1) ** a * max(ratio, 1) ** -1.200 * 0.9938 ** age
    if female:
        egfr *= 1.012
    return egfr


def bmi(height_cm: float, weight_kg: float) -> float:
    m = height_cm / 100
    return weight_kg / (m * m)
