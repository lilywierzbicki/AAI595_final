import type { AssessmentInput, PredictionResponse, StructureId } from '../api/types';
import { STRUCTURE_IDS } from '../api/types';

/**
 * "Areas linked to your answers" (CONTRACT §9). Each area links one or more of the user's
 * answers to the structure those answers commonly affect over time. Never a located finding.
 */
export interface RelatedArea { structureId: StructureId; answers: string[] }

const toMgdl = (m: { value: number; unit: string } | null | undefined) => (m ? (m.unit === 'mmol/L' ? m.value * 38.67 : m.value) : null);

/** §9 mapping applied to the user's own answers (used when the service has not supplied `basedOn`). */
function fromAnswers(i: AssessmentInput): Array<{ id: StructureId; label: string }> {
  const out: Array<{ id: StructureId; label: string }> = [];
  const add = (label: string, ...ids: StructureId[]) => ids.forEach((id) => out.push({ id, label }));
  if (i.hypertension === 'yes') add('High blood pressure', 'left_ventricle', 'aorta');
  else if (i.systolicBp != null && i.systolicBp >= 130) add(`A blood pressure of ${i.systolicBp} mmHg`, 'left_ventricle', 'aorta');
  if (i.smoking === 'current') add('Smoking', 'coronary_lad', 'coronary_rca');
  if (i.smoking === 'former') add('Past smoking', 'coronary_lad', 'coronary_rca');
  const tc = toMgdl(i.totalCholesterol), hdl = toMgdl(i.hdl);
  if (tc != null && tc >= 240) add('High cholesterol', 'coronary_lad', 'coronary_rca');
  if (hdl != null && hdl < (i.sex === 'female' ? 50 : 40)) add('Low HDL cholesterol', 'coronary_lad', 'coronary_rca');
  if (i.diabetes === 'yes') add('Diabetes', 'coronary_lad', 'coronary_rca');
  if (i.symptoms.includes('palpitations')) add('A racing or fluttering heartbeat', 'sa_node', 'left_atrium');
  if (i.symptoms.includes('chest_pain_exertion')) add('Chest discomfort with exertion', 'coronary_lad');
  if (i.familyHistoryCvd === 'yes') add('Family history of heart disease', 'coronary_lad');
  return out;
}

export function relatedAreas(prediction: PredictionResponse | null, input: AssessmentInput): RelatedArea[] {
  if (!prediction) return [];
  const pairs: Array<{ id: StructureId; label: string }> = [];
  const topics = prediction.results.flatMap((r) => r.educationalTopics ?? []);
  const withBasis = topics.filter((t) => t.basedOn?.label);
  if (withBasis.length) {
    for (const t of withBasis) if ((STRUCTURE_IDS as readonly string[]).includes(t.structureId)) pairs.push({ id: t.structureId as StructureId, label: t.basedOn!.label });
  } else {
    pairs.push(...fromAnswers(input));
  }
  const map = new Map<StructureId, string[]>();
  for (const p of pairs) {
    const list = map.get(p.id) ?? [];
    if (!list.includes(p.label)) list.push(p.label);
    map.set(p.id, list);
  }
  return [...map.entries()].map(([structureId, answers]) => ({ structureId, answers }));
}

/** Symptoms are signs, not causes, so they get different wording from risk factors. */
const isSymptom = (label: string) => /palpitation|racing|flutter|irregular|chest discomfort/i.test(label);

const join = (items: string[]) => {
  const a = items.map((x, i) => (i === 0 ? x : x.charAt(0).toLowerCase() + x.slice(1)));
  return a.length <= 1 ? a[0] ?? '' : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};

/**
 * Risk factors: "High blood pressure and smoking can affect this area over time."
 * Symptoms: "You described palpitations, which is often linked to this area. Worth mentioning to a doctor."
 */
export function linkSentence(answers: string[]): string {
  const factors = answers.filter((a) => !isSymptom(a));
  const symptoms = answers.filter(isSymptom);
  const parts: string[] = [];
  if (factors.length) parts.push(`${join(factors)} can affect this area over time.`);
  if (symptoms.length) {
    const lower = join(symptoms.map((s) => s.charAt(0).toLowerCase() + s.slice(1)));
    parts.push(`You described ${lower}, which is often linked to this area. Worth mentioning to a doctor.`);
  }
  return parts.join(' ');
}
