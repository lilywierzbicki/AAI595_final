"""Typed request/response models. Field names are snake_case in Python and camelCase on the wire (CONTRACT §7)."""
from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


Tri = Literal["yes", "no", "unknown"]
Symptom = Literal[
    "chest_pain_now",
    "chest_pain_exertion",
    "severe_breathlessness",
    "stroke_signs",
    "fainting",
    "palpitations",
]


class Measure(CamelModel):
    value: float
    unit: str


class CacVessels(CamelModel):
    """Per-artery Agatston scores, as listed on some coronary calcium scan reports."""
    lm: Optional[float] = None   # left main
    lad: Optional[float] = None  # left anterior descending
    lcx: Optional[float] = None  # left circumflex
    rca: Optional[float] = None  # right coronary artery


class AssessmentInput(CamelModel):
    mode: Literal["quick", "detailed"] = "quick"
    age: Optional[float] = None
    sex: Optional[Literal["female", "male"]] = None
    height_cm: Optional[float] = None
    weight_kg: Optional[float] = None
    smoking: Literal["never", "former", "current", "unknown"] = "unknown"
    diabetes: Tri = "unknown"
    hypertension: Tri = "unknown"
    family_history_cvd: Tri = "unknown"
    known_cvd: Tri = "unknown"
    physical_activity: Literal["low", "moderate", "high", "unknown"] = "unknown"
    symptoms: list[Symptom] = Field(default_factory=list)
    systolic_bp: Optional[float] = None
    diastolic_bp: Optional[float] = None
    total_cholesterol: Optional[Measure] = None
    hdl: Optional[Measure] = None
    ldl: Optional[Measure] = None
    glucose: Optional[Measure] = None
    hba1c: Optional[Measure] = None
    egfr: Optional[float] = None
    creatinine: Optional[Measure] = None
    on_bp_medication: Tri = "unknown"
    on_statin: Tri = "unknown"
    resting_heart_rate: Optional[float] = None
    # Inputs used only by the team model (UCI Heart Disease); all optional.
    chest_pain_type: Optional[Literal["typical", "atypical", "non_anginal", "none"]] = None
    resting_ecg: Optional[Literal["normal", "st_t_abnormality", "lv_hypertrophy"]] = None
    max_heart_rate: Optional[float] = None  # highest heart rate reached on an exercise (treadmill) test
    # Coronary artery calcium (CT calcium scan), user-entered from their report; optional.
    cac_score: Optional[float] = None       # total Agatston score
    cac_vessels: Optional[CacVessels] = None


class FieldError(CamelModel):
    field: str
    code: str
    message: str


class FieldWarning(CamelModel):
    field: str
    message: str


class UrgentFlag(CamelModel):
    level: Literal["emergency"] = "emergency"
    reasons: list[str]
    message: str
    actions: list[str]


class Completeness(CamelModel):
    eligible: bool
    missing: list[str]
    reasons: list[str]


class ValidateResponse(CamelModel):
    valid: bool
    errors: list[FieldError]
    warnings: list[FieldWarning]
    urgent: Optional[UrgentFlag]
    completeness: dict[str, Completeness]


class RiskEstimate(CamelModel):
    value: float
    display: str


class AdditionalEstimate(CamelModel):
    label: str
    value: float
    display: str
    horizon_years: int


class RiskCategory(CamelModel):
    id: Literal["lower", "elevated", "higher", "insufficient"]
    label: str
    thresholds: str
    source: str


class Contributor(CamelModel):
    factor: str
    label: str
    value_display: Optional[str]
    direction: Literal["increases", "decreases", "neutral"]
    modifiable: bool
    magnitude: Optional[float]
    method: Literal["equation_term", "shap", "documented_rule"]
    provenance: Literal["user_entered", "derived"]


class MissingInput(CamelModel):
    field: str
    label: str
    impact: str


class BasedOn(CamelModel):
    field: str
    label: str
    value: str


class TopicSource(CamelModel):
    title: str
    publisher: str
    url: str


class EducationalTopic(CamelModel):
    """An area linked to one or more of the user's answers (CONTRACT §9). Never a located finding."""
    structure_id: str
    reason: str
    based_on: BasedOn                                   # primary answer
    all_based_on: list[BasedOn] = Field(default_factory=list)  # every answer linked to this structure
    sources: list[TopicSource] = Field(default_factory=list)


class ResultMetrics(CamelModel):
    auroc: Optional[float] = None
    auprc: Optional[float] = None
    brier: Optional[float] = None
    ci_note: Optional[str] = None


class ModelResult(CamelModel):
    model_id: str
    model_name: str
    model_version: str
    kind: Literal["validated_equation", "experimental_ml", "screening_summary"]
    experimental: bool
    prediction_type: str
    outcome: str
    horizon_years: Optional[int]
    eligible_population: str
    eligible: bool
    ineligible_reasons: list[str] = Field(default_factory=list)
    risk_estimate: Optional[RiskEstimate] = None
    additional_estimates: list[AdditionalEstimate] = Field(default_factory=list)
    risk_category: Optional[RiskCategory] = None
    contributors: list[Contributor] = Field(default_factory=list)
    missing_inputs: list[MissingInput] = Field(default_factory=list)
    interpretation: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    next_steps: list[str] = Field(default_factory=list)
    educational_topics: list[EducationalTopic] = Field(default_factory=list)
    metrics: Optional[ResultMetrics] = None
    # Non-contract extra: structured details a model wants to expose (e.g. Life's Essential 8 components).
    details: Optional[dict[str, Any]] = None


class CalciumSummary(CamelModel):
    """The user's own CT calcium score, categorised. A scan result they entered, never a model estimate."""
    source: Literal["ct_scan_user_entered"] = "ct_scan_user_entered"
    score: float
    category: Literal["none", "minimal", "mild", "moderate", "severe", "extreme"]
    label: str
    vessels: dict[str, float] = Field(default_factory=dict)   # per-artery scores if the report gave them
    per_vessel_given: bool = False
    meaning: list[str] = Field(default_factory=list)
    category_source: str
    sources: list[TopicSource] = Field(default_factory=list)


class PredictionResponse(CamelModel):
    request_id: str
    generated_at: str
    urgent: Optional[UrgentFlag]
    results: list[ModelResult]
    calcium: Optional[CalciumSummary] = None
