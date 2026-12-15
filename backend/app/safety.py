"""Emergency safeguards. Runs before any model; nothing downstream may soften these messages."""
from __future__ import annotations

from .schemas import UrgentFlag

EMERGENCY_SYMPTOMS = {
    "chest_pain_now": "Chest pain, pressure, or discomfort happening now",
    "severe_breathlessness": "Severe shortness of breath",
    "stroke_signs": "Possible stroke signs (face drooping, arm or leg weakness, speech difficulty)",
    "fainting": "Fainting or loss of consciousness",
}

EMERGENCY_MESSAGE = (
    "These symptoms can be signs of a medical emergency. Call your local emergency number now "
    "(911 in the US). Do not wait, and do not drive yourself. A risk estimate from this site cannot rule out "
    "an emergency, whatever it says."
)
EMERGENCY_ACTIONS = [
    "Call emergency services now (911 in the US, 112 in the EU, 999 in the UK).",
    "If you think you are having a stroke, note the time symptoms started.",
    "If a person is unresponsive and not breathing normally, start CPR and ask someone to find an AED.",
    "Do not wait for symptoms to pass and do not drive yourself to hospital.",
]


def urgent_from_symptoms(symptoms: list[str]) -> UrgentFlag | None:
    reasons = [EMERGENCY_SYMPTOMS[s] for s in symptoms if s in EMERGENCY_SYMPTOMS]
    if not reasons:
        return None
    return UrgentFlag(reasons=reasons, message=EMERGENCY_MESSAGE, actions=EMERGENCY_ACTIONS)
