"""Input validation and normalisation (units -> mg/dL, %, derived BMI/eGFR) shared by every model."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

from .risk import prevent
from .schemas import AssessmentInput, FieldError, FieldWarning

# Plausibility limits: values outside these are almost certainly entry errors (hard errors).
# Model-specific applicability ranges (e.g. PREVENT) are checked separately as eligibility, not errors.
PLAUSIBLE = {
    "age": (18, 110),
    "heightCm": (100, 250),
    "weightKg": (25, 350),
    "systolicBp": (60, 260),
    "diastolicBp": (30, 160),
    "totalCholesterol": (50, 600),   # mg/dL
    "hdl": (5, 200),                 # mg/dL
    "ldl": (10, 500),                # mg/dL
    "glucose": (20, 800),            # mg/dL
    "hba1c": (3.0, 20.0),            # %
    "egfr": (1, 200),
    "creatinine": (0.1, 20),         # mg/dL
    "restingHeartRate": (25, 250),
    "maxHeartRate": (60, 220),
    "cacScore": (0, 10000),
}

UNITS = {
    "totalCholesterol": {"mg/dL", "mmol/L"},
    "hdl": {"mg/dL", "mmol/L"},
    "ldl": {"mg/dL", "mmol/L"},
    "glucose": {"mg/dL", "mmol/L"},
    "hba1c": {"%", "mmol/mol"},
    "creatinine": {"mg/dL", "µmol/L", "umol/L", "μmol/L"},
}

LABELS = {
    "age": "Age", "sex": "Sex assigned at birth", "heightCm": "Height", "weightKg": "Weight",
    "smoking": "Smoking status", "diabetes": "Diabetes", "hypertension": "High blood pressure diagnosis",
    "familyHistoryCvd": "Family history of heart disease", "knownCvd": "Diagnosed cardiovascular disease",
    "physicalActivity": "Physical activity", "systolicBp": "Systolic blood pressure",
    "diastolicBp": "Diastolic blood pressure", "totalCholesterol": "Total cholesterol", "hdl": "HDL cholesterol",
    "ldl": "LDL cholesterol", "glucose": "Fasting blood glucose", "hba1c": "HbA1c", "egfr": "eGFR (kidney function)",
    "creatinine": "Serum creatinine", "onBpMedication": "Blood pressure medication", "onStatin": "Statin medication",
    "restingHeartRate": "Resting heart rate", "bmi": "Body mass index",
    "maxHeartRate": "Highest heart rate on an exercise test", "chestPainType": "Type of chest pain", "restingEcg": "Resting ECG result", "cacScore": "Coronary calcium score",
}

GLUCOSE_MG_PER_MMOL = 18.016


@dataclass
class Normalized:
    """Validated values in canonical units. None = not provided / unknown."""
    raw: AssessmentInput
    age: Optional[float] = None
    sex: Optional[str] = None
    bmi: Optional[float] = None
    sbp: Optional[float] = None
    dbp: Optional[float] = None
    total_c_mg: Optional[float] = None
    hdl_mg: Optional[float] = None
    ldl_mg: Optional[float] = None
    glucose_mg: Optional[float] = None
    hba1c_pct: Optional[float] = None
    egfr: Optional[float] = None
    egfr_derived: bool = False
    resting_hr: Optional[float] = None
    cac_total: Optional[float] = None
    cac_vessels: dict[str, float] = field(default_factory=dict)
    derived: dict[str, str] = field(default_factory=dict)


def _in_range(name: str, value: float, errors: list[FieldError]) -> bool:
    lo, hi = PLAUSIBLE[name]
    if not (lo <= value <= hi):
        errors.append(FieldError(field=name, code="out_of_range",
                                 message=f"{LABELS.get(name, name)} should be between {lo:g} and {hi:g}. Please check the value and unit."))
        return False
    return True


def _measure(name: str, m, errors: list[FieldError]) -> Optional[float]:
    """Return the value converted to the canonical unit, or None."""
    if m is None:
        return None
    unit = m.unit.strip()
    if unit not in UNITS[name]:
        errors.append(FieldError(field=name, code="invalid_unit",
                                 message=f"Unsupported unit '{unit}' for {LABELS[name]}. Use one of: {', '.join(sorted(UNITS[name]))}."))
        return None
    v = float(m.value)
    if name in ("totalCholesterol", "hdl", "ldl"):
        v = prevent.chol_to_mg_dl(v, unit)
    elif name == "glucose" and unit == "mmol/L":
        v = v * GLUCOSE_MG_PER_MMOL
    elif name == "hba1c" and unit == "mmol/mol":
        v = v / 10.929 + 2.15  # IFCC -> NGSP (%), master equation
    elif name == "creatinine":
        v = prevent.creatinine_to_mg_dl(v, unit)
    return v if _in_range(name, v, errors) else None


def validate(inp: AssessmentInput) -> tuple[Normalized, list[FieldError], list[FieldWarning]]:
    errors: list[FieldError] = []
    warnings: list[FieldWarning] = []
    n = Normalized(raw=inp)

    if inp.age is not None:
        if inp.age < 18:
            errors.append(FieldError(field="age", code="under_18",
                                     message="This assessment is designed for adults aged 18 and over."))
        elif _in_range("age", inp.age, errors):
            n.age = float(inp.age)
    n.sex = inp.sex

    h = w = None
    if inp.height_cm is not None and _in_range("heightCm", inp.height_cm, errors):
        h = inp.height_cm
    if inp.weight_kg is not None and _in_range("weightKg", inp.weight_kg, errors):
        w = inp.weight_kg
    if h and w:
        n.bmi = prevent.bmi(h, w)
        n.derived["bmi"] = "Calculated from height and weight"
        if not (12 <= n.bmi <= 80):
            errors.append(FieldError(field="weightKg", code="implausible_bmi",
                                     message="Height and weight give an implausible BMI. Please check both values."))
            n.bmi = None
    elif (h is None) != (w is None):
        warnings.append(FieldWarning(field="heightCm" if h is None else "weightKg",
                                     message="Both height and weight are needed to calculate BMI."))

    if inp.systolic_bp is not None and _in_range("systolicBp", inp.systolic_bp, errors):
        n.sbp = float(inp.systolic_bp)
    if inp.diastolic_bp is not None and _in_range("diastolicBp", inp.diastolic_bp, errors):
        n.dbp = float(inp.diastolic_bp)
    if n.sbp is not None and n.dbp is not None and n.dbp >= n.sbp:
        errors.append(FieldError(field="diastolicBp", code="inconsistent",
                                 message="Diastolic (lower) pressure should be lower than systolic (upper) pressure."))
        n.dbp = None

    n.total_c_mg = _measure("totalCholesterol", inp.total_cholesterol, errors)
    n.hdl_mg = _measure("hdl", inp.hdl, errors)
    n.ldl_mg = _measure("ldl", inp.ldl, errors)
    if n.total_c_mg is not None and n.hdl_mg is not None and n.hdl_mg >= n.total_c_mg:
        errors.append(FieldError(field="hdl", code="inconsistent",
                                 message="HDL cholesterol should be lower than total cholesterol. Please check both values and units."))
        n.hdl_mg = None
    n.glucose_mg = _measure("glucose", inp.glucose, errors)
    n.hba1c_pct = _measure("hba1c", inp.hba1c, errors)

    if inp.egfr is not None:
        if _in_range("egfr", inp.egfr, errors):
            n.egfr = float(inp.egfr)
    if n.egfr is None and inp.creatinine is not None:
        cr = _measure("creatinine", inp.creatinine, errors)
        if cr is not None:
            if n.age is not None and n.sex is not None:
                n.egfr = prevent.ckd_epi_2021(cr, n.age, n.sex)
                n.egfr_derived = True
                n.derived["egfr"] = "Estimated from creatinine with the race-free CKD-EPI 2021 equation"
            else:
                warnings.append(FieldWarning(field="creatinine",
                                             message="Age and sex are needed to estimate eGFR from creatinine."))

    if inp.resting_heart_rate is not None and _in_range("restingHeartRate", inp.resting_heart_rate, errors):
        n.resting_hr = float(inp.resting_heart_rate)
        if not (35 <= n.resting_hr <= 180):
            warnings.append(FieldWarning(field="restingHeartRate",
                                         message="The heart animation is limited to 35–180 bpm, so it will show the nearest value in that range."))
        if n.resting_hr > 100:
            warnings.append(FieldWarning(field="restingHeartRate",
                                         message="A resting heart rate above 100 bpm is worth discussing with a clinician, especially if it is new or comes with symptoms."))
        elif n.resting_hr < 50:
            warnings.append(FieldWarning(field="restingHeartRate",
                                         message="A resting heart rate below 50 bpm can be normal for very active people; if you feel dizzy or faint, seek medical advice."))

    if inp.max_heart_rate is not None:
        _in_range("maxHeartRate", inp.max_heart_rate, errors)

    # Coronary calcium score from the user's CT report (total and/or per artery).
    if inp.cac_vessels is not None:
        for key, name in (("lm", "left main"), ("lad", "LAD"), ("lcx", "LCx"), ("rca", "RCA")):
            v = getattr(inp.cac_vessels, key)
            if v is None:
                continue
            if not (0 <= v <= 10000):
                errors.append(FieldError(field=f"cacVessels.{key}", code="out_of_range",
                                         message=f"Calcium score for the {name} should be between 0 and 10000."))
            else:
                n.cac_vessels[key] = float(v)
    if inp.cac_score is not None:
        if _in_range("cacScore", inp.cac_score, errors):
            n.cac_total = float(inp.cac_score)
            parts = sum(n.cac_vessels.values())
            if n.cac_vessels and parts > n.cac_total * 1.05 + 1:
                warnings.append(FieldWarning(field="cacScore", message="The per-artery calcium scores add up to more than the total. Please check your report."))
    elif n.cac_vessels:
        n.cac_total = sum(n.cac_vessels.values())

    if n.sbp is not None and n.sbp >= 180 or n.dbp is not None and n.dbp >= 120:
        warnings.append(FieldWarning(field="systolicBp",
                                     message="A reading of 180/120 mmHg or higher is very high. Re-check it after resting for 5 minutes; if it stays this high, contact a clinician today, and call emergency services if you have chest pain, breathlessness, weakness, vision change, or trouble speaking."))

    return n, errors, warnings
