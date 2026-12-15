import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    from app.main import app
    return TestClient(app)


def detailed(**over):
    base = {"mode": "detailed", "age": 50, "sex": "female", "heightCm": 165, "weightKg": 95.3, "smoking": "never",
            "diabetes": "yes", "hypertension": "yes", "familyHistoryCvd": "no", "knownCvd": "no",
            "physicalActivity": "moderate", "symptoms": [], "systolicBp": 160,
            "totalCholesterol": {"value": 200, "unit": "mg/dL"}, "hdl": {"value": 45, "unit": "mg/dL"},
            "egfr": 90, "onBpMedication": "yes", "onStatin": "no"}
    base.update(over)
    return base
