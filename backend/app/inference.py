"""Orchestrates validation -> safety -> each applicable model. The only place predictions are assembled."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from .risk import calcium, experimental, prevent_model, screening, team_mlp
from .risk.topics import related_areas
from .safety import urgent_from_symptoms
from .schemas import AssessmentInput, PredictionResponse, ValidateResponse
from .validation import validate


def validate_assessment(inp: AssessmentInput) -> ValidateResponse:
    n, errors, warnings = validate(inp)
    completeness = {}
    if not errors:
        completeness[prevent_model.MODEL_ID] = prevent_model.eligibility(n)[0]
        completeness[screening.MODEL_ID] = screening.completeness(n)
        completeness[experimental.MODEL_ID] = experimental.eligibility(n)[0]
        completeness[team_mlp.MODEL_ID] = team_mlp.eligibility(n)[0]
    return ValidateResponse(valid=not errors, errors=errors, warnings=warnings,
                            urgent=urgent_from_symptoms(list(inp.symptoms)), completeness=completeness)


class InvalidInput(Exception):
    def __init__(self, response: ValidateResponse):
        self.response = response


def predict(inp: AssessmentInput) -> PredictionResponse:
    urgent = urgent_from_symptoms(list(inp.symptoms))
    n, errors, warnings = validate(inp)
    if errors:
        raise InvalidInput(ValidateResponse(valid=False, errors=errors, warnings=warnings, urgent=urgent, completeness={}))
    results = []
    prev = prevent_model.predict(n)
    results.append(prev)
    results.append(screening.predict(n, prevent_available=prev.risk_estimate is not None))
    exp = experimental.predict(n)
    if exp.eligible or experimental.status() == "ready":
        results.append(exp)
    team = team_mlp.predict(n)
    if team.eligible or team_mlp.status() == "ready":
        results.append(team)
    topics = related_areas(n)
    for r in results:
        r.educational_topics = [t.model_copy(deep=True) for t in topics]
    return PredictionResponse(request_id=uuid.uuid4().hex, generated_at=datetime.now(timezone.utc).isoformat(),
                              urgent=urgent, results=results, calcium=calcium.summarize(n))
