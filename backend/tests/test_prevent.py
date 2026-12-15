"""PREVENT implementation correctness, eligibility, units and categories."""
import pytest

from app.risk import prevent, prevent_model
from app.schemas import AssessmentInput
from app.validation import validate
from tests.conftest import detailed

# Reference values from the preventr 0.12.2 test suite (tests/testthat/test-estimate_risk.R, "Base model works"):
# age 50, SBP 160 on treatment, TC 200 mg/dL, HDL 45 mg/dL, no statin, diabetes, non-smoker, eGFR 90, BMI 35.
REFERENCE = {
    "female": {("total_cvd", 10): 0.147, ("ascvd", 10): 0.092, ("heart_failure", 10): 0.081,
               ("total_cvd", 30): 0.530, ("ascvd", 30): 0.354, ("heart_failure", 30): 0.390},
    "male": {("total_cvd", 10): 0.163, ("ascvd", 10): 0.102, ("heart_failure", 10): 0.106,
             ("total_cvd", 30): 0.514, ("ascvd", 30): 0.349, ("heart_failure", 30): 0.424},
}


@pytest.mark.parametrize("sex", ["female", "male"])
def test_reference_values_match_preventr(sex):
    p = prevent.PreventInputs(age=50, sex=sex, sbp=160, bp_tx=True, total_c_mg=200, hdl_c_mg=45, statin=False,
                              dm=True, smoking=False, egfr=90, bmi=35)
    risks = prevent.all_risks(p, include_30yr=True)
    for key, expected in REFERENCE[sex].items():
        assert round(risks[key], 3) == pytest.approx(expected, abs=1e-9), key


def test_reference_profile_terms_are_zero_at_centering_values():
    p = prevent.PreventInputs(age=55, sex="female", sbp=130, bp_tx=False, total_c_mg=3.5 / prevent.CHOL_MG_TO_MMOL + 1.3 / prevent.CHOL_MG_TO_MMOL,
                              hdl_c_mg=1.3 / prevent.CHOL_MG_TO_MMOL, statin=False, dm=False, smoking=False, egfr=90, bmi=25)
    terms = prevent.transformed_terms(p, thirty_year=True)
    for k, v in terms.items():
        if k != "const":
            assert v == pytest.approx(0.0, abs=1e-9), k


def test_ckd_epi_2021_known_values():
    # NKF CKD-EPI 2021 calculator: creatinine 1.0 mg/dL, age 50 -> female 69, male 92
    assert round(prevent.ckd_epi_2021(1.0, 50, "female")) == 69
    assert round(prevent.ckd_epi_2021(1.0, 50, "male")) == 92


def test_unit_conversions():
    assert prevent.chol_to_mg_dl(5.172, "mmol/L") == pytest.approx(200, abs=0.1)
    assert prevent.creatinine_to_mg_dl(88.4, "µmol/L") == pytest.approx(1.0)
    with pytest.raises(ValueError):
        prevent.chol_to_mg_dl(5, "g/L")


def test_mmol_input_gives_same_estimate_as_mg():
    a = prevent_model.predict(validate(AssessmentInput(**detailed()))[0])
    b = prevent_model.predict(validate(AssessmentInput(**detailed(
        totalCholesterol={"value": 200 * prevent.CHOL_MG_TO_MMOL, "unit": "mmol/L"},
        hdl={"value": 45 * prevent.CHOL_MG_TO_MMOL, "unit": "mmol/L"})))[0])
    assert a.risk_estimate.value == pytest.approx(b.risk_estimate.value, abs=1e-6)


def _run(**over):
    return prevent_model.predict(validate(AssessmentInput(**detailed(**over)))[0])


def test_eligible_result_shape():
    r = _run()
    assert r.eligible and r.risk_estimate.display == "14.7%"
    assert r.horizon_years == 10 and not r.experimental and r.kind == "validated_equation"
    assert "10-year" in r.prediction_type and "first" in r.outcome.lower()
    labels = [e.label for e in r.additional_estimates]
    assert any("30-year" in l for l in labels) and any("heart failure" in l for l in labels)
    assert r.risk_category.id == "elevated"  # ASCVD 9.2% -> 3% to <10%
    assert all(c.method == "equation_term" for c in r.contributors)
    assert {c.factor for c in r.contributors if not c.modifiable} == {"age", "kidney"}


@pytest.mark.parametrize("age", [29, 80])
def test_age_outside_range_is_ineligible(age):
    r = _run(age=age)
    assert not r.eligible and r.risk_estimate is None and r.risk_category is None
    assert any("30 to 79" in x for x in r.ineligible_reasons)


def test_known_cvd_is_ineligible():
    r = _run(knownCvd="yes")
    assert not r.eligible and r.risk_estimate is None
    assert any("already have diagnosed" in x for x in r.ineligible_reasons)


def test_missing_required_inputs_give_insufficient_category():
    r = _run(totalCholesterol=None, egfr=None, onStatin="unknown")
    assert not r.eligible and r.risk_estimate is None
    assert r.risk_category.id == "insufficient"
    assert {m.field for m in r.missing_inputs} >= {"totalCholesterol", "egfr", "onStatin"}


@pytest.mark.parametrize("over,needle", [
    ({"systolicBp": 200}, "90 and 180"), ({"totalCholesterol": {"value": 340, "unit": "mg/dL"}}, "130 and 320"),
    ({"hdl": {"value": 110, "unit": "mg/dL"}, "totalCholesterol": {"value": 300, "unit": "mg/dL"}}, "20 and 100"),
    ({"egfr": 10}, "15 and 140"),
])
def test_values_outside_equation_ranges_are_ineligible(over, needle):
    r = _run(**over)
    assert not r.eligible and r.risk_estimate is None
    assert any(needle in x for x in r.ineligible_reasons)


def test_thirty_year_only_for_age_under_60():
    r = _run(age=62)
    assert r.eligible
    assert not any("30-year" in e.label for e in r.additional_estimates)


def test_heart_failure_omitted_without_valid_bmi():
    r = _run(heightCm=None, weightKg=None)
    assert r.eligible
    assert not any("heart failure" in e.label for e in r.additional_estimates)


def test_egfr_derived_from_creatinine():
    r = _run(egfr=None, creatinine={"value": 1.0, "unit": "mg/dL"})
    assert r.eligible
    kidney = next(c for c in r.contributors if c.factor == "kidney")
    assert kidney.provenance == "derived"


def test_categories_follow_documented_thresholds():
    low = _run(age=35, diabetes="no", systolicBp=115, onBpMedication="no")
    assert low.risk_category.id == "lower"
    high = _run(age=75, smoking="current")
    assert high.risk_category.id == "higher"
    ldl = _run(age=35, diabetes="no", systolicBp=115, onBpMedication="no", ldl={"value": 195, "unit": "mg/dL"})
    assert ldl.risk_category.id == "higher" and "190" in ldl.risk_category.thresholds
