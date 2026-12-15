"""Endpoint shapes, prediction paths, experimental model rules, and the no-localized-finding guarantee."""
import itertools
import math

import pytest

from app.anatomy import STRUCTURE_IDS
from app.risk import experimental
from app.schemas import AssessmentInput
from app.validation import validate
from tests.conftest import detailed

QUICK = {"mode": "quick", "age": 58, "sex": "male", "heightCm": 178, "weightKg": 92, "smoking": "current",
         "diabetes": "no", "hypertension": "yes", "familyHistoryCvd": "yes", "knownCvd": "no",
         "physicalActivity": "low", "symptoms": []}


def test_health_and_metadata(client):
    h = client.get("/api/health").json()
    assert h["status"] == "ok" and h["models"]["aha_prevent_base"] == "ready"
    assert "assistant" not in h  # no AI language model in this app
    a = client.get("/api/anatomy/structures").json()
    assert {s["id"] for s in a["structures"]} == STRUCTURE_IDS
    assert len(a["categories"]) == 6 and len(a["scenarios"]) == 5
    assert all(s["sources"] and s["sources"][0]["url"].startswith("https://") for s in a["structures"])
    info = client.get("/api/models/info").json()["models"]
    ids = {m["modelId"]: m for m in info}
    assert ids["aha_prevent_base"]["validation"]["status"] == "published_validation"
    assert ids["nhanes_prevalent_cvd_experimental"]["experimental"] is True
    assert ids["nhanes_prevalent_cvd_experimental"]["validation"]["status"] == "not_validated"


def test_quick_assessment_never_returns_prevent_percentage(client):
    r = client.post("/api/risk/predict", json=QUICK).json()
    by = {x["modelId"]: x for x in r["results"]}
    assert by["aha_prevent_base"]["riskEstimate"] is None
    assert by["aha_prevent_base"]["riskCategory"]["id"] == "insufficient"
    s = by["screening_summary"]
    assert s["riskEstimate"] is None and s["kind"] == "screening_summary"
    assert s["riskCategory"]["id"] == "insufficient"
    assert {c["factor"] for c in s["contributors"]} >= {"age", "smoking", "hypertension", "family_history", "inactivity"}
    le8 = s["details"]["lifesEssential8"]
    assert "total" not in le8 and le8["componentsScored"] >= 1


def test_detailed_assessment_returns_all_paths(client):
    r = client.post("/api/risk/predict", json=detailed()).json()
    by = {x["modelId"]: x for x in r["results"]}
    assert by["aha_prevent_base"]["riskEstimate"]["display"] == "14.7%"
    assert by["screening_summary"]["riskCategory"] is None  # PREVENT carries the category
    exp = by["nhanes_prevalent_cvd_experimental"]
    assert exp["experimental"] is True and exp["riskCategory"] is None and exp["horizonYears"] is None
    assert "not a forecast" in exp["predictionType"]
    assert exp["metrics"]["auroc"] is not None
    assert all(c["method"] == "shap" for c in exp["contributors"])


def test_insufficient_quick_input(client):
    r = client.post("/api/risk/predict", json={"mode": "quick", "symptoms": []}).json()
    by = {x["modelId"]: x for x in r["results"]}
    assert by["screening_summary"]["eligible"] is False
    assert by["screening_summary"]["riskCategory"]["id"] == "insufficient"
    assert all(x["riskEstimate"] is None for x in r["results"])


def test_invalid_input_returns_422_without_results(client):
    r = client.post("/api/risk/predict", json=detailed(age=12))
    assert r.status_code == 422 and r.json()["errors"][0]["field"] == "age"


def test_experimental_model_requires_its_inputs():
    n, _, _ = validate(AssessmentInput(**{**QUICK, "physicalActivity": "unknown"}))
    r = experimental.predict(n)
    assert not r.eligible and r.risk_estimate is None
    assert "physicalActivity" in [m.field for m in r.missing_inputs]
    n, _, _ = validate(AssessmentInput(**{**QUICK, "knownCvd": "yes"}))
    assert not experimental.predict(n).eligible


def test_shap_values_reconstruct_prediction():
    art = experimental._artifact()
    if art is None or art["algorithm"] != "logistic_regression":
        pytest.skip("trained logistic model required")
    n, _, _ = validate(AssessmentInput(**QUICK))
    X = experimental._features(n)
    p = art["model"].predict_proba(X)[0, 1]
    sv = experimental._shap(art, X)
    scale, clf = art["model"].named_steps["scale"], art["model"].named_steps["clf"]
    base = clf.intercept_[0] + (clf.coef_[0] * scale.transform(art["background"]).mean(axis=0)).sum()
    assert base + sv.sum() == pytest.approx(math.log(p / (1 - p)), abs=1e-6)


LOCALIZING = ("blocked artery", "blockage in", "your artery is", "narrowing in your", "detected", "lesion", "damage to your",
              "your valve", "you have coronary", "you have heart")


@pytest.mark.parametrize("age,sex,smk,dm,sbp,tc", list(itertools.product(
    [35, 55, 75], ["female", "male"], ["never", "current"], ["no", "yes"], [115, 165], [160, 280]))[::3])
def test_general_risk_never_creates_localized_finding(client, age, sex, smk, dm, sbp, tc):
    body = detailed(age=age, sex=sex, smoking=smk, diabetes=dm, systolicBp=sbp, totalCholesterol={"value": tc, "unit": "mg/dL"})
    r = client.post("/api/risk/predict", json=body).json()
    for res in r["results"]:
        text = " ".join(res["interpretation"] + res["nextSteps"]).lower()
        assert not any(w in text for w in LOCALIZING), (res["modelId"], text)
        for t in res["educationalTopics"]:
            assert t["structureId"] in STRUCTURE_IDS
            reason = t["reason"].lower()
            assert not any(w in reason for w in LOCALIZING + ("problem found", "blockage", "damage"))
            assert t["basedOn"]["field"] in body and body[t["basedOn"]["field"]] not in ("no", "never", "unknown")
        assert all(c["factor"] not in STRUCTURE_IDS for c in res["contributors"])


def test_ai_endpoints_are_removed(client):
    for path in ("/api/assistant/status",):
        assert client.get(path).status_code == 404
    for path in ("/api/assistant/chat", "/api/assistant/explain"):
        assert client.post(path, json={}).status_code in (404, 405)
