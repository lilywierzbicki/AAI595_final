# Heart Risk — backend

A FastAPI service for the Heart Disease Risk Predictor. It provides risk calculation (PREVENT), the team's neural network, an experimental NHANES model, coronary calcium score bands and anatomy content. No AI language model is used. Every shape follows `CONTRACT.md` §7. Field names are camelCase on the wire.

> **Port: 8010.** Port 8000 on this machine is already taken by an unrelated app.

## Run

```bash
python3 -m venv backend/.venv && backend/.venv/bin/pip install -r backend/requirements.txt
```

```bash
backend/.venv/bin/uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8010
```

```bash
backend/.venv/bin/python -m pytest backend/tests -q -p no:cacheprovider
```

Retrain the experimental models. This takes about 45 seconds and is reproducible (seed 42):

```bash
backend/.venv/bin/python -I backend/ml/train.py
```

Interactive API docs: `http://127.0.0.1:8010/api/docs`.

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Service and per-model status |
| POST | `/api/assessment/validate` | Field errors and warnings, urgent-symptom flag, per-model eligibility and missing inputs |
| POST | `/api/risk/predict` | `PredictionResponse` with one `ModelResult` per model. Returns 422 with field errors if the input is invalid |
| GET | `/api/models/info` | Model cards: outcome, horizon, population, inputs, data source and licence, validation status and metrics, limitations |
| GET | `/api/anatomy/structures` | `shared/anatomy.json`: 20 structures, 6 categories, 5 scenarios, all with source URLs |

`ModelResult` has one non-contract extra, `details`:
- PREVENT: citation and the coefficient source.
- Screening: Life's Essential 8 components and the activity-category definitions.
- ML: algorithm and preprocessing version.

### Areas linked to your answers (`educationalTopics`)
Every result carries the same list, because it depends only on the answers, never on a model's output. Each entry is
`{ structureId, reason, basedOn: { field, label, value }, allBasedOn: [...], sources: [...] }`. There is one entry per structure: `basedOn` is the first linked answer, `allBasedOn` lists every linked answer, and `reason` joins their reasons. The rules, reasons and sources are in `shared/anatomy.json` → `relatedAreas`:

| Answer | Structures |
|---|---|
| Hypertension = yes, or systolic BP ≥ 130 | `left_ventricle`, `aorta` |
| Smoking current/former; LDL ≥ 160 or total cholesterol ≥ 240 mg/dL; HDL < 40 (men) / < 50 (women) mg/dL; diabetes = yes | `coronary_lad`, `coronary_rca` |
| Palpitations | `sa_node`, `left_atrium` |
| Chest discomfort with exertion; family history = yes | `coronary_lad` |

No such answers means an empty list. These are general associations, never a located finding.

Physical-activity answers mean: **low** = under 60, **moderate** = 60–149, **high** = 150 or more minutes per week of moderate-or-vigorous activity. Vigorous minutes count double.

## Models

### 1. AHA PREVENT base equations (`aha_prevent_base`): validated
- **Outcome:** first total CVD event (ASCVD or heart failure) within 10 years.
  - Additional estimates: 10-year ASCVD and heart failure.
  - 30-year estimates for ages 30–59 only.
- **Eligibility:**
  - Age 30–79 and no diagnosed CVD (an answer of "unknown" counts as missing).
  - SBP 90–180 mmHg, total cholesterol 130–320 mg/dL, HDL 20–100 mg/dL, eGFR 15–140.
  - Diabetes, current smoking, BP medication and statin answered yes/no.
  - Heart-failure estimates also need BMI 18.5–39.9.
  - eGFR can be derived from creatinine with race-free CKD-EPI 2021.
  - mmol/L and µmol/L inputs are converted.
- **Source:** Khan SS et al., *Circulation* 2024;149:430–449, doi:10.1161/CIRCULATIONAHA.123.067626 (Supplemental Tables S12A/B).
  - Coefficients are transcribed verbatim from the MIT-licensed R package **preventr 0.12.2** (`base_10yr` and `base_30yr` in `sysdata.rda`) into `app/risk/prevent_coefficients.json`.
- **Verification:** `tests/test_prevent.py` reproduces all 12 reference outputs in preventr's own test suite exactly, to 3 decimals. The profile is: female and male, age 50, SBP 160 on treatment, TC 200, HDL 45, diabetes, eGFR 90, BMI 35.

  | | 10-yr CVD | 10-yr ASCVD | 10-yr HF | 30-yr CVD | 30-yr ASCVD | 30-yr HF |
  |---|---|---|---|---|---|---|
  | Female | 14.7% | 9.2% | 8.1% | 53.0% | 35.4% | 39.0% |
  | Male | 16.3% | 10.2% | 10.6% | 51.4% | 34.9% | 42.4% |

  The tests also check that all terms are zero at the centring values and check CKD-EPI 2021 against known values.
- **Categories:** from the 10-year PREVENT-ASCVD estimate, using the 2026 ACC/AHA dyslipidemia guideline (low <3%, borderline 3–<5%, intermediate 5–<10%, high ≥10%). They map as:
  - `lower` = low
  - `elevated` = borderline or intermediate
  - `higher` = high, or LDL ≥190 mg/dL

  The mapping text is included in every response.
- **Contributors:** equation-term log-odds grouped by factor, relative to the equation's reference profile (age 55, non-HDL 3.5 mmol/L, HDL 1.3 mmol/L, SBP 130, eGFR 90).

### 2. Screening summary (`screening_summary`): rules, no percentage
- Scores Life's Essential 8 components using the published algorithm (Lloyd-Jones et al., *Circulation* 2022), but only components whose inputs are present. It never reports an LE8 total, because diet and sleep are not asked.
- Lists established risk factors (CDC and NHLBI).
- Its category is `insufficient` whenever PREVENT cannot run.

### 3. Experimental NHANES model (`nhanes_prevalent_cvd_experimental`): experimental, not clinically validated
- **Outcome (cross-sectional):** self-reported physician-diagnosed CVD at the time of the interview (CHF, CHD, angina, MI or stroke). **This is prevalence, not future risk.** It is presented as "how common diagnosed CVD is among similar survey participants".
- **Features:** age, sex, BMI, current smoking, former smoking, diabetes, diagnosed hypertension, activity level. These are harmonized across survey cycles.
- **Data:**
  - **Development:** NHANES 2017–March 2020 (P_* files), adults 30–79, 6,531 complete cases, 12.5% prevalence. Stratified 60/20/20 split of unique participants.
  - **External temporal validation:** NHANES 2021–2023 (*_L files), 4,922 complete cases, 12.6% prevalence.
  - Public domain (CDC/NCHS).
  - The datasets are never concatenated.
- **Model comparison on validation data:**

  | Model | Validation AUROC | Validation Brier |
  |---|---|---|
  | Logistic regression | 0.781 | 0.0956 |
  | Random forest | 0.773 | 0.0966 |
  | XGBoost | 0.776 | 0.0965 |
  | LightGBM | 0.765 | 0.0977 |
  | SVM (RBF) | 0.564 | 0.1073 |

  The documented rule is to prefer logistic regression unless another model gains ≥0.01 AUROC with no worse Brier. **Logistic regression was selected.**
- **Held-out internal test** (n = 1,307):
  - AUROC 0.801 (95% CI 0.768–0.833); AUPRC 0.374 (0.302–0.451); Brier 0.093 (0.082–0.104)
  - Calibration slope 1.01
  - At the Youden threshold of 0.094 (chosen on validation): sensitivity 0.84, specificity 0.62, precision 0.24, F1 0.37
- **External validation** (n = 4,922):
  - AUROC 0.813 (0.797–0.829); AUPRC 0.366 (0.333–0.404); Brier 0.093 (0.087–0.099)
  - Calibration slope 1.09; survey-weighted AUROC 0.826
- **External subgroup AUROC:**

  | Subgroup | AUROC |
  |---|---|
  | Female | 0.807 |
  | Male | 0.807 |
  | Age 30–44 | 0.721 (only 24 events, wide CI) |
  | Age 45–59 | 0.760 |
  | Age 60–79 | 0.748 |

- **Explanations:** per-prediction SHAP values (LinearExplainer, full 200-row background). A test checks that they sum exactly to the logit. They are associations, not causes.
- **When it runs:** only if every input is present and knownCvd ≠ yes.
- Full metrics, confusion matrices, calibration deciles and the data flow are in `ml/artifacts/metrics.json`.

### 4. UCI Heart Disease (`uci_cleveland_research`): research comparison, **not served**
- Cleveland site (303 patients), angiographic CAD outcome, 10 features. External validation on the Hungarian, Swiss and VA sites.
- Test AUROC: LR 0.897, RF 0.889, XGBoost 0.883, LightGBM 0.871, SVM 0.862.
- External AUROC: Hungarian 0.87–0.88, Switzerland 0.71–0.78, VA 0.72–0.75.
- Licence CC BY 4.0.
- **Not served:** it needs exercise-test and chest-pain inputs from a referred population, so applying it to the general public would be inappropriate.

**Not used:** Framingham (access and licensing not established here) and MIMIC-IV (requires credentialed access). Neither is claimed.

## Privacy

- Uvicorn access logs are disabled. Request bodies are never logged or echoed in validation errors.
- Nothing is stored. There is no database.
- Health data never goes in URLs.
- No answers are sent to any outside service.
- No HIPAA compliance or regulatory approval is claimed.

## Team model and calcium

- `team_mlp_uci_experimental`: the team's PyTorch network from `aai595_model.ipynb`, retrained by `ml/train_team_mlp.py` (seed 67; test accuracy 0.819, AUROC 0.886) and served in numpy from `ml/artifacts/team_mlp.json`, with exact SHAP values over its 9 inputs.
- `calcium`: the user's own CT calcium score (total and/or per artery), banded per MedlinePlus (0 / 1–9 / 10–99 / 100–299 / 300–999 / 1000+). Never estimated from other answers.
