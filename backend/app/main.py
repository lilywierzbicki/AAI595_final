"""FastAPI entry point for the Heart Disease Risk Predictor backend. Risk models only; no AI language model."""
from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import anatomy, inference, metadata
from .config import APP_VERSION, CORS_ORIGINS
from .risk import experimental, team_mlp
from .schemas import AssessmentInput

# Never log request bodies or query strings: health data must stay out of logs.
logging.getLogger("uvicorn.access").disabled = True
log = logging.getLogger("heart")

app = FastAPI(title="Heart Risk API", version=APP_VERSION, docs_url="/api/docs", openapi_url="/api/openapi.json")
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.exception_handler(RequestValidationError)
async def _invalid_request(_: Request, exc: RequestValidationError):
    # Return field locations and messages only; never echo submitted values back.
    errors = [{"field": ".".join(str(p) for p in e.get("loc", [])[1:]) or "body", "code": "invalid",
               "message": e.get("msg", "Invalid value")} for e in exc.errors()]
    return JSONResponse(status_code=422, content={"valid": False, "errors": errors, "warnings": [], "urgent": None,
                                                  "completeness": {}})


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "version": APP_VERSION,
            "models": {"aha_prevent_base": "ready", "screening_summary": "ready",
                       experimental.MODEL_ID: experimental.status(), team_mlp.MODEL_ID: team_mlp.status()}}


@app.post("/api/assessment/validate")
def assessment_validate(body: AssessmentInput):
    return inference.validate_assessment(body).model_dump(by_alias=True)


@app.post("/api/risk/predict")
def risk_predict(body: AssessmentInput):
    try:
        return inference.predict(body).model_dump(by_alias=True)
    except inference.InvalidInput as e:
        return JSONResponse(status_code=422, content=e.response.model_dump(by_alias=True))


@app.get("/api/models/info")
def models_info() -> dict:
    return metadata.models_info()


@app.get("/api/anatomy/structures")
def anatomy_structures() -> dict:
    return anatomy.load_anatomy()
