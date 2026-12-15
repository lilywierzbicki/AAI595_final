"""Input validation edge cases and emergency safeguards."""
import pytest

from app.safety import urgent_from_symptoms
from app.schemas import AssessmentInput
from app.validation import validate
from tests.conftest import detailed


def errs(**over):
    _, e, w = validate(AssessmentInput(**detailed(**over)))
    return {x.field: x.code for x in e}, w


def test_valid_input_has_no_errors():
    assert errs() == ({}, [])


@pytest.mark.parametrize("over,field,code", [
    ({"age": 16}, "age", "under_18"),
    ({"age": 140}, "age", "out_of_range"),
    ({"heightCm": 30}, "heightCm", "out_of_range"),
    ({"systolicBp": 400}, "systolicBp", "out_of_range"),
    ({"diastolicBp": 170}, "diastolicBp", "out_of_range"),
    ({"diastolicBp": 165, "systolicBp": 150}, "diastolicBp", "out_of_range"),
    ({"diastolicBp": 120, "systolicBp": 110}, "diastolicBp", "inconsistent"),
    ({"hdl": {"value": 210, "unit": "mg/dL"}, "totalCholesterol": {"value": 200, "unit": "mg/dL"}}, "hdl", "out_of_range"),
    ({"hdl": {"value": 190, "unit": "mg/dL"}, "totalCholesterol": {"value": 180, "unit": "mg/dL"}}, "hdl", "inconsistent"),
    ({"hdl": {"value": 45, "unit": "g/L"}}, "hdl", "invalid_unit"),
    ({"hba1c": {"value": 25, "unit": "%"}}, "hba1c", "out_of_range"),
    ({"restingHeartRate": 300}, "restingHeartRate", "out_of_range"),
    ({"weightKg": 300, "heightCm": 120}, "weightKg", "implausible_bmi"),
])
def test_invalid_values(over, field, code):
    e, _ = errs(**over)
    assert e.get(field) == code


def test_missing_body_fields_are_rejected_by_schema(client):
    r = client.post("/api/risk/predict", json={"mode": "quick", "smoking": "sometimes"})
    assert r.status_code == 422
    body = r.json()
    assert body["valid"] is False and any("smoking" in e["field"] for e in body["errors"])
    assert "sometimes" not in r.text  # submitted values are never echoed back


def test_unit_conversions_in_validation():
    n, e, _ = validate(AssessmentInput(**detailed(hba1c={"value": 48, "unit": "mmol/mol"},
                                                  glucose={"value": 5.5, "unit": "mmol/L"})))
    assert not e
    assert n.hba1c_pct == pytest.approx(6.54, abs=0.02)
    assert n.glucose_mg == pytest.approx(99.1, abs=0.2)


def test_heart_rate_warnings():
    _, w = errs(restingHeartRate=190)
    assert any("35–180" in x.message for x in w)
    _, w = errs(restingHeartRate=44)
    assert any("below 50" in x.message for x in w)


def test_very_high_bp_warning():
    _, w = errs(systolicBp=185, diastolicBp=110)
    assert any("180/120" in x.message for x in w)


@pytest.mark.parametrize("sym", ["chest_pain_now", "severe_breathlessness", "stroke_signs", "fainting"])
def test_emergency_symptoms_flag(sym):
    f = urgent_from_symptoms([sym])
    assert f is not None and "emergency" in f.message.lower() and "911" in f.message


@pytest.mark.parametrize("sym", ["chest_pain_exertion", "palpitations"])
def test_non_emergency_symptoms_do_not_flag(sym):
    assert urgent_from_symptoms([sym]) is None


def test_urgent_flag_survives_any_risk_result(client):
    # Even a low-risk profile returns the emergency flag alongside results (never suppressed).
    body = detailed(age=35, diabetes="no", systolicBp=112, onBpMedication="no", symptoms=["chest_pain_now"])
    r = client.post("/api/risk/predict", json=body).json()
    assert r["urgent"]["level"] == "emergency"
    v = client.post("/api/assessment/validate", json={"mode": "quick", "symptoms": ["stroke_signs"]}).json()
    assert v["urgent"]["level"] == "emergency"
