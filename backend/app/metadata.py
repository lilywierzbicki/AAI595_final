"""Prediction metadata for GET /api/models/info."""
from __future__ import annotations

from .risk import experimental, prevent_model, screening, team_mlp


def models_info() -> dict:
    m = experimental.metrics() or {}
    nh, uci = m.get("nhanes", {}), m.get("uci", {})
    ext, test = nh.get("external_validation", {}), nh.get("internal_test", {})
    models = [
        {
            "modelId": prevent_model.MODEL_ID, "modelName": prevent_model.MODEL_NAME,
            "modelVersion": prevent_model.MODEL_VERSION, "kind": "validated_equation", "experimental": False,
            "outcome": prevent_model.OUTCOME, "horizonYears": 10,
            "additionalOutcomes": ["10-year ASCVD", "10-year heart failure", "30-year total CVD, ASCVD and heart failure (ages 30–59)"],
            "eligiblePopulation": prevent_model.ELIGIBLE_POPULATION,
            "requiredInputs": prevent_model.REQUIRED, "optionalInputs": ["heightCm", "weightKg", "creatinine", "ldl"],
            "dataSource": {"name": "PREVENT development cohorts (25 data sets, >6.6 million US adults in development and validation)",
                           "url": "https://doi.org/10.1161/CIRCULATIONAHA.123.067626",
                           "license": "Published equations; coefficients transcribed from preventr 0.12.2 (MIT licence)",
                           "notes": prevent_model.CITATION},
            "validation": {"status": "published_validation",
                           "notes": "Externally validated by its developers (Khan et al., 2024). In this app, implementation correctness is "
                                    "verified in unit tests against reference values from the preventr test suite (12 of 12 outputs match to 3 decimals).",
                           "riskCategories": {"source": prevent_model.CATEGORY_SOURCE, "mapping": prevent_model.CATEGORY_MAPPING}},
            "limitations": prevent_model.LIMITATIONS,
        },
        {
            "modelId": screening.MODEL_ID, "modelName": screening.MODEL_NAME, "modelVersion": screening.MODEL_VERSION,
            "kind": "screening_summary", "experimental": False,
            "outcome": "None (summary of factors, no prediction)", "horizonYears": None,
            "eligiblePopulation": "Adults 18 and over",
            "requiredInputs": ["age"], "optionalInputs": screening.KEY_FIELDS[1:] + ["systolicBp", "totalCholesterol", "hdl", "hba1c", "glucose"],
            "dataSource": {"name": "AHA Life's Essential 8 scoring; AHA/CDC risk factor guidance", "url": "https://doi.org/10.1161/CIR.0000000000001078",
                           "license": "Published scoring algorithm", "notes": screening.LE8_CITATION},
            "validation": {"status": "not_validated", "notes": "Not a predictive model; it applies documented scoring rules and lists risk factors."},
            "activityDefinitions": screening.ACTIVITY_DEFINITIONS,
            "limitations": ["Never produces a risk percentage.", "Diet and sleep are not assessed, so no official LE8 total is reported."],
        },
        {
            "modelId": experimental.MODEL_ID, "modelName": experimental.MODEL_NAME,
            "modelVersion": nh.get("model_version", "untrained"), "kind": "experimental_ml", "experimental": True,
            "status": experimental.status(),
            "outcome": nh.get("outcome"), "horizonYears": None, "eligiblePopulation": nh.get("population"),
            "requiredInputs": ["age", "sex", "heightCm", "weightKg", "smoking", "diabetes", "hypertension", "physicalActivity"],
            "optionalInputs": [],
            "algorithm": nh.get("selected_algorithm"), "selectionRule": nh.get("selection_rule"),
            "candidates": nh.get("candidates"),
            "dataSource": {"name": "CDC NHANES 2017–March 2020 (development) and 2021–2023 (external validation)",
                           "url": "https://www.cdc.gov/nchs/nhanes/", "license": "Public domain (US government work)",
                           "notes": nh.get("data")},
            "validation": {"status": "not_validated",
                           "notes": "Internal hold-out test plus temporal external validation in a later NHANES cycle. Not clinically validated; outcome is self-reported prevalent disease.",
                           "metrics": {"internalTest": test, "externalValidation": ext},
                           "subgroupMetrics": {"internalTest": nh.get("internal_test_subgroups"),
                                               "externalValidation": nh.get("external_validation_subgroups")}},
            "limitations": nh.get("notes", []),
        },
    ]
    tc = team_mlp.card()
    tm = tc.get("metrics", {})
    models.append({
        "modelId": team_mlp.MODEL_ID, "modelName": team_mlp.MODEL_NAME, "modelVersion": tc.get("model_version", "untrained"),
        "kind": "experimental_ml", "experimental": True, "status": team_mlp.status(),
        "outcome": "Coronary artery disease on angiography (UCI num > 0), among patients referred for angiography.",
        "horizonYears": None, "eligiblePopulation": "Adults aged 28–77 like those referred for coronary angiography (1981–1988).",
        "requiredInputs": ["age", "sex"],
        "optionalInputs": ["systolicBp", "totalCholesterol", "maxHeartRate", "chestPainType", "glucose", "restingEcg", "symptoms"],
        "algorithm": tc.get("architecture"), "sourceNotebook": tc.get("source_notebook"), "seed": tc.get("seed"),
        "dataSource": tc.get("data"),
        "validation": {"status": "internal_holdout_only",
                       "notes": "70/15/15 stratified split (seed 67), exactly as in the team notebook. No external validation; not clinically validated.",
                       "metrics": tm},
        "limitations": team_mlp.LIMITATIONS,
    })
    if uci:
        models.append({
            "modelId": uci.get("model_id"), "modelName": "UCI Heart Disease research comparison (not served)",
            "modelVersion": "0.1.0-research", "kind": "experimental_ml", "experimental": True, "served": False,
            "outcome": uci.get("outcome"), "horizonYears": None, "eligiblePopulation": uci.get("population"),
            "requiredInputs": uci.get("features"), "optionalInputs": [],
            "dataSource": uci.get("data"),
            "validation": {"status": "not_validated", "notes": uci.get("why_not_served"), "metrics": uci.get("models")},
            "limitations": [uci.get("why_not_served"), "Small (303 patients), 1980s, referred population; high benchmark accuracy here does not transfer to the general public."],
        })
    return {"models": models}
