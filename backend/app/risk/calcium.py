"""Coronary artery calcium (CAC) from the user's own CT calcium scan report.

This is a measured result the user types in, not something any model estimates. Calcium is never
inferred from questionnaire answers or risk scores: without a scan score there is no calcium to show.

Score bands (Agatston): MedlinePlus Medical Encyclopedia, "Heart CT scan"
https://medlineplus.gov/ency/article/007344.htm — 0 normal; 1–9 minimal; 10–99 mild; 100–299 moderate;
300–999 severe; 1000 or above extreme.
"""
from __future__ import annotations

from typing import Optional

from ..schemas import CalciumSummary, TopicSource
from ..validation import Normalized

CATEGORY_SOURCE = ("Agatston score bands from MedlinePlus (Heart CT scan): 0 none, 1–9 minimal, 10–99 mild, "
                   "100–299 moderate, 300–999 severe, 1000 or above extreme.")
SOURCES = [
    TopicSource(title="Heart CT scan (calcium scoring)", publisher="MedlinePlus", url="https://medlineplus.gov/ency/article/007344.htm"),
    TopicSource(title="Coronary Artery Calcium Test", publisher="American Heart Association",
                url="https://www.heart.org/en/health-topics/heart-attack/diagnosing-a-heart-attack/cac-test"),
]
VESSEL_NAMES = {"lm": "left main artery", "lad": "left anterior descending artery", "lcx": "left circumflex artery",
                "rca": "right coronary artery"}

BANDS = [
    (0, 0, "none", "No calcium found (score 0)"),
    (1, 9, "minimal", "Minimal calcium"),
    (10, 99, "mild", "Mild calcium"),
    (100, 299, "moderate", "Moderate calcium"),
    (300, 999, "severe", "Severe calcium"),
    (1000, float("inf"), "extreme", "Extreme calcium"),
]


def category(score: float) -> tuple[str, str]:
    """Band by lower bound, so decimal scores (e.g. 9.5) fall in the band below the next threshold."""
    s = max(0.0, score)
    if s == 0:
        return BANDS[0][2], BANDS[0][3]
    for lo, _hi, cid, label in reversed(BANDS[1:]):
        if s >= lo:
            return cid, label
    return BANDS[1][2], BANDS[1][3]  # 0 < s < 1


def _meaning(cid: str) -> list[str]:
    common = ("A calcium score measures hardened (calcified) plaque in the heart's arteries. It does not show how narrow "
              "an artery is, and soft plaque does not show up on it.")
    by = {
        "none": "A score of 0 is normal: no calcified plaque was seen, and the chance of a heart attack over the next several years is very low.",
        "minimal": "A small amount of calcium, a sign that plaque has started to build up in the artery walls.",
        "mild": "Some calcium, a sign of plaque building up in the artery walls (atherosclerosis).",
        "moderate": "A moderate amount of calcium, a sign of established plaque. Doctors often use this to decide on preventive treatment.",
        "severe": "A large amount of calcium, a sign of a lot of plaque. Doctors usually treat this as a reason to lower risk actively.",
        "extreme": "A very large amount of calcium, a sign of extensive plaque. This is worth a clear plan with your doctor.",
    }
    tail = "Your doctor can use this score together with your other results when deciding whether treatment is right for you."
    return [by[cid], common, tail]


def summarize(n: Normalized) -> Optional[CalciumSummary]:
    if n.cac_total is None:
        return None
    cid, label = category(n.cac_total)
    return CalciumSummary(
        score=round(n.cac_total, 1), category=cid, label=label,
        vessels={k: round(v, 1) for k, v in n.cac_vessels.items()}, per_vessel_given=bool(n.cac_vessels),
        meaning=_meaning(cid), category_source=CATEGORY_SOURCE, sources=SOURCES,
    )


def calcified_vessels(n: Normalized) -> list[str]:
    """Structure ids with calcium, from per-artery scores when given, else all three main arteries."""
    if n.cac_total is None or n.cac_total <= 0:
        return []
    if not n.cac_vessels:
        return ["coronary_lad", "coronary_lcx", "coronary_rca"]
    out: list[str] = []
    v = n.cac_vessels
    if v.get("lm", 0) > 0:
        out += ["coronary_lad", "coronary_lcx"]  # the left main splits into the LAD and LCx
    for key, sid in (("lad", "coronary_lad"), ("lcx", "coronary_lcx"), ("rca", "coronary_rca")):
        if v.get(key, 0) > 0 and sid not in out:
            out.append(sid)
    return out
