"""Train and export the team's neural-network model (from aai595_model.ipynb).

Reproduces the notebook step for step: same data, same columns, same seed (67), same
70/15/15 stratified split, same preprocessing, same 17 -> 6 -> 1 network, same optimiser
and 1000 epochs. Then it exports everything the server needs to run the model without
PyTorch: preprocessing parameters + network weights, as JSON.

Run (needs PyTorch: backend/.venv/bin/pip install -r backend/requirements-train.txt):
    backend/.venv/bin/python -I backend/ml/train_team_mlp.py

Data: UCI Heart Disease (Janosi, Steinbrunn, Pfisterer, Detrano, 1988), CC BY 4.0,
https://archive.ics.uci.edu/dataset/45/heart+disease. The four processed site files are
combined in the same order and format as the notebook's heart_disease_uci.csv (920 rows).
Outcome: num > 0, i.e. angiographic coronary artery disease (>50% diameter narrowing) in
patients who had been referred for coronary angiography.
"""
from __future__ import annotations

import io
import json
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
import torch
import torch.nn as nn
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.metrics import (accuracy_score, average_precision_score, brier_score_loss, confusion_matrix,
                             f1_score, precision_score, recall_score, roc_auc_score)
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from torch.utils.data import DataLoader, TensorDataset

HERE = Path(__file__).resolve().parent
ZIP = HERE / "data" / "uci" / "heart+disease.zip"
OUT = HERE / "artifacts" / "team_mlp.json"
SEED = 67

RAW_COLUMNS = ["age", "sex", "cp", "trestbps", "chol", "fbs", "restecg", "thalch", "exang",
               "oldpeak", "slope", "ca", "thal", "num"]
SITES = [("Cleveland", "processed.cleveland.data"), ("Hungary", "processed.hungarian.data"),
         ("Switzerland", "processed.switzerland.data"), ("VA Long Beach", "processed.va.data")]
CP = {1: "typical angina", 2: "atypical angina", 3: "non-anginal", 4: "asymptomatic"}
RESTECG = {0: "normal", 1: "st-t abnormality", 2: "lv hypertrophy"}

NUMERICAL = ["age", "trestbps", "chol", "thalch"]
CATEGORICAL = ["sex", "cp", "fbs", "restecg", "exang"]


def load_notebook_csv() -> pd.DataFrame:
    """The notebook's heart_disease_uci.csv, rebuilt from the official UCI files."""
    frames = []
    with zipfile.ZipFile(ZIP) as z:
        for name, member in SITES:
            d = pd.read_csv(io.StringIO(z.read(member).decode("latin1")), header=None,
                            names=RAW_COLUMNS, na_values="?")
            d.insert(0, "dataset", name)
            frames.append(d)
    df = pd.concat(frames, ignore_index=True)
    df.insert(0, "id", np.arange(1, len(df) + 1))
    df["sex"] = df["sex"].map({1: "Male", 0: "Female"})
    df["cp"] = df["cp"].map(CP)
    df["restecg"] = df["restecg"].map(RESTECG)
    df["fbs"] = df["fbs"].map({1: True, 0: False})
    df["exang"] = df["exang"].map({1: True, 0: False})
    cols = ["id", "age", "sex", "dataset", "cp", "trestbps", "chol", "fbs", "restecg", "thalch",
            "exang", "oldpeak", "slope", "ca", "thal", "num"]
    return df[cols]


class HeartDiseaseModel(nn.Module):
    def __init__(self, input_size: int):
        super().__init__()
        self.fc1 = nn.Linear(input_size, 6)
        self.relu = nn.ReLU()
        self.fc2 = nn.Linear(6, 1)

    def forward(self, x):
        return self.fc2(self.relu(self.fc1(x)))


def to_tensor(X) -> torch.Tensor:
    if hasattr(X, "toarray"):
        X = X.toarray()
    return torch.tensor(X, dtype=torch.float32)


def metrics(y_true, prob) -> dict:
    pred = (prob >= 0.5).astype(int)
    tn, fp, fn, tp = confusion_matrix(y_true, pred).ravel()
    rng = np.random.default_rng(SEED)
    aucs = []
    y_arr = np.asarray(y_true)
    for _ in range(1000):
        i = rng.integers(0, len(y_arr), len(y_arr))
        if len(set(y_arr[i])) == 2:
            aucs.append(roc_auc_score(y_arr[i], prob[i]))
    return {
        "n": int(len(y_arr)),
        "accuracy": round(float(accuracy_score(y_true, pred)), 4),
        "precision": round(float(precision_score(y_true, pred)), 4),
        "recall_sensitivity": round(float(recall_score(y_true, pred)), 4),
        "specificity": round(float(tn / (tn + fp)), 4),
        "f1": round(float(f1_score(y_true, pred)), 4),
        "auroc": round(float(roc_auc_score(y_true, prob)), 4),
        "auroc_95ci": [round(float(np.percentile(aucs, 2.5)), 4), round(float(np.percentile(aucs, 97.5)), 4)],
        "auprc": round(float(average_precision_score(y_true, prob)), 4),
        "brier": round(float(brier_score_loss(y_true, prob)), 4),
        "confusion_matrix": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
    }


def main() -> None:
    torch.manual_seed(SEED)  # notebook cell 1

    df = load_notebook_csv()
    X = df.drop(columns=["num"])
    y = (df["num"] > 0).astype(int)
    X = X.drop(columns=["dataset", "oldpeak", "slope", "ca", "thal"])

    X_train, X_temp, y_train, y_temp = train_test_split(X, y, test_size=0.30, random_state=SEED, stratify=y)
    X_val, X_test, y_val, y_test = train_test_split(X_temp, y_temp, test_size=0.50, random_state=SEED, stratify=y_temp)

    numerical_pipeline = Pipeline([("imputer", SimpleImputer(strategy="median")), ("scaler", StandardScaler())])
    categorical_pipeline = Pipeline([("imputer", SimpleImputer(strategy="most_frequent")),
                                     ("encoder", OneHotEncoder(handle_unknown="ignore"))])
    preprocessor = ColumnTransformer([("numerical", numerical_pipeline, NUMERICAL),
                                      ("categorical", categorical_pipeline, CATEGORICAL)])
    Xtr = to_tensor(preprocessor.fit_transform(X_train))
    Xva = to_tensor(preprocessor.transform(X_val))
    Xte = to_tensor(preprocessor.transform(X_test))
    ytr = torch.tensor(y_train.to_numpy(), dtype=torch.float32).reshape(-1, 1)
    yva = torch.tensor(y_val.to_numpy(), dtype=torch.float32).reshape(-1, 1)

    model = HeartDiseaseModel(Xtr.shape[1])
    loss_func = nn.BCEWithLogitsLoss()
    optimizer = torch.optim.Adam(model.parameters(), lr=0.001, weight_decay=0.01 / len(Xtr))
    loader = DataLoader(TensorDataset(Xtr, ytr), batch_size=200, shuffle=True)

    for epoch in range(1000):
        model.train()
        for xb, yb in loader:
            optimizer.zero_grad()
            loss = loss_func(model(xb), yb)
            loss.backward()
            optimizer.step()
        if (epoch + 1) % 200 == 0:
            model.eval()
            with torch.no_grad():
                print(f"epoch {epoch + 1}: val loss {loss_func(model(Xva), yva).item():.4f}")

    model.eval()
    with torch.no_grad():
        p_val = torch.sigmoid(model(Xva)).numpy().ravel()
        p_test = torch.sigmoid(model(Xte)).numpy().ravel()

    m_val, m_test = metrics(y_val, p_val), metrics(y_test, p_test)
    print("validation:", m_val)
    print("test:", m_test)

    # ---- export preprocessing + weights (the server runs this in numpy, no PyTorch needed)
    num = preprocessor.named_transformers_["numerical"]
    cat = preprocessor.named_transformers_["categorical"]
    enc = cat.named_steps["encoder"]
    cats = [[(c.item() if hasattr(c, "item") else c) for c in arr] for arr in enc.categories_]
    background = X_train.sample(n=60, random_state=SEED)[NUMERICAL + CATEGORICAL]
    sd = model.state_dict()
    artifact = {
        "model_id": "team_mlp_uci_experimental",
        "model_version": "1.0.0",
        "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source_notebook": "aai595_model.ipynb",
        "architecture": "Linear(17,6) -> ReLU -> Linear(6,1) -> sigmoid",
        "seed": SEED,
        "numerical": NUMERICAL,
        "categorical": CATEGORICAL,
        "num_median": [float(v) for v in num.named_steps["imputer"].statistics_],
        "num_mean": [float(v) for v in num.named_steps["scaler"].mean_],
        "num_scale": [float(v) for v in num.named_steps["scaler"].scale_],
        "cat_most_frequent": [(v.item() if hasattr(v, "item") else v) for v in cat.named_steps["imputer"].statistics_],
        "cat_categories": cats,
        "W1": sd["fc1.weight"].numpy().tolist(), "b1": sd["fc1.bias"].numpy().tolist(),
        "W2": sd["fc2.weight"].numpy().tolist(), "b2": sd["fc2.bias"].numpy().tolist(),
        "background": json.loads(background.to_json(orient="records")),
        "metrics": {"validation": m_val, "test": m_test},
        "data": {"name": "UCI Heart Disease (Cleveland, Hungary, Switzerland, VA Long Beach)",
                 "url": "https://archive.ics.uci.edu/dataset/45/heart+disease", "license": "CC BY 4.0",
                 "rows": int(len(df)), "train": int(len(X_train)), "validation": int(len(X_val)), "test": int(len(X_test)),
                 "positive_rate": round(float(y.mean()), 4)},
        "test_probabilities_check": [round(float(p), 6) for p in p_test[:20]],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(artifact, indent=1))
    print("wrote", OUT)

    # ---- check the numpy runner gives the same answers as PyTorch
    import sys
    sys.path.insert(0, str(HERE.parent))
    from app.risk.team_mlp import TeamMLP  # noqa: E402
    runner = TeamMLP(OUT)
    raw_test = X_test[NUMERICAL + CATEGORICAL].to_dict(orient="records")
    p_np = np.array([runner.probability(r) for r in raw_test])
    print("max |numpy - torch| on test set:", float(np.max(np.abs(p_np - p_test))))


if __name__ == "__main__":
    main()
