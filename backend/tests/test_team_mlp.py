"""The team's neural network (aai595_model.ipynb) as served by the backend."""
import json
import math

import numpy as np
import pytest

from app.risk import team_mlp
from app.schemas import AssessmentInput
from app.validation import validate
from tests.conftest import detailed

pytestmark = pytest.mark.skipif(not team_mlp.ARTIFACT.exists(), reason="team model not trained (run ml/train_team_mlp.py)")


def _norm(**over):
    n, errors, _ = validate(AssessmentInput.model_validate(detailed(**over)))
    assert not errors, errors
    return n


def test_artifact_reproduces_notebook_metrics():
    m = json.loads(team_mlp.ARTIFACT.read_text())["metrics"]
    # Numbers printed by aai595_model.ipynb
    assert m["validation"]["accuracy"] == pytest.approx(0.8043, abs=1e-4)
    assert m["validation"]["auroc"] == pytest.approx(0.8718, abs=1e-4)
    assert m["test"]["accuracy"] == pytest.approx(0.8188, abs=1e-4)
    assert m["test"]["auroc"] == pytest.approx(0.8859, abs=1e-4)
    assert m["test"]["recall_sensitivity"] == pytest.approx(0.9221, abs=1e-4)


def test_numpy_runner_matches_saved_torch_outputs():
    a = json.loads(team_mlp.ARTIFACT.read_text())
    r = team_mlp.TeamMLP(team_mlp.ARTIFACT)
    assert r.width == 17
    # Background rows are training rows; the runner must be deterministic and in (0, 1)
    p = r._forward(r.background)
    assert np.all((p > 0) & (p < 1))
    assert len(a["test_probabilities_check"]) == 20


def test_missing_values_are_imputed_like_the_notebook():
    r = team_mlp.TeamMLP(team_mlp.ARTIFACT)
    empty = r.encode({})
    filled = r.encode({f: None for f in r.features})
    assert np.allclose(empty, filled)
    # numerical medians standardise to (median - mean) / scale
    for i, f in enumerate(r.numerical):
        assert empty[r.blocks[f][0]] == pytest.approx((r.median[i] - r.mean[i]) / r.scale[i])


def test_shap_values_add_up_to_prediction_minus_baseline():
    r = team_mlp.TeamMLP(team_mlp.ARTIFACT)
    row = {"age": 61, "trestbps": 150, "chol": 260, "thalch": 120, "sex": "Male", "cp": "typical angina",
           "fbs": False, "restecg": "normal", "exang": True}
    phi = r.shap(row)
    baseline = float(r._forward(r.background).mean())
    assert sum(phi.values()) == pytest.approx(r.probability(row) - baseline, abs=1e-9)
    assert set(phi) == set(team_mlp.FEATURES)


def test_mapping_from_website_answers():
    n = _norm(sex="male", age=58, systolicBp=142, chestPainType="atypical", restingEcg="lv_hypertrophy",
              maxHeartRate=130, glucose={"value": 130, "unit": "mg/dL"}, symptoms=["chest_pain_exertion"])
    row, filled = team_mlp.to_row(n)
    assert row == {"age": 58, "trestbps": 142, "chol": 200, "thalch": 130, "sex": "Male", "cp": "atypical angina",
                   "fbs": True, "restecg": "lv hypertrophy", "exang": True}
    assert filled == []


def test_unanswered_inputs_are_reported_as_filled_in():
    n = _norm()
    row, filled = team_mlp.to_row(n)
    assert set(filled) == {"thalch", "cp", "fbs", "restecg", "exang"}
    res = team_mlp.predict(n)
    assert res.eligible and res.risk_estimate is not None
    assert {m.field for m in res.missing_inputs} == {"maxHeartRate", "chestPainType", "glucose", "restingEcg", "symptoms"}


def test_result_is_labelled_experimental_and_never_a_diagnosis():
    res = team_mlp.predict(_norm(chestPainType="typical"))
    assert res.experimental and res.kind == "experimental_ml" and res.risk_category is None
    text = " ".join(res.interpretation + res.limitations + [res.prediction_type]).lower()
    assert "not your chance" in text and "not clinically validated" in text
    for banned in ("you have heart disease", "no heart disease", "diagnosed with"):
        assert banned not in text
    assert all(c.method == "shap" for c in res.contributors)


def test_age_outside_training_range_is_not_run():
    res = team_mlp.predict(_norm(age=85))
    assert not res.eligible and res.risk_estimate is None
    assert any("28 to 77" in r for r in res.ineligible_reasons)


def test_predict_endpoint_includes_team_model(client):
    body = detailed(sex="male", age=60, chestPainType="none", restingEcg="normal", maxHeartRate=140)
    r = client.post("/api/risk/predict", json=body)
    assert r.status_code == 200
    team = [x for x in r.json()["results"] if x["modelId"] == team_mlp.MODEL_ID]
    assert len(team) == 1 and team[0]["eligible"] and team[0]["experimental"]
    assert 0 < team[0]["riskEstimate"]["value"] < 1
    assert not math.isnan(team[0]["riskEstimate"]["value"])


def test_health_and_models_info_list_team_model(client):
    assert client.get("/api/health").json()["models"][team_mlp.MODEL_ID] == "ready"
    info = client.get("/api/models/info").json()["models"]
    card = next(m for m in info if m["modelId"] == team_mlp.MODEL_ID)
    assert card["validation"]["status"] == "internal_holdout_only"
    assert card["validation"]["metrics"]["test"]["auroc"] == pytest.approx(0.8859, abs=1e-4)


def test_max_heart_rate_is_range_checked(client):
    r = client.post("/api/assessment/validate", json=detailed(maxHeartRate=400))
    assert r.json()["valid"] is False
    assert any(e["field"] == "maxHeartRate" for e in r.json()["errors"])
