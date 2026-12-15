"""Wraps the PREVENT equations into a ModelResult with eligibility, categories and equation-term contributors."""
from __future__ import annotations

from ..schemas import (AdditionalEstimate, Completeness, Contributor, MissingInput, ModelResult,
                       RiskCategory, RiskEstimate)
from ..validation import LABELS, Normalized
from . import prevent

MODEL_ID = "aha_prevent_base"
MODEL_NAME = "AHA PREVENT equations (base model)"
MODEL_VERSION = "2024-base (Khan et al., Circulation 2024)"
ELIGIBLE_POPULATION = (
    "Adults aged 30–79 without known cardiovascular disease (no prior heart attack, coronary heart disease, stroke, "
    "or heart failure). Developed in more than 3 million US adults from 25 data sets (Khan et al., 2024)."
)
OUTCOME = (
    "First total cardiovascular disease event within 10 years: atherosclerotic cardiovascular disease "
    "(coronary heart disease or stroke) or heart failure."
)
PREDICTION_TYPE = "Estimated 10-year risk of total cardiovascular disease"
CITATION = "Khan SS et al. Circulation. 2024;149:430–449. doi:10.1161/CIRCULATIONAHA.123.067626"
CATEGORY_SOURCE = (
    "2026 ACC/AHA multisociety Guideline on the Management of Dyslipidemia (JACC, March 2026): 10-year PREVENT-ASCVD "
    "risk <3% low, 3% to <5% borderline, 5% to <10% intermediate, ≥10% high"
)
CATEGORY_MAPPING = (
    "Category uses the 10-year PREVENT-ASCVD estimate. Lower = guideline 'low' (<3%); Elevated = guideline "
    "'borderline' or 'intermediate' (3% to <10%); Higher = guideline 'high' (≥10%)."
)

REQUIRED = ["age", "sex", "knownCvd", "systolicBp", "totalCholesterol", "hdl", "diabetes", "smoking",
            "onBpMedication", "onStatin", "egfr"]


def _pct(v: float) -> str:
    return f"{v * 100:.1f}%"


def eligibility(n: Normalized) -> tuple[Completeness, list[MissingInput]]:
    r = n.raw
    missing: list[MissingInput] = []
    reasons: list[str] = []

    def need(field: str, impact: str = "Required by the PREVENT equations."):
        missing.append(MissingInput(field=field, label=LABELS[field], impact=impact))

    if n.age is None:
        need("age")
    elif not (30 <= n.age <= 79):
        reasons.append("PREVENT is only validated for ages 30 to 79.")
    if n.sex is None:
        need("sex", "PREVENT uses separate equations for females and males.")
    if r.known_cvd == "yes":
        reasons.append("PREVENT estimates risk of a first cardiovascular event, so it does not apply to people who "
                       "already have diagnosed cardiovascular disease. Your care team is the right source for guidance.")
    elif r.known_cvd == "unknown":
        need("knownCvd", "PREVENT only applies to people without diagnosed cardiovascular disease.")
    if n.sbp is None:
        need("systolicBp")
    elif not (90 <= n.sbp <= 180):
        reasons.append("PREVENT accepts systolic blood pressure between 90 and 180 mmHg.")
    if n.total_c_mg is None:
        need("totalCholesterol")
    elif not (130 <= n.total_c_mg <= 320):
        reasons.append("PREVENT accepts total cholesterol between 130 and 320 mg/dL (3.36–8.28 mmol/L).")
    if n.hdl_mg is None:
        need("hdl")
    elif not (20 <= n.hdl_mg <= 100):
        reasons.append("PREVENT accepts HDL cholesterol between 20 and 100 mg/dL (0.52–2.59 mmol/L).")
    if r.diabetes == "unknown":
        need("diabetes")
    if r.smoking == "unknown":
        need("smoking")
    if r.on_bp_medication == "unknown":
        need("onBpMedication")
    if r.on_statin == "unknown":
        need("onStatin")
    if n.egfr is None:
        need("egfr", "Kidney function (eGFR, or creatinine to estimate it) is required by PREVENT.")
    elif not (15 <= n.egfr <= 140):
        reasons.append("PREVENT accepts eGFR between 15 and 140 mL/min/1.73m².")

    eligible = not missing and not reasons
    return Completeness(eligible=eligible, missing=[m.field for m in missing], reasons=reasons), missing


FACTOR_TERMS = {
    "age": (["age", "age_squared"], "Age", False),
    "cholesterol": (["non_hdl_c", "hdl_c", "statin_non_hdl_c", "age_non_hdl_c", "age_hdl_c", "statin"], "Cholesterol", True),
    "blood_pressure": (["sbp_lt_110", "sbp_gte_110", "bp_tx", "bp_tx_sbp_gte_110", "age_sbp_gte_110"], "Blood pressure", True),
    "diabetes": (["dm", "age_dm"], "Diabetes", True),
    "smoking": (["smoking", "age_smoking"], "Smoking", True),
    "kidney": (["egfr_lt_60", "egfr_gte_60", "age_egfr_lt_60"], "Kidney function", False),
}


def _contributors(p: prevent.PreventInputs, n: Normalized) -> list[Contributor]:
    contrib = prevent.term_contributions(p, "total_cvd", 10)
    values = {
        "age": f"{n.age:.0f} years",
        "cholesterol": f"Total {n.total_c_mg:.0f} mg/dL, HDL {n.hdl_mg:.0f} mg/dL" + (" (on a statin)" if p.statin else ""),
        "blood_pressure": f"{n.sbp:.0f} mmHg systolic" + (" (on treatment)" if p.bp_tx else ""),
        "diabetes": "Yes" if p.dm else "No",
        "smoking": "Current smoker" if p.smoking else ("Former smoker" if n.raw.smoking == "former" else "Does not smoke"),
        "kidney": f"eGFR {n.egfr:.0f}" + (" (estimated from creatinine)" if n.egfr_derived else ""),
    }
    out = []
    for factor, (terms, label, modifiable) in FACTOR_TERMS.items():
        mag = sum(contrib.get(t, 0.0) for t in terms)
        direction = "increases" if mag > 0.05 else "decreases" if mag < -0.05 else "neutral"
        out.append(Contributor(
            factor=factor, label=label, value_display=values[factor], direction=direction, modifiable=modifiable,
            magnitude=round(mag, 3), method="equation_term",
            provenance="derived" if factor == "kidney" and n.egfr_derived else "user_entered",
        ))
    out.sort(key=lambda c: -abs(c.magnitude or 0))
    return out


def _category(ascvd10: float, n: Normalized) -> RiskCategory:
    if n.ldl_mg is not None and n.ldl_mg >= 190:
        return RiskCategory(id="higher", label="Higher estimated risk",
                            thresholds="LDL cholesterol of 190 mg/dL or more is managed as a high-priority group regardless of the calculated estimate. " + CATEGORY_MAPPING,
                            source=CATEGORY_SOURCE)
    if ascvd10 < 0.03:
        cid, label = "lower", "Lower estimated risk"
    elif ascvd10 < 0.10:
        cid, label = "elevated", "Elevated estimated risk"
    else:
        cid, label = "higher", "Higher estimated risk"
    return RiskCategory(id=cid, label=label, thresholds=CATEGORY_MAPPING, source=CATEGORY_SOURCE)


LIMITATIONS = [
    "PREVENT estimates the chance of a future event across a population of people like you; it cannot say what will happen to you.",
    "It does not detect existing heart disease, blocked arteries, valve problems, or rhythm problems, and it cannot locate anything in your heart.",
    "This is the base model. Optional PREVENT add-ons (urine albumin, HbA1c, social deprivation index) are not used here.",
    "Results depend on the accuracy of the numbers you entered. Recent clinic or lab values are best.",
    "Estimates were developed in US adults and may be less accurate in other populations.",
]


def predict(n: Normalized) -> ModelResult:
    comp, missing = eligibility(n)
    base = dict(
        model_id=MODEL_ID, model_name=MODEL_NAME, model_version=MODEL_VERSION, kind="validated_equation",
        experimental=False, prediction_type=PREDICTION_TYPE, outcome=OUTCOME, horizon_years=10,
        eligible_population=ELIGIBLE_POPULATION, limitations=LIMITATIONS,
    )
    if not comp.eligible:
        not_applicable = n.raw.known_cvd == "yes" or (n.age is not None and not (30 <= n.age <= 79))
        return ModelResult(
            **base, eligible=False, ineligible_reasons=comp.reasons, missing_inputs=missing,
            risk_category=None if not_applicable else RiskCategory(
                id="insufficient", label="Insufficient information",
                thresholds="A PREVENT estimate needs every required input within the equation's valid ranges.",
                source=CITATION),
            interpretation=[
                "A PREVENT estimate could not be calculated from the information provided, so no percentage is shown."
            ] + ([f"Missing: {', '.join(m.label for m in missing)}."] if missing else []),
            next_steps=["Ask your clinician or pharmacist for recent blood pressure, cholesterol, and kidney function results, then add them in the optional numbers at the end of the questions."]
            if missing and not not_applicable else
            ["Talk to your clinician about your heart health; they can choose an assessment that fits your situation."],
        )

    r = n.raw
    p = prevent.PreventInputs(
        age=n.age, sex=n.sex, sbp=n.sbp, bp_tx=r.on_bp_medication == "yes", total_c_mg=n.total_c_mg,
        hdl_c_mg=n.hdl_mg, statin=r.on_statin == "yes", dm=r.diabetes == "yes", smoking=r.smoking == "current",
        egfr=n.egfr, bmi=n.bmi if n.bmi is not None else 25.0,
    )
    include_30 = n.age <= 59
    risks = prevent.all_risks(p, include_30yr=include_30)
    hf_ok = n.bmi is not None and 18.5 <= n.bmi <= 39.9
    total10, ascvd10 = risks[("total_cvd", 10)], risks[("ascvd", 10)]

    extra = [AdditionalEstimate(label="10-year atherosclerotic cardiovascular disease (heart attack or stroke)",
                                value=round(ascvd10, 4), display=_pct(ascvd10), horizon_years=10)]
    if hf_ok:
        extra.append(AdditionalEstimate(label="10-year heart failure", value=round(risks[("heart_failure", 10)], 4),
                                        display=_pct(risks[("heart_failure", 10)]), horizon_years=10))
    if include_30:
        extra.append(AdditionalEstimate(label="30-year total cardiovascular disease", value=round(risks[("total_cvd", 30)], 4),
                                        display=_pct(risks[("total_cvd", 30)]), horizon_years=30))
        extra.append(AdditionalEstimate(label="30-year atherosclerotic cardiovascular disease", value=round(risks[("ascvd", 30)], 4),
                                        display=_pct(risks[("ascvd", 30)]), horizon_years=30))
        if hf_ok:
            extra.append(AdditionalEstimate(label="30-year heart failure", value=round(risks[("heart_failure", 30)], 4),
                                            display=_pct(risks[("heart_failure", 30)]), horizon_years=30))

    cat = _category(ascvd10, n)
    contributors = _contributors(p, n)
    interp = [
        f"Out of 100 people with numbers like yours, about {total10 * 100:.0f} would be expected to have a heart attack, stroke, or heart failure in the next 10 years.",
        f"Category: {cat.label.lower()}, based on the 10-year PREVENT-ASCVD estimate of {_pct(ascvd10)}.",
        "Factor sizes come from the PREVENT equation terms relative to the equation's reference values (age 55, non-HDL 3.5 mmol/L, HDL 1.3 mmol/L, systolic 130 mmHg, eGFR 90). They show how the equation weighs each input; they do not prove cause.",
    ]
    if total10 >= 0.075:
        interp.append("The 2025 AHA/ACC high blood pressure guideline uses a 10-year PREVENT total CVD risk of 7.5% or more to mark increased risk when deciding on blood pressure treatment.")
    if not include_30:
        interp.append("30-year estimates are only reported for ages 30 to 59, as recommended by the PREVENT developers.")
    if not hf_ok:
        interp.append("Heart failure estimates need a BMI between 18.5 and 39.9, so they are not shown.")
    if n.egfr_derived:
        interp.append("Kidney function was estimated from your creatinine with the CKD-EPI 2021 equation.")

    steps = [
        "Share this estimate with a clinician. They can combine it with things this tool does not see, such as your full history and examination.",
    ]
    mod = [c for c in contributors if c.modifiable and c.direction == "increases"]
    for c in mod:
        if c.factor == "blood_pressure":
            steps.append("Ask about your blood pressure goal and how to check it accurately at home.")
        elif c.factor == "cholesterol":
            steps.append("Ask whether your cholesterol results and overall risk call for lifestyle changes alone or for medication.")
        elif c.factor == "smoking":
            steps.append("Stopping smoking lowers cardiovascular risk at any age. Free help is available (1-800-QUIT-NOW in the US).")
        elif c.factor == "diabetes":
            steps.append("Keeping blood sugar, blood pressure, and cholesterol in target ranges lowers heart risk in diabetes. Review your targets with your care team.")
    steps.append("Regular activity (about 150 minutes of moderate activity a week), a heart-healthy diet, and good sleep support heart health at every risk level.")

    return ModelResult(
        **base, eligible=True, risk_estimate=RiskEstimate(value=round(total10, 4), display=_pct(total10)),
        additional_estimates=extra, risk_category=cat, contributors=contributors, missing_inputs=[],
        interpretation=interp, next_steps=steps, 
        details={"citation": CITATION, "coefficientSource": "preventr 0.12.2 (MIT), base_10yr/base_30yr",
                 "derived": n.derived},
    )
