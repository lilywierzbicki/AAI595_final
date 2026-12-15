import { api, ApiError } from '../api/client';
import type { AssessmentInput, Measure } from '../api/types';
import { emptyInput, useApp, type AppState } from '../state/store';
import { parseNum, validateNumber } from '../assessment/steps';

const kgFromLb = (lb: number) => lb * 0.45359237;
const cmFromFtIn = (ft: number, inch: number) => (ft * 12 + inch) * 2.54;

/** Number fields on the questionnaire: draft key → [min, max, label]. */
const RANGES: Record<string, [number, number, string]> = {
  age: [18, 110, 'Age'],
  systolicBp: [70, 250, 'Blood pressure'],
  egfr: [5, 200, 'eGFR'],
  restingHeartRate: [30, 220, 'Resting heart rate'],
  maxHeartRate: [60, 220, 'Highest heart rate on an exercise test'],
};
const CHOL: Record<string, { totalCholesterol: [number, number]; hdl: [number, number] }> = {
  'mg/dL': { totalCholesterol: [70, 500], hdl: [10, 150] },
  'mmol/L': { totalCholesterol: [1.8, 13], hdl: [0.26, 3.9] },
};

/** Parse the one-page questionnaire (choices + typed numbers) into an AssessmentInput. */
export function collectInput(s: Pick<AppState, 'input' | 'drafts' | 'units'>): { input: AssessmentInput; errors: Record<string, string>; hasAnswers: boolean } {
  const d = s.drafts;
  const errors: Record<string, string> = {};
  const input: AssessmentInput = { ...s.input };
  for (const [k, [min, max, label]] of Object.entries(RANGES)) {
    const e = validateNumber(d[k] ?? '', min, max, label);
    if (e) errors[k] = e; else (input as unknown as Record<string, unknown>)[k] = parseNum(d[k]);
  }
  // Height / weight with unit selects.
  if ((s.units.height ?? 'cm') === 'ft') {
    const ft = parseNum(d.heightFt), inch = parseNum(d.heightIn) ?? 0;
    const h = ft == null ? null : cmFromFtIn(ft, inch);
    if (h != null && (h < 120 || h > 230)) errors.heightCm = 'Height should be between 3 ft 11 in and 7 ft 6 in.';
    input.heightCm = h != null && !errors.heightCm ? Math.round(h * 10) / 10 : null;
  } else {
    const e = validateNumber(d.heightCm ?? '', 120, 230, 'Height (cm)');
    if (e) errors.heightCm = e; else input.heightCm = parseNum(d.heightCm);
  }
  const lb = (s.units.weight ?? 'kg') === 'lb';
  const wRaw = parseNum(d.weight);
  const w = wRaw == null ? null : lb ? kgFromLb(wRaw) : wRaw;
  if ((d.weight ?? '').trim() && wRaw == null) errors.weight = 'Weight: please enter a number.';
  else if (w != null && (w < 30 || w > 300)) errors.weight = lb ? 'Weight should be between 66 and 660 lb.' : 'Weight should be between 30 and 300 kg.';
  input.weightKg = w != null && !errors.weight ? Math.round(w * 10) / 10 : null;
  // Cholesterol with a shared unit.
  const unit = s.units.chol ?? 'mg/dL';
  for (const k of ['totalCholesterol', 'hdl'] as const) {
    const [min, max] = CHOL[unit][k];
    const e = validateNumber(d[k] ?? '', min, max, `${k === 'hdl' ? 'HDL' : 'Total cholesterol'} (${unit})`);
    const v = parseNum(d[k]);
    if (e) errors[k] = e; else input[k] = (v == null ? null : { value: v, unit }) as Measure;
  }
  // Fasting blood sugar (mg/dL) — used by the team model ("over 120 mg/dL").
  {
    const e = validateNumber(d.glucose ?? '', 40, 600, 'Fasting blood sugar (mg/dL)');
    const v = parseNum(d.glucose);
    if (e) errors.glucose = e; else input.glucose = (v == null ? null : { value: v, unit: 'mg/dL' }) as Measure;
  }
  // Coronary calcium score from the user's CT report: total and/or per artery.
  {
    const e = validateNumber(d.cacScore ?? '', 0, 10000, 'Calcium score');
    if (e) errors.cacScore = e; else input.cacScore = parseNum(d.cacScore);
    const vessels: NonNullable<AssessmentInput['cacVessels']> = {};
    for (const [draft, key, label] of [['cacLm', 'lm', 'Left main'], ['cacLad', 'lad', 'LAD'], ['cacLcx', 'lcx', 'LCx'], ['cacRca', 'rca', 'RCA']] as const) {
      const ve = validateNumber(d[draft] ?? '', 0, 10000, `${label} calcium score`);
      const v = parseNum(d[draft]);
      if (ve) errors[draft] = ve; else if (v != null) vessels[key] = v;
    }
    input.cacVessels = Object.keys(vessels).length ? vessels : null;
  }
  if (input.systolicBp != null && input.diastolicBp != null && input.diastolicBp >= input.systolicBp) errors.diastolicBp = 'The bottom number should be lower than the top number.';
  const anyNumber = [input.systolicBp, input.totalCholesterol, input.hdl, input.egfr, input.restingHeartRate].some((v) => v != null);
  input.mode = anyNumber ? 'detailed' : 'quick';
  // Anything actually answered: a symptom ticked, a radio chosen, a number typed, or activity picked.
  const blank = emptyInput();
  const hasAnswers = input.symptoms.length > 0 || input.physicalActivity !== blank.physicalActivity
    || Object.entries(d).some(([k, v]) => (k.endsWith('_set') ? true : (v ?? '').trim() !== ''));
  return { input, errors, hasAnswers };
}

let ctrl: AbortController | null = null;

/**
 * Results panel: when the answers changed since the last run, validate → predict with the risk
 * models (PREVENT, the team's neural network, calcium score). No AI language model is used.
 * Status lines mirror the real calls.
 */
export async function runReadout(force = false) {
  const st = useApp.getState();
  const { input, errors, hasAnswers } = collectInput(st);
  useApp.setState({ fieldErrors: errors });
  if (!hasAnswers) { useApp.setState({ readout: { ...useApp.getState().readout, status: 'idle', step: '' } }); return; }
  if (Object.keys(errors).length) {
    useApp.setState({ readout: { ...useApp.getState().readout, status: 'invalid', step: '', errors: Object.values(errors), key: null } });
    return;
  }
  const key = JSON.stringify(input);
  const cur = useApp.getState().readout;
  if (!force && cur.key === key && cur.status !== 'offline') return;

  ctrl?.abort();
  const c = new AbortController();
  ctrl = c;
  const patch = (p: Partial<AppState['readout']>) => { if (ctrl === c) useApp.setState((s) => ({ readout: { ...s.readout, ...p } })); };
  useApp.setState({ input, readout: { status: 'running', step: 'Checking your answers…', key, note: null, errors: [] } });

  try {
    const v = await api.validate(input);
    if (ctrl !== c) return;
    useApp.setState({ backend: 'online' });
    if (v.urgent) useApp.setState({ urgent: v.urgent, urgentOpen: true });
    if (!v.valid) { patch({ status: 'invalid', step: '', errors: v.errors.map((e) => e.message), key: null }); return; }
    patch({ step: 'Calculating with the risk models…' });
    const prediction = await api.predict(input);
    if (ctrl !== c) return;
    useApp.setState({ prediction });
    if (prediction.urgent) useApp.setState({ urgent: prediction.urgent, urgentOpen: true });
    // The beat follows the answers: measured resting rate > reported palpitations > example rate.
    useApp.getState().applyHeartRateSource();
    patch({ status: 'done', step: '' });
  } catch (err) {
    if (ctrl !== c || (err as Error).name === 'AbortError') return;
    const offline = err instanceof ApiError && err.kind === 'unavailable';
    if (err instanceof ApiError && err.kind === 'invalid') patch({ status: 'invalid', step: '', errors: [err.message], key: null });
    else patch({ status: 'offline', step: '', note: offline ? 'The analysis service isn’t reachable right now, so there are no results. Nothing was guessed.' : (err as Error).message, key: null });
    if (offline) useApp.setState({ backend: 'offline' });
    useApp.getState().applyHeartRateSource();
  }
}
