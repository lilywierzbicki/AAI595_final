"""Quick-assessment screening summary. Never produces a risk percentage.

Two documented components:
1. AHA Life's Essential 8 (LE8) component points, scored only for the components whose inputs are available, using
   the published algorithm: Lloyd-Jones DM et al. Life's Essential 8. Circulation. 2022;146:e18–e43.
   doi:10.1161/CIR.0000000000001078 (Table 2). Diet and sleep are never collected here, so an official LE8 total is
   never reported.
2. A list of established cardiovascular risk factors that are present, as described by the AHA and CDC.
"""
from __future__ import annotations

from typing import Optional

from ..schemas import Completeness, Contributor, MissingInput, ModelResult, RiskCategory
from ..validation import LABELS, Normalized

MODEL_ID = "screening_summary"
MODEL_NAME = "Heart health screening summary"
MODEL_VERSION = "1.0 (LE8 components + documented risk factors)"
LE8_CITATION = "Lloyd-Jones DM et al. Circulation. 2022;146:e18–e43. doi:10.1161/CIR.0000000000001078"
RF_SOURCES = [
    {"title": "Heart Disease Risk Factors", "publisher": "CDC", "url": "https://www.cdc.gov/heart-disease/risk-factors/index.html"},
    {"title": "Coronary Heart Disease: Causes and Risk Factors", "publisher": "NHLBI",
     "url": "https://www.nhlbi.nih.gov/health/coronary-heart-disease/causes"},
]

# Physical activity categories used by the frontend (minutes of moderate-or-vigorous activity per week).
ACTIVITY_DEFINITIONS = {"low": "under 60 minutes per week", "moderate": "60–149 minutes per week", "high": "150 minutes or more per week"}


def _le8_bmi(bmi: float) -> int:
    if bmi < 25: return 100
    if bmi < 30: return 70
    if bmi < 35: return 30
    if bmi < 40: return 15
    return 0


def _le8_bp(sbp: float, dbp: Optional[float], treated: bool) -> int:
    d = dbp if dbp is not None else 0
    if sbp >= 160 or d >= 100: pts = 0
    elif sbp >= 140 or d >= 90: pts = 25
    elif sbp >= 130 or d >= 80: pts = 50
    elif sbp >= 120: pts = 75
    else: pts = 100
    return max(0, pts - 20) if treated else pts


def _le8_lipids(non_hdl: float, treated: bool) -> int:
    if non_hdl < 130: pts = 100
    elif non_hdl < 160: pts = 60
    elif non_hdl < 190: pts = 40
    elif non_hdl < 220: pts = 20
    else: pts = 0
    return max(0, pts - 20) if treated else pts


def _le8_glucose(diabetes: bool, a1c: Optional[float], fbg: Optional[float]) -> Optional[int]:
    if not diabetes:
        if a1c is not None:
            return 100 if a1c < 5.7 else 60 if a1c < 6.5 else None  # ≥6.5 without diagnosis: refer, don't score
        if fbg is not None:
            return 100 if fbg < 100 else 60 if fbg < 126 else None
        return None
    if a1c is None:
        return None
    if a1c < 7: return 40
    if a1c < 8: return 30
    if a1c < 9: return 20
    if a1c < 10: return 10
    return 0


def _le8(n: Normalized) -> tuple[list[dict], list[str]]:
    r = n.raw
    comps: list[dict] = []
    notes: list[str] = []
    if r.smoking == "never":
        comps.append({"component": "Nicotine exposure", "points": 100, "basis": "Never smoked"})
    elif r.smoking == "current":
        comps.append({"component": "Nicotine exposure", "points": 0, "basis": "Currently smokes"})
    elif r.smoking == "former":
        comps.append({"component": "Nicotine exposure", "points": None, "range": [25, 75],
                      "basis": "Former smoker: 25–75 points depending on how long ago you quit (not asked)"})
    if r.physical_activity == "high":
        comps.append({"component": "Physical activity", "points": 100, "basis": "150 or more minutes per week"})
    elif r.physical_activity == "moderate":
        comps.append({"component": "Physical activity", "points": None, "range": [60, 90], "basis": "60–149 minutes per week"})
    elif r.physical_activity == "low":
        comps.append({"component": "Physical activity", "points": None, "range": [0, 40], "basis": "Under 60 minutes per week"})
    if n.bmi is not None:
        comps.append({"component": "Body mass index", "points": _le8_bmi(n.bmi), "basis": f"BMI {n.bmi:.1f}"})
    if n.sbp is not None and r.on_bp_medication != "unknown":
        comps.append({"component": "Blood pressure", "points": _le8_bp(n.sbp, n.dbp, r.on_bp_medication == "yes"),
                      "basis": f"{n.sbp:.0f}" + (f"/{n.dbp:.0f}" if n.dbp is not None else "") + " mmHg" + (" on treatment" if r.on_bp_medication == "yes" else "")})
    if n.total_c_mg is not None and n.hdl_mg is not None and r.on_statin != "unknown":
        non_hdl = n.total_c_mg - n.hdl_mg
        comps.append({"component": "Blood lipids", "points": _le8_lipids(non_hdl, r.on_statin == "yes"),
                      "basis": f"Non-HDL cholesterol {non_hdl:.0f} mg/dL" + (" on treatment" if r.on_statin == "yes" else "")})
    if r.diabetes != "unknown":
        g = _le8_glucose(r.diabetes == "yes", n.hba1c_pct, n.glucose_mg)
        if g is not None:
            comps.append({"component": "Blood glucose", "points": g,
                          "basis": "HbA1c" if n.hba1c_pct is not None else "Fasting glucose"})
        elif r.diabetes == "no" and ((n.hba1c_pct or 0) >= 6.5 or (n.glucose_mg or 0) >= 126):
            notes.append("Your glucose or HbA1c value is in the range used to diagnose diabetes. Please discuss it with a clinician; one reading is not a diagnosis.")
    notes.append("Diet and sleep are not asked here, so the official Life's Essential 8 score (which averages all 8 components) cannot be calculated.")
    return comps, notes


def risk_factors(n: Normalized) -> list[Contributor]:
    r = n.raw
    out: list[Contributor] = []

    def add(factor, label, value, modifiable):
        out.append(Contributor(factor=factor, label=label, value_display=value, direction="increases",
                               modifiable=modifiable, magnitude=None, method="documented_rule",
                               provenance="derived" if factor == "obesity" else "user_entered"))

    if n.age is not None and n.sex is not None:
        threshold = 55 if n.sex == "female" else 45
        if n.age >= threshold:
            add("age", "Age", f"{n.age:.0f} years (risk rises from about {threshold} for {'women' if n.sex == 'female' else 'men'})", False)
    if r.family_history_cvd == "yes":
        add("family_history", "Family history of heart disease", "Reported", False)
    if r.smoking == "current":
        add("smoking", "Smoking", "Current smoker", True)
    if r.diabetes == "yes":
        add("diabetes", "Diabetes", "Reported diagnosis", True)
    if r.hypertension == "yes":
        add("hypertension", "High blood pressure", "Reported diagnosis", True)
    elif n.sbp is not None and (n.sbp >= 130 or (n.dbp or 0) >= 80):
        add("blood_pressure", "Blood pressure reading", f"{n.sbp:.0f}" + (f"/{n.dbp:.0f}" if n.dbp else "") + " mmHg (130/80 or higher)", True)
    if n.bmi is not None and n.bmi >= 30:
        add("obesity", "Body weight", f"BMI {n.bmi:.1f} (30 or higher)", True)
    if r.physical_activity == "low":
        add("inactivity", "Physical activity", "Under 60 minutes per week", True)
    if n.ldl_mg is not None and n.ldl_mg >= 160:
        add("ldl", "LDL cholesterol", f"{n.ldl_mg:.0f} mg/dL (160 or higher)", True)
    if n.egfr is not None and n.egfr < 60:
        add("kidney", "Kidney function", f"eGFR {n.egfr:.0f} (below 60)", False)
    return out


KEY_FIELDS = ["age", "sex", "smoking", "diabetes", "hypertension", "familyHistoryCvd", "physicalActivity", "heightCm"]


def completeness(n: Normalized) -> Completeness:
    r = n.raw
    missing = []
    if n.age is None: missing.append("age")
    if n.sex is None: missing.append("sex")
    for f, v in [("smoking", r.smoking), ("diabetes", r.diabetes), ("hypertension", r.hypertension),
                 ("familyHistoryCvd", r.family_history_cvd), ("physicalActivity", r.physical_activity)]:
        if v == "unknown": missing.append(f)
    if n.bmi is None: missing.append("heightCm")
    answered = len(KEY_FIELDS) - len(missing)
    eligible = n.age is not None and answered >= 4
    reasons = [] if eligible else ["Age and at least four of the core questions are needed for a meaningful summary."]
    return Completeness(eligible=eligible, missing=missing, reasons=reasons)


def predict(n: Normalized, prevent_available: bool) -> ModelResult:
    comp = completeness(n)
    comps, notes = _le8(n)
    rfs = risk_factors(n)
    missing = [MissingInput(field=f, label=LABELS.get(f if f != "heightCm" else "bmi", f),
                            impact="Answering this would make the summary more complete.") for f in comp.missing]

    if not comp.eligible:
        category = RiskCategory(id="insufficient", label="Insufficient information",
                                thresholds="At least age plus four of the core questions are needed.", source="Application rule")
    elif prevent_available:
        category = None  # the PREVENT result carries the category
    else:
        category = RiskCategory(
            id="insufficient", label="Insufficient information for a risk estimate",
            thresholds="A quantitative estimate needs a validated equation with all of its inputs (for example blood pressure, cholesterol, and kidney function for PREVENT).",
            source="Application rule; see AHA PREVENT eligibility")

    interp = []
    if comp.eligible:
        if rfs:
            interp.append(f"You reported {len(rfs)} established risk factor{'s' if len(rfs) != 1 else ''} for cardiovascular disease. Each one adds to risk, and several together add up.")
        else:
            interp.append("You did not report any of the major established risk factors this summary checks for. That is encouraging, but it does not rule out heart disease.")
        if not prevent_available:
            interp.append("This summary does not estimate a percentage. Adding blood pressure, cholesterol, and kidney test results in the optional numbers section allows a validated estimate (PREVENT) for ages 30–79.")
    interp.extend(notes)

    steps = ["A routine check-up can measure blood pressure, cholesterol, and blood sugar, which are the numbers that matter most for an accurate estimate."]
    if any(c.factor == "smoking" for c in rfs):
        steps.append("Stopping smoking is one of the most effective things you can do for your heart. Free help: 1-800-QUIT-NOW (US).")
    if any(c.factor == "inactivity" for c in rfs):
        steps.append("Working up to about 150 minutes of moderate activity a week, such as brisk walking, benefits the heart.")
    if any(c.factor in ("hypertension", "blood_pressure") for c in rfs):
        steps.append("Ask your clinician about your blood pressure goal and home monitoring.")

    return ModelResult(
        model_id=MODEL_ID, model_name=MODEL_NAME, model_version=MODEL_VERSION, kind="screening_summary",
        experimental=False, prediction_type="Summary of heart-health factors (no risk percentage)",
        outcome="None: this summary does not predict an outcome. It lists established risk factors and scores available Life's Essential 8 components.",
        horizon_years=None, eligible_population="Adults 18 and over",
        eligible=comp.eligible, ineligible_reasons=comp.reasons, risk_estimate=None, risk_category=category,
        contributors=rfs, missing_inputs=missing, interpretation=interp, next_steps=steps, 
        limitations=[
            "This summary does not calculate a risk percentage and is not a validated risk model.",
            "It is based only on what you reported; it cannot detect heart disease.",
            "Life's Essential 8 component points describe heart-health behaviours and factors (0–100, higher is better); they are not a probability.",
        ],
        details={"lifesEssential8": {"citation": LE8_CITATION, "components": comps,
                                     "componentsScored": sum(1 for c in comps if c.get("points") is not None),
                                     "note": "Partial: diet and sleep not assessed; no total score reported."},
                 "riskFactorSources": RF_SOURCES, "activityDefinitions": ACTIVITY_DEFINITIONS},
    )
