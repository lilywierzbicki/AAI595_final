"""'Areas linked to your answers' (CONTRACT §9).

Each topic links one or more of the user's answers to a heart structure that answer commonly affects
over time. The rules, reasons and sources live in shared/anatomy.json (`relatedAreas`). The same list is
attached to every model result because it depends only on the answers, never on a model's output.
"""
from __future__ import annotations

from ..anatomy import load_anatomy
from ..schemas import BasedOn, EducationalTopic, Measure, TopicSource
from ..validation import Normalized
from .calcium import calcified_vessels, category

HIGH_LDL_MG = 160
HIGH_TC_MG = 240
LOW_HDL_MG = {"male": 40, "female": 50}
HIGH_SBP = 130


def _fmt(m: Measure | None, mg: float | None) -> str:
    if m is not None:
        return f"{m.value:g} {m.unit}"
    return f"{mg:.0f} mg/dL" if mg is not None else ""


def triggered(n: Normalized) -> list[tuple[str, BasedOn]]:
    """(rule id, the answer that triggered it), in the documented order."""
    r = n.raw
    out: list[tuple[str, BasedOn]] = []
    if r.hypertension == "yes":
        out.append(("high_blood_pressure", BasedOn(field="hypertension", label="High blood pressure", value="Diagnosed")))
    elif n.sbp is not None and n.sbp >= HIGH_SBP:
        out.append(("high_blood_pressure", BasedOn(field="systolicBp", label="Blood pressure reading", value=f"{n.sbp:.0f} mmHg systolic")))
    if r.smoking in ("current", "former"):
        out.append(("smoking", BasedOn(field="smoking", label="Smoking", value="Current smoker" if r.smoking == "current" else "Former smoker")))
    if n.ldl_mg is not None and n.ldl_mg >= HIGH_LDL_MG:
        out.append(("high_cholesterol", BasedOn(field="ldl", label="High LDL cholesterol", value=_fmt(r.ldl, n.ldl_mg))))
    elif n.total_c_mg is not None and n.total_c_mg >= HIGH_TC_MG:
        out.append(("high_cholesterol", BasedOn(field="totalCholesterol", label="High cholesterol", value=_fmt(r.total_cholesterol, n.total_c_mg))))
    if n.hdl_mg is not None and n.sex in LOW_HDL_MG and n.hdl_mg < LOW_HDL_MG[n.sex]:
        out.append(("low_hdl", BasedOn(field="hdl", label="Low HDL cholesterol", value=_fmt(r.hdl, n.hdl_mg))))
    if r.diabetes == "yes":
        out.append(("diabetes", BasedOn(field="diabetes", label="Diabetes", value="Diagnosed")))
    if "palpitations" in r.symptoms:
        out.append(("palpitations", BasedOn(field="symptoms", label="Palpitations", value="Reported")))
    if "chest_pain_exertion" in r.symptoms:
        out.append(("exertional_chest_discomfort", BasedOn(field="symptoms", label="Chest discomfort with exertion", value="Reported")))
    if n.cac_total is not None and n.cac_total > 0:
        out.append(("coronary_calcium", BasedOn(field="cacScore", label="Coronary calcium score",
                                                value=f"{n.cac_total:g} ({category(n.cac_total)[1].lower()})")))
    if r.family_history_cvd == "yes":
        out.append(("family_history", BasedOn(field="familyHistoryCvd", label="Family history of heart disease", value="Reported")))
    return out


def related_areas(n: Normalized) -> list[EducationalTopic]:
    rules = {rule["id"]: rule for rule in load_anatomy()["relatedAreas"]["rules"]}
    by_structure: dict[str, dict] = {}
    for rule_id, based_on in triggered(n):
        rule = rules[rule_id]
        entries = rule["structures"]
        if rule_id == "coronary_calcium":
            keep = set(calcified_vessels(n))
            entries = [e for e in entries if e["structureId"] in keep]
        for entry in entries:
            t = by_structure.setdefault(entry["structureId"], {"reasons": [], "based_on": [], "sources": []})
            if entry["reason"] not in t["reasons"]:
                t["reasons"].append(entry["reason"])
            t["based_on"].append(based_on)
            for src in rule["sources"]:
                if src["url"] not in {s["url"] for s in t["sources"]}:
                    t["sources"].append(src)
    return [EducationalTopic(structure_id=sid, reason=" ".join(t["reasons"]), based_on=t["based_on"][0],
                             all_based_on=t["based_on"], sources=[TopicSource(**s) for s in t["sources"]])
            for sid, t in by_structure.items()]
