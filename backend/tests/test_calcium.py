"""Coronary calcium: only ever from the user's own CT score; MedlinePlus bands; artery-level linking."""
import pytest

from app.risk import calcium
from app.schemas import AssessmentInput
from app.validation import validate
from tests.conftest import detailed


def _norm(**over):
    n, errors, warnings = validate(AssessmentInput.model_validate(detailed(**over)))
    return n, errors, warnings


@pytest.mark.parametrize("score,cat", [(0, "none"), (1, "minimal"), (9, "minimal"), (10, "mild"), (99, "mild"),
                                       (100, "moderate"), (299, "moderate"), (300, "severe"), (999, "severe"),
                                       (1000, "extreme"), (4200, "extreme"), (9.5, "minimal"), (99.5, "mild")])
def test_medlineplus_bands(score, cat):
    assert calcium.category(score)[0] == cat


def test_no_score_means_no_calcium_whatever_the_risk(client):
    # High-risk answers but no scan: calcium must not appear anywhere.
    body = detailed(age=70, sex="male", smoking="current", systolicBp=180, diabetes="yes")
    r = client.post("/api/risk/predict", json=body).json()
    assert r["calcium"] is None
    topics = {t["structureId"]: t for t in r["results"][0]["educationalTopics"]}
    assert all(b["field"] != "cacScore" for t in topics.values() for b in t["allBasedOn"])


def test_total_only_links_all_three_main_arteries(client):
    r = client.post("/api/risk/predict", json=detailed(cacScore=180)).json()
    assert r["calcium"]["category"] == "moderate" and r["calcium"]["perVesselGiven"] is False
    linked = {t["structureId"] for t in r["results"][0]["educationalTopics"]
              if any(b["field"] == "cacScore" for b in t["allBasedOn"])}
    assert linked == {"coronary_lad", "coronary_lcx", "coronary_rca"}


def test_per_vessel_scores_limit_the_linked_arteries(client):
    r = client.post("/api/risk/predict", json=detailed(cacVessels={"lad": 120, "rca": 0, "lcx": 0})).json()
    assert r["calcium"]["score"] == 120 and r["calcium"]["perVesselGiven"] is True
    linked = {t["structureId"] for t in r["results"][0]["educationalTopics"]
              if any(b["field"] == "cacScore" for b in t["allBasedOn"])}
    assert linked == {"coronary_lad"}


def test_left_main_maps_to_its_two_branches():
    n, errors, _ = _norm(cacVessels={"lm": 30})
    assert not errors
    assert calcium.calcified_vessels(n) == ["coronary_lad", "coronary_lcx"]


def test_zero_score_is_reported_but_links_nothing(client):
    r = client.post("/api/risk/predict", json=detailed(cacScore=0, hypertension="no", systolicBp=120, diabetes="no")).json()
    assert r["calcium"]["category"] == "none"
    assert all(b["field"] != "cacScore" for t in r["results"][0]["educationalTopics"] for b in t["allBasedOn"])


def test_validation_ranges_and_mismatch_warning():
    _, errors, _ = _norm(cacScore=-5)
    assert any(e.field == "cacScore" for e in errors)
    _, errors, _ = _norm(cacVessels={"lad": 20000})
    assert any(e.field == "cacVessels.lad" for e in errors)
    n, errors, warnings = _norm(cacScore=50, cacVessels={"lad": 100})
    assert not errors and any(w.field == "cacScore" for w in warnings)


def test_meaning_never_claims_narrowing():
    for score in (0, 5, 50, 150, 500, 1500):
        n, _, _ = _norm(cacScore=score)
        text = " ".join(calcium.summarize(n).meaning).lower()
        assert "does not show how narrow" in text
        assert "blocked" not in text
