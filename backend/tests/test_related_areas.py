"""'Areas linked to your answers' (CONTRACT §9): mapping rules, de-duplication, empty case, basedOn shape."""
import pytest

from app.anatomy import STRUCTURE_IDS, load_anatomy
from tests.conftest import detailed

QUIET = {"age": 45, "sex": "female", "smoking": "never", "diabetes": "no", "hypertension": "no",
         "familyHistoryCvd": "no", "knownCvd": "no", "physicalActivity": "high", "symptoms": []}


def topics(client, **over):
    r = client.post("/api/risk/predict", json={**QUIET, **over})
    assert r.status_code == 200, r.text
    results = r.json()["results"]
    first = results[0]["educationalTopics"]
    assert all(res["educationalTopics"] == first for res in results)  # same answer-based list on every result
    return {t["structureId"]: t for t in first}


def test_no_risk_answers_means_no_topics(client):
    assert topics(client) == {}
    # Normal numbers do not trigger anything either.
    assert topics(client, systolicBp=118, totalCholesterol={"value": 180, "unit": "mg/dL"},
                  hdl={"value": 60, "unit": "mg/dL"}, ldl={"value": 100, "unit": "mg/dL"}) == {}


def test_no_always_on_general_education_topics(client):
    t = topics(client, systolicBp=150)
    assert "myocardium" not in t
    assert all(not x["reason"].lower().startswith("general education") for x in t.values())


@pytest.mark.parametrize("over,expected,field", [
    ({"hypertension": "yes"}, {"left_ventricle", "aorta"}, "hypertension"),
    ({"systolicBp": 130}, {"left_ventricle", "aorta"}, "systolicBp"),
    ({"smoking": "current"}, {"coronary_lad", "coronary_rca"}, "smoking"),
    ({"smoking": "former"}, {"coronary_lad", "coronary_rca"}, "smoking"),
    ({"ldl": {"value": 165, "unit": "mg/dL"}}, {"coronary_lad", "coronary_rca"}, "ldl"),
    ({"totalCholesterol": {"value": 6.5, "unit": "mmol/L"}}, {"coronary_lad", "coronary_rca"}, "totalCholesterol"),
    ({"hdl": {"value": 45, "unit": "mg/dL"}}, {"coronary_lad", "coronary_rca"}, "hdl"),  # female: < 50
    ({"diabetes": "yes"}, {"coronary_lad", "coronary_rca"}, "diabetes"),
    ({"symptoms": ["palpitations"]}, {"sa_node", "left_atrium"}, "symptoms"),
    ({"symptoms": ["chest_pain_exertion"]}, {"coronary_lad"}, "symptoms"),
    ({"familyHistoryCvd": "yes"}, {"coronary_lad"}, "familyHistoryCvd"),
])
def test_each_rule(client, over, expected, field):
    t = topics(client, **over)
    assert set(t) == expected
    for x in t.values():
        assert x["basedOn"]["field"] == field
        assert x["reason"] and x["sources"] and all(s["url"].startswith("https://") for s in x["sources"])


def test_thresholds_are_exclusive_below_cutoff(client):
    assert topics(client, systolicBp=129) == {}
    assert topics(client, ldl={"value": 159, "unit": "mg/dL"}) == {}
    assert topics(client, totalCholesterol={"value": 239, "unit": "mg/dL"}) == {}
    assert topics(client, sex="male", hdl={"value": 45, "unit": "mg/dL"}) == {}  # male cutoff is 40
    assert set(topics(client, sex="male", hdl={"value": 39, "unit": "mg/dL"})) == {"coronary_lad", "coronary_rca"}


def test_deduplicated_per_structure_with_merged_reasons(client):
    t = topics(client, smoking="current", diabetes="yes", familyHistoryCvd="yes", symptoms=["chest_pain_exertion"])
    assert set(t) == {"coronary_lad", "coronary_rca"}
    lad = t["coronary_lad"]
    assert [b["label"] for b in lad["allBasedOn"]] == ["Smoking", "Diabetes", "Chest discomfort with exertion",
                                                        "Family history of heart disease"]
    assert lad["basedOn"] == lad["allBasedOn"][0]
    assert "Smoking" in lad["reason"] and "diabetes" in lad["reason"] and "relatives" in lad["reason"]
    assert len({s["url"] for s in lad["sources"]}) == len(lad["sources"])
    assert [b["field"] for b in t["coronary_rca"]["allBasedOn"]] == ["smoking", "diabetes"]


def test_hypertension_diagnosis_and_reading_count_once(client):
    t = topics(client, hypertension="yes", systolicBp=150)
    assert len(t["left_ventricle"]["allBasedOn"]) == 1 and t["left_ventricle"]["basedOn"]["field"] == "hypertension"


def test_based_on_shape_and_value_uses_entered_unit(client):
    t = topics(client, sex="male", hdl={"value": 0.9, "unit": "mmol/L"}, systolicBp=142)
    hdl = next(b for b in t["coronary_lad"]["allBasedOn"] if b["field"] == "hdl")
    assert set(hdl) == {"field", "label", "value"} and hdl == {"field": "hdl", "label": "Low HDL cholesterol", "value": "0.9 mmol/L"}
    assert t["aorta"]["basedOn"] == {"field": "systolicBp", "label": "Blood pressure reading", "value": "142 mmHg systolic"}


def test_topics_present_even_when_models_ineligible(client):
    t = topics(client, age=25, smoking="current")  # PREVENT out of age range
    assert set(t) == {"coronary_lad", "coronary_rca"}


def test_rules_in_anatomy_json_are_valid():
    rules = load_anatomy()["relatedAreas"]["rules"]
    assert {r["id"] for r in rules} == {"high_blood_pressure", "smoking", "high_cholesterol", "low_hdl", "diabetes",
                                        "palpitations", "exertional_chest_discomfort", "family_history",
                                        "coronary_calcium"}
    for r in rules:
        assert r["sources"] and all(s["url"].startswith("https://") for s in r["sources"])
        for e in r["structures"]:
            assert e["structureId"] in STRUCTURE_IDS
            low = e["reason"].lower()
            assert not any(w in low for w in ("blockage", "damage", "problem found", "detected", "your heart has"))


def test_detailed_profile_example(client):
    r = client.post("/api/risk/predict", json=detailed()).json()
    ids = {t["structureId"] for t in r["results"][0]["educationalTopics"]}
    assert ids == {"left_ventricle", "aorta", "coronary_lad", "coronary_rca"}
