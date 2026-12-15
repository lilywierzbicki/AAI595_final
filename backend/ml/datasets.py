"""Dataset loading and harmonisation. Each dataset is processed on its own; they are never concatenated.

NHANES (CDC/NCHS, public domain US government work, https://www.cdc.gov/nchs/nhanes/):
  * 2017–March 2020 pre-pandemic files (P_*.xpt): development data (train/validation/internal test).
  * August 2021–August 2023 files (*_L.xpt): temporally separate external validation.
  Outcome (cross-sectional): self-report of ever being told by a doctor or health professional of congestive heart
  failure (MCQ160B), coronary heart disease (MCQ160C), angina (MCQ160D), heart attack (MCQ160E) or stroke (MCQ160F).
  This is PREVALENT, self-reported disease at interview, not future incidence.

UCI Heart Disease (Janosi, Steinbrunn, Pfisterer, Detrano 1988; UCI ML Repository id 45, CC BY 4.0,
https://archive.ics.uci.edu/dataset/45/heart+disease): patients referred for coronary angiography at four sites.
  Outcome: angiographic coronary disease, >50% diameter narrowing in any major vessel (num > 0).
"""
from __future__ import annotations

import io
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

DATA_DIR = Path(__file__).resolve().parent / "data"

NHANES_FEATURES = ["age", "sex_male", "bmi", "smoking_current", "smoking_former", "diabetes", "hypertension", "activity_level"]
NHANES_SOURCES = {
    "development": {
        "name": "NHANES 2017–March 2020 pre-pandemic", "dir": "nhanes_2017_2020",
        "files": {k: f"P_{k}" for k in ["DEMO", "MCQ", "SMQ", "DIQ", "BPQ", "BMX", "PAQ"]},
        "url": "https://wwwn.cdc.gov/nchs/nhanes/continuousnhanes/default.aspx?Cycle=2017-2020",
        "weight": "WTMECPRP",
    },
    "external": {
        "name": "NHANES August 2021–August 2023", "dir": "nhanes_2021_2023",
        "files": {k: f"{k}_L" for k in ["DEMO", "MCQ", "SMQ", "DIQ", "BPQ", "BMX", "PAQ"]},
        "url": "https://wwwn.cdc.gov/nchs/nhanes/continuousnhanes/default.aspx?Cycle=2021-2023",
        "weight": "WTMEC2YR",
    },
}
LICENSE_NHANES = "Public domain (US federal government work, CDC/NCHS). Cite NCHS as the data source."
LICENSE_UCI = "Creative Commons Attribution 4.0 International (CC BY 4.0)"


def _read(cycle_dir: str, name: str) -> pd.DataFrame:
    df = pd.read_sas(DATA_DIR / cycle_dir / f"{name}.xpt", format="xport", encoding="latin1")
    # SAS stores exact zero as 5.4e-79 in XPORT; clean that up.
    num = df.select_dtypes("number").columns
    df[num] = df[num].mask(df[num].abs() < 1e-30, 0.0)
    return df


def _yes_no(s: pd.Series) -> pd.Series:
    return s.map({1.0: 1.0, 2.0: 0.0})


def _activity_dev(paq: pd.DataFrame) -> pd.Series:
    """2017–2020 leisure-time activity: PAQ650/655/660 (vigorous), PAQ665/670/675 (moderate)."""
    def minutes(flag, days, mins):
        f = paq[flag]
        d = paq[days].where(paq[days].between(1, 7))
        m = paq[mins].where(paq[mins].between(1, 1440))
        out = pd.Series(np.nan, index=paq.index)
        out[f == 2] = 0.0
        out[f == 1] = d[f == 1] * m[f == 1]
        return out
    vig = minutes("PAQ650", "PAQ655", "PAD660")
    mod = minutes("PAQ665", "PAQ670", "PAD675")
    return mod + 2 * vig  # vigorous minutes count double (2018 Physical Activity Guidelines / LE8)


def _activity_ext(paq: pd.DataFrame) -> pd.Series:
    """2021–2023 leisure-time activity: PAD790Q/U + PAD800 (moderate), PAD810Q/U + PAD820 (vigorous)."""
    per_week = {"D": 7.0, "W": 1.0, "M": 1 / 4.345, "Y": 1 / 52.14}

    def minutes(q, u, mins):
        freq = paq[q].where(paq[q] < 7777)
        unit = paq[u].astype(str).str.strip()
        m = paq[mins].where(paq[mins].between(1, 1440))
        weekly = freq * unit.map(per_week)
        out = weekly * m
        out[freq == 0] = 0.0
        return out
    mod = minutes("PAD790Q", "PAD790U", "PAD800")
    vig = minutes("PAD810Q", "PAD810U", "PAD820")
    return mod + 2 * vig


def activity_level(minutes_per_week: pd.Series) -> pd.Series:
    """0 = low (<60 min/wk), 1 = moderate (60–149), 2 = high (>=150). Matches the app's activity categories."""
    out = pd.Series(np.nan, index=minutes_per_week.index)
    out[minutes_per_week < 60] = 0
    out[(minutes_per_week >= 60) & (minutes_per_week < 150)] = 1
    out[minutes_per_week >= 150] = 2
    return out


def load_nhanes(which: str) -> tuple[pd.DataFrame, dict]:
    src = NHANES_SOURCES[which]
    t = {k: _read(src["dir"], v) for k, v in src["files"].items()}
    df = t["DEMO"][["SEQN", "RIAGENDR", "RIDAGEYR", src["weight"]]].rename(columns={src["weight"]: "weight"})
    for k in ["MCQ", "SMQ", "DIQ", "BPQ", "BMX", "PAQ"]:
        df = df.merge(t[k], on="SEQN", how="left")
    n_total = len(df)

    out = pd.DataFrame({"SEQN": df["SEQN"], "weight": df["weight"]})
    out["age"] = df["RIDAGEYR"]
    out["sex_male"] = (df["RIAGENDR"] == 1).astype(float)
    out["bmi"] = df["BMXBMI"]
    ever, now = df["SMQ020"], df["SMQ040"]
    smoking = pd.Series(np.nan, index=df.index, dtype=object)
    smoking[ever == 2] = "never"
    smoking[(ever == 1) & now.isin([1, 2])] = "current"
    smoking[(ever == 1) & (now == 3)] = "former"
    out["smoking_current"] = (smoking == "current").astype(float).where(smoking.notna())
    out["smoking_former"] = (smoking == "former").astype(float).where(smoking.notna())
    out["diabetes"] = df["DIQ010"].map({1.0: 1.0, 2.0: 0.0, 3.0: 0.0})  # 3 = borderline, not a diagnosis
    out["hypertension"] = _yes_no(df["BPQ020"])
    minutes = _activity_dev(df) if which == "development" else _activity_ext(df)
    out["activity_level"] = activity_level(minutes)

    cvd_cols = ["MCQ160B", "MCQ160C", "MCQ160D", "MCQ160E", "MCQ160F"]
    c = df[cvd_cols]
    y = pd.Series(np.nan, index=df.index)
    y[(c == 2).all(axis=1)] = 0.0
    y[(c == 1).any(axis=1)] = 1.0
    out["outcome"] = y

    flow = {"participants_in_files": int(n_total)}
    out = out[(out["age"] >= 30) & (out["age"] <= 79)]
    flow["aged_30_79"] = int(len(out))
    out = out[out["outcome"].notna()]
    flow["outcome_known"] = int(len(out))
    out = out.dropna(subset=NHANES_FEATURES)
    flow["complete_cases"] = int(len(out))
    flow["outcome_prevalence"] = float(out["outcome"].mean())
    meta = {"name": src["name"], "url": src["url"], "license": LICENSE_NHANES, "files": list(src["files"].values()),
            "flow": flow, "survey_weight": src["weight"]}
    return out.reset_index(drop=True), meta


UCI_COLUMNS = ["age", "sex", "cp", "trestbps", "chol", "fbs", "restecg", "thalach", "exang", "oldpeak", "slope", "ca", "thal", "num"]
UCI_SITES = {"cleveland": "processed.cleveland.data", "hungarian": "processed.hungarian.data",
             "switzerland": "processed.switzerland.data", "va_long_beach": "processed.va.data"}
# Features with acceptable completeness across sites (slope, ca, thal are largely missing outside Cleveland)
UCI_FEATURES = ["age", "sex", "cp", "trestbps", "chol", "fbs", "restecg", "thalach", "exang", "oldpeak"]


def load_uci(site: str) -> pd.DataFrame:
    with zipfile.ZipFile(DATA_DIR / "uci" / "heart+disease.zip") as z:
        raw = z.read(UCI_SITES[site]).decode("latin1")
    df = pd.read_csv(io.StringIO(raw), header=None, names=UCI_COLUMNS, na_values="?")
    df["outcome"] = (df["num"] > 0).astype(float)
    # In the Switzerland and some VA records serum cholesterol is coded 0 = not measured
    df.loc[df["chol"] == 0, "chol"] = np.nan
    df.loc[df["trestbps"] == 0, "trestbps"] = np.nan
    return df
