"""Evaluation metrics with bootstrap confidence intervals, calibration and subgroup analysis."""
from __future__ import annotations

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (average_precision_score, brier_score_loss, confusion_matrix, f1_score, precision_score,
                             recall_score, roc_auc_score, roc_curve)


def youden_threshold(y, p) -> float:
    fpr, tpr, thr = roc_curve(y, p)
    return float(thr[np.argmax(tpr - fpr)])


def threshold_metrics(y, p, thr) -> dict:
    pred = (p >= thr).astype(int)
    tn, fp, fn, tp = confusion_matrix(y, pred, labels=[0, 1]).ravel()
    return {
        "threshold": round(float(thr), 4),
        "sensitivity": round(tp / (tp + fn), 4) if tp + fn else None,
        "specificity": round(tn / (tn + fp), 4) if tn + fp else None,
        "precision": round(float(precision_score(y, pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y, pred, zero_division=0)), 4),
        "f1": round(float(f1_score(y, pred, zero_division=0)), 4),
        "confusion_matrix": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
    }


def calibration(y, p, bins: int = 10) -> dict:
    eps = 1e-6
    logit = np.log(np.clip(p, eps, 1 - eps) / (1 - np.clip(p, eps, 1 - eps)))
    lr = LogisticRegression(C=1e6, max_iter=1000).fit(logit.reshape(-1, 1), y)
    slope = float(lr.coef_[0][0])
    # calibration-in-the-large: mean observed - mean predicted
    citl = float(np.mean(y) - np.mean(p))
    q = np.quantile(p, np.linspace(0, 1, bins + 1))
    idx = np.clip(np.searchsorted(q, p, side="right") - 1, 0, bins - 1)
    table = []
    for b in range(bins):
        m = idx == b
        if m.sum():
            table.append({"bin": b + 1, "n": int(m.sum()), "meanPredicted": round(float(p[m].mean()), 4),
                          "observed": round(float(y[m].mean()), 4)})
    return {"slope": round(slope, 3), "meanObservedMinusPredicted": round(citl, 4), "deciles": table}


def bootstrap_ci(y, p, fn, n_boot: int = 1000, seed: int = 20261104) -> tuple[float, float]:
    rng = np.random.default_rng(seed)
    n = len(y)
    vals = []
    for _ in range(n_boot):
        i = rng.integers(0, n, n)
        if y[i].min() == y[i].max():
            continue
        vals.append(fn(y[i], p[i]))
    return round(float(np.percentile(vals, 2.5)), 4), round(float(np.percentile(vals, 97.5)), 4)


def full_report(y, p, thr, weights=None, n_boot: int = 1000) -> dict:
    y = np.asarray(y).astype(int)
    p = np.asarray(p, dtype=float)
    rep = {
        "n": int(len(y)), "events": int(y.sum()), "prevalence": round(float(y.mean()), 4),
        "auroc": round(float(roc_auc_score(y, p)), 4), "auroc_ci95": bootstrap_ci(y, p, roc_auc_score, n_boot),
        "auprc": round(float(average_precision_score(y, p)), 4), "auprc_ci95": bootstrap_ci(y, p, average_precision_score, n_boot),
        "brier": round(float(brier_score_loss(y, p)), 4), "brier_ci95": bootstrap_ci(y, p, brier_score_loss, n_boot),
        "calibration": calibration(y, p),
        "at_threshold": threshold_metrics(y, p, thr),
    }
    if weights is not None:
        w = np.asarray(weights, dtype=float)
        ok = w > 0
        rep["survey_weighted_auroc"] = round(float(roc_auc_score(y[ok], p[ok], sample_weight=w[ok])), 4)
    return rep


def subgroup_report(y, p, groups: dict[str, np.ndarray], min_events: int = 10) -> dict:
    y = np.asarray(y).astype(int)
    p = np.asarray(p, dtype=float)
    out = {}
    for name, mask in groups.items():
        yy, pp = y[mask], p[mask]
        entry = {"n": int(mask.sum()), "events": int(yy.sum())}
        if yy.sum() >= min_events and (len(yy) - yy.sum()) >= min_events:
            entry.update({"auroc": round(float(roc_auc_score(yy, pp)), 4),
                          "auroc_ci95": bootstrap_ci(yy, pp, roc_auc_score, 500),
                          "brier": round(float(brier_score_loss(yy, pp)), 4),
                          "meanPredicted": round(float(pp.mean()), 4), "observed": round(float(yy.mean()), 4)})
        else:
            entry["note"] = f"Too few events (<{min_events}) for reliable metrics"
        out[name] = entry
    return out
