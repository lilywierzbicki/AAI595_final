"""Train and evaluate the experimental models. Run from the repository root:

    backend/.venv/bin/python -I backend/ml/train.py

Writes backend/ml/artifacts/{nhanes_cvd_experimental.joblib, metrics.json}.
Reproducible: fixed seeds, versioned preprocessing, recorded data flow.
"""
from __future__ import annotations

import json
import platform
import sys
import time
import warnings
from pathlib import Path

ML_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(ML_DIR.parent))  # backend/ (explicit; -I disables implicit paths)

import joblib  # noqa: E402
import lightgbm  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
import sklearn  # noqa: E402
import xgboost  # noqa: E402
from lightgbm import LGBMClassifier  # noqa: E402
from sklearn.ensemble import RandomForestClassifier  # noqa: E402
from sklearn.impute import SimpleImputer  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402
from sklearn.metrics import brier_score_loss, roc_auc_score  # noqa: E402
from sklearn.model_selection import GridSearchCV, StratifiedKFold, cross_val_predict, train_test_split  # noqa: E402
from sklearn.pipeline import Pipeline  # noqa: E402
from sklearn.preprocessing import StandardScaler  # noqa: E402
from sklearn.svm import SVC  # noqa: E402
from xgboost import XGBClassifier  # noqa: E402

from ml import datasets  # noqa: E402
from ml.evaluate import full_report, subgroup_report, youden_threshold  # noqa: E402

warnings.filterwarnings("ignore")
SEED = 42
PREPROCESSING_VERSION = "nhanes-harmonized-v1"
MODEL_VERSION = "0.1.0-experimental"
ARTIFACTS = ML_DIR / "artifacts"


def candidates(seed: int) -> dict:
    return {
        "logistic_regression": (Pipeline([("scale", StandardScaler()), ("clf", LogisticRegression(max_iter=2000))]),
                                {"clf__C": [0.01, 0.1, 1.0, 10.0]}),
        "random_forest": (RandomForestClassifier(n_estimators=300, random_state=seed, n_jobs=-1),
                          {"max_depth": [4, 6, 8], "min_samples_leaf": [10, 25]}),
        "xgboost": (XGBClassifier(learning_rate=0.05, subsample=0.8, colsample_bytree=0.9, random_state=seed,
                                  n_jobs=4, eval_metric="logloss"),
                    {"n_estimators": [200, 400], "max_depth": [2, 3]}),
        "lightgbm": (LGBMClassifier(learning_rate=0.05, min_child_samples=30, random_state=seed, verbose=-1, n_jobs=4),
                     {"n_estimators": [200, 400], "num_leaves": [7, 15]}),
        "svm_rbf": (Pipeline([("scale", StandardScaler()), ("clf", SVC(kernel="rbf", probability=True, random_state=seed))]),
                    {"clf__C": [0.5, 1.0]}),
    }


def subgroups(df: pd.DataFrame) -> dict:
    a = df["age"].to_numpy()
    s = df["sex_male"].to_numpy()
    return {"female": s == 0, "male": s == 1, "age_30_44": (a >= 30) & (a < 45), "age_45_59": (a >= 45) & (a < 60),
            "age_60_79": a >= 60}


def train_nhanes() -> dict:
    dev, dev_meta = datasets.load_nhanes("development")
    ext, ext_meta = datasets.load_nhanes("external")
    F = datasets.NHANES_FEATURES
    X, y = dev[F], dev["outcome"].astype(int)
    idx = np.arange(len(dev))
    i_trval, i_test = train_test_split(idx, test_size=0.2, stratify=y, random_state=SEED)
    i_train, i_val = train_test_split(i_trval, test_size=0.25, stratify=y.iloc[i_trval], random_state=SEED)
    cv = StratifiedKFold(5, shuffle=True, random_state=SEED)

    comparison = {}
    fitted = {}
    for name, (est, grid) in candidates(SEED).items():
        t0 = time.time()
        gs = GridSearchCV(est, grid, scoring="neg_log_loss", cv=cv, n_jobs=1)
        gs.fit(X.iloc[i_train], y.iloc[i_train])
        p_val = gs.best_estimator_.predict_proba(X.iloc[i_val])[:, 1]
        comparison[name] = {"best_params": {k: (v if not isinstance(v, np.generic) else v.item()) for k, v in gs.best_params_.items()},
                            "cv_log_loss": round(-gs.best_score_, 4),
                            "val_auroc": round(float(roc_auc_score(y.iloc[i_val], p_val)), 4),
                            "val_brier": round(float(brier_score_loss(y.iloc[i_val], p_val)), 4),
                            "fit_seconds": round(time.time() - t0, 1)}
        fitted[name] = (gs.best_estimator_, p_val)
        print(f"  {name}: {comparison[name]}", flush=True)

    # Selection rule (documented): prefer the simplest, most interpretable model (logistic regression) unless another
    # candidate improves validation AUROC by at least 0.01 without worse validation Brier score.
    chosen = "logistic_regression"
    lr = comparison[chosen]
    for name, c in comparison.items():
        if name == chosen:
            continue
        if c["val_auroc"] >= lr["val_auroc"] + 0.01 and c["val_brier"] <= lr["val_brier"] and \
                c["val_auroc"] > comparison[chosen]["val_auroc"]:
            chosen = name
    best_est, p_val = fitted[chosen]
    threshold = youden_threshold(y.iloc[i_val].to_numpy(), p_val)

    # Refit chosen configuration on train + validation, then evaluate once on the held-out test set and externally.
    final = sklearn.base.clone(best_est).fit(X.iloc[np.concatenate([i_train, i_val])], y.iloc[np.concatenate([i_train, i_val])])
    test = dev.iloc[i_test]
    p_test = final.predict_proba(test[F])[:, 1]
    p_ext = final.predict_proba(ext[F])[:, 1]
    test_rep = full_report(test["outcome"], p_test, threshold, weights=test["weight"])
    ext_rep = full_report(ext["outcome"], p_ext, threshold, weights=ext["weight"])
    test_sub = subgroup_report(test["outcome"], p_test, subgroups(test))
    ext_sub = subgroup_report(ext["outcome"], p_ext, subgroups(ext))

    # All candidates on the internal test set, for transparency (selection used validation only)
    for name, (est, _) in fitted.items():
        p = est.predict_proba(test[F])[:, 1]
        comparison[name]["test_auroc_trained_on_train_only"] = round(float(roc_auc_score(test["outcome"], p)), 4)

    background = X.iloc[i_train].sample(200, random_state=SEED)
    coef = None
    if chosen == "logistic_regression":
        clf = final.named_steps["clf"]
        sc = final.named_steps["scale"]
        coef = {f: {"coef_per_sd": round(float(c), 4), "sd": round(float(s), 4), "mean": round(float(m), 4),
                    "odds_ratio_per_unit": round(float(np.exp(c / s)), 4)}
                for f, c, s, m in zip(F, clf.coef_[0], sc.scale_, sc.mean_)}

    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    joblib.dump({"model": final, "features": F, "threshold": threshold, "algorithm": chosen,
                 "model_version": MODEL_VERSION, "preprocessing_version": PREPROCESSING_VERSION,
                 "background": background, "seed": SEED}, ARTIFACTS / "nhanes_cvd_experimental.joblib")

    return {
        "model_id": "nhanes_prevalent_cvd_experimental",
        "model_version": MODEL_VERSION, "preprocessing_version": PREPROCESSING_VERSION, "seed": SEED,
        "outcome": "Self-reported, physician-diagnosed cardiovascular disease at the time of the NHANES interview "
                   "(any of: heart failure, coronary heart disease, angina, heart attack, stroke). Cross-sectional prevalence, not future risk.",
        "population": "US civilian non-institutionalized adults aged 30–79 with complete data (NHANES 2017–March 2020).",
        "features": F,
        "feature_definitions": {
            "age": "years (RIDAGEYR)", "sex_male": "1 = male (RIAGENDR)", "bmi": "measured BMI, kg/m² (BMXBMI)",
            "smoking_current": "smoked ≥100 cigarettes and now smokes every day or some days (SMQ020/SMQ040)",
            "smoking_former": "smoked ≥100 cigarettes, now not at all", "diabetes": "ever told by a doctor (DIQ010; borderline = no)",
            "hypertension": "ever told high blood pressure (BPQ020)",
            "activity_level": "leisure-time moderate + 2×vigorous minutes/week: 0 <60, 1 60–149, 2 ≥150 (questionnaire wording differs between cycles)",
        },
        "data": {"development": dev_meta, "external_validation": ext_meta},
        "split": {"train": int(len(i_train)), "validation": int(len(i_val)), "test": int(len(i_test)),
                  "method": "stratified random split 60/20/20 of unique participants (one record per SEQN, so no person appears in two sets)"},
        "selection_rule": "Logistic regression unless another candidate improves validation AUROC by ≥0.01 with no worse validation Brier score.",
        "candidates": comparison, "selected_algorithm": chosen,
        "threshold": {"value": round(threshold, 4), "method": "Youden's J on the validation set (used only for sensitivity/specificity reporting)"},
        "class_imbalance": "No resampling or class weights, to preserve probability calibration; AUPRC reported alongside AUROC.",
        "internal_test": test_rep, "internal_test_subgroups": test_sub,
        "external_validation": ext_rep, "external_validation_subgroups": ext_sub,
        "logistic_coefficients": coef,
        "notes": [
            "Metrics are unweighted unless labelled survey-weighted; NHANES uses a complex sample design.",
            "Self-reported diagnoses are subject to recall error and under-diagnosis.",
            "External validation uses a later NHANES cycle (temporal validation) with slightly different physical activity questions.",
            "SHAP attributions describe the model's arithmetic, not causes.",
        ],
    }


def train_uci() -> dict:
    """Research comparison only. Not served: its inputs (chest-pain type, exercise test) are not collected by the app."""
    F = datasets.UCI_FEATURES
    cle = datasets.load_uci("cleveland")
    X, y = cle[F], cle["outcome"].astype(int)
    X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.3, stratify=y, random_state=SEED)
    cv = StratifiedKFold(5, shuffle=True, random_state=SEED)
    out = {"model_id": "uci_cleveland_research", "outcome": "Angiographic coronary artery disease (>50% diameter narrowing in any major vessel; num > 0)",
           "population": "Patients referred for coronary angiography at the Cleveland Clinic (1981–1984); external sites: Hungarian Institute of Cardiology, University Hospitals Zurich/Basel, VA Long Beach.",
           "features": F, "data": {"name": "UCI Heart Disease (id 45)", "url": "https://archive.ics.uci.edu/dataset/45/heart+disease",
                                   "license": datasets.LICENSE_UCI, "n_cleveland": int(len(cle)), "prevalence_cleveland": round(float(y.mean()), 4)},
           "served": False,
           "why_not_served": "Requires exercise-test and chest-pain-type inputs from a referred, symptomatic population; applying it to the general public would be inappropriate.",
           "models": {}}
    for name, (est, grid) in candidates(SEED).items():
        base = Pipeline([("impute", SimpleImputer(strategy="median")), ("m", est)])
        g = {f"m__{k}": v for k, v in grid.items()}
        gs = GridSearchCV(base, g, scoring="roc_auc", cv=cv).fit(X_tr, y_tr)
        p_te = gs.best_estimator_.predict_proba(X_te)[:, 1]
        thr = youden_threshold(y_tr.to_numpy(), cross_val_predict(gs.best_estimator_, X_tr, y_tr, cv=cv, method="predict_proba")[:, 1])
        entry = {"cv_auroc_train": round(float(gs.best_score_), 4),
                 "test": full_report(y_te, p_te, thr, n_boot=500), "external": {}}
        for site in ["hungarian", "switzerland", "va_long_beach"]:
            d = datasets.load_uci(site)
            p = gs.best_estimator_.predict_proba(d[F])[:, 1]
            yy = d["outcome"].astype(int)
            entry["external"][site] = {"n": int(len(d)), "prevalence": round(float(yy.mean()), 4),
                                       "auroc": round(float(roc_auc_score(yy, p)), 4) if yy.nunique() > 1 else None,
                                       "brier": round(float(brier_score_loss(yy, p)), 4)}
        out["models"][name] = entry
        print(f"  uci {name}: test AUROC {entry['test']['auroc']} external {entry['external']}", flush=True)
    return out


def main() -> None:
    t0 = time.time()
    print("Training NHANES experimental model…", flush=True)
    nh = train_nhanes()
    print("Training UCI research models…", flush=True)
    uci = train_uci()
    metrics = {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "environment": {"python": platform.python_version(), "sklearn": sklearn.__version__,
                        "xgboost": xgboost.__version__, "lightgbm": lightgbm.__version__, "numpy": np.__version__},
        "nhanes": nh, "uci": uci, "runtime_seconds": round(time.time() - t0, 1),
    }
    (ARTIFACTS / "metrics.json").write_text(json.dumps(metrics, indent=1, default=float))
    print(f"Done in {metrics['runtime_seconds']} s. Selected NHANES model: {nh['selected_algorithm']}; "
          f"test AUROC {nh['internal_test']['auroc']} {nh['internal_test']['auroc_ci95']}; "
          f"external AUROC {nh['external_validation']['auroc']} {nh['external_validation']['auroc_ci95']}")


if __name__ == "__main__":
    main()
