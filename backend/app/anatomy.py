"""Educational anatomy content (shared/anatomy.json) and the closed sets of IDs from CONTRACT §3."""
from __future__ import annotations

import json
from functools import lru_cache
from typing import Any

from .config import ANATOMY_PATH

STRUCTURE_IDS: frozenset[str] = frozenset({
    "right_atrium", "left_atrium", "right_ventricle", "left_ventricle", "aorta", "pulmonary_trunk",
    "pulmonary_veins", "superior_vena_cava", "inferior_vena_cava", "coronary_rca", "coronary_lad",
    "coronary_lcx", "tricuspid_valve", "pulmonary_valve", "mitral_valve", "aortic_valve", "sa_node",
    "av_node", "his_purkinje", "myocardium",
})
CATEGORY_IDS: frozenset[str] = frozenset({"chambers", "valves", "coronary", "vessels", "circulation", "conduction"})
SCENARIO_IDS: frozenset[str] = frozenset({
    "normal_rhythm", "fast_rate_demo", "slow_rate_demo", "af_rhythm_demo", "coronary_narrowing_demo",
})


@lru_cache(maxsize=1)
def load_anatomy() -> dict[str, Any]:
    with open(ANATOMY_PATH, encoding="utf-8") as f:
        return json.load(f)


def structure(structure_id: str) -> dict[str, Any] | None:
    for s in load_anatomy()["structures"]:
        if s["id"] == structure_id:
            return s
    return None
