import type { ReactNode } from 'react';
import { useApp } from '../state/store';
import type { AssessmentInput, Symptom, Tri, UrgentFlag } from '../api/types';
import { EMERGENCY_SYMPTOMS } from '../api/types';

/**
 * The whole questionnaire on one page (CONTRACT §10): plain numbered questions,
 * near-native controls, a deliberately hand-made, slightly uneven layout.
 */

const SYMPTOMS: Array<{ id: Symptom; label: string }> = [
  { id: 'chest_pain_now', label: 'chest pain, pressure or tightness right now' },
  { id: 'severe_breathlessness', label: 'really bad shortness of breath' },
  { id: 'stroke_signs', label: 'face drooping, arm weakness or trouble speaking' },
  { id: 'fainting', label: 'fainting or nearly fainting' },
  { id: 'chest_pain_exertion', label: 'chest discomfort when I’m active (not right now)' },
  { id: 'palpitations', label: 'a racing, fluttering or irregular heartbeat' },
];

export function clientUrgent(symptoms: Symptom[]): UrgentFlag | null {
  const hits = symptoms.filter((s) => EMERGENCY_SYMPTOMS.includes(s));
  if (!hits.length) return null;
  return {
    level: 'emergency',
    reasons: hits.map((h) => SYMPTOMS.find((s) => s.id === h)?.label ?? h),
    message: 'What you selected can be a sign of a medical emergency, such as a heart attack or stroke.',
    actions: [
      'Call your local emergency number now — 911 in the US, 112 in the EU, 999 in the UK.',
      'Do not drive yourself to the hospital.',
      'If you notice stroke signs, note the time they started and tell the responders.',
    ],
  };
}

function Q({ n, title, children, className = '' }: { n: number; title: ReactNode; children: ReactNode; className?: string }) {
  return (
    <fieldset className={`hb-q ${className}`}>
      <legend className="hb-legend"><span className="hb-n">{n}.</span> {title}</legend>
      {children}
    </fieldset>
  );
}

function Radios<K extends keyof AssessmentInput>({ k, options, inline = true }: { k: K; options: Array<[string, string]>; inline?: boolean }) {
  const s = useApp();
  const cur = s.input[k] as unknown as string | null;
  return (
    <div className={inline ? 'hb-inline' : 'hb-stack'}>
      {options.map(([v, label]) => (
        <label key={v} className="hb-choice">
          <input type="radio" name={k as string} value={v} checked={`${String(k)}_set` in s.drafts && cur === (v === '__null' ? null : v)}
            onChange={() => { s.setInput({ [k]: v === '__null' ? null : v } as Partial<AssessmentInput>); useApp.setState((st) => ({ drafts: { ...st.drafts, [`${String(k)}_set`]: '1' } })); }} />
          {label}
        </label>
      ))}
    </div>
  );
}

function Num({ id, label, unit, width, placeholder, after }: { id: string; label: string; unit?: string; width: string; placeholder?: string; after?: ReactNode }) {
  const value = useApp((s) => s.drafts[id] ?? '');
  const err = useApp((s) => s.fieldErrors[id]);
  return (
    <div className="hb-field">
      <label htmlFor={`q-${id}`} className="hb-label">{label}</label>
      <span className="flex flex-wrap items-center gap-2">
        <input id={`q-${id}`} className="hb-input mono" style={{ width }} inputMode="decimal" autoComplete="off" placeholder={placeholder} value={value}
          aria-invalid={!!err} aria-describedby={err ? `q-${id}-err` : undefined}
          onChange={(e) => useApp.setState((st) => ({ drafts: { ...st.drafts, [id]: e.target.value }, fieldErrors: { ...st.fieldErrors, [id]: '' } }))} />
        {unit && <span className="hb-unit">{unit}</span>}
        {after}
      </span>
      {err && <span id={`q-${id}-err`} className="hb-err" role="alert">{err}</span>}
    </div>
  );
}

function UnitSelect({ k, options, label }: { k: string; options: string[]; label: string }) {
  const v = useApp((s) => s.units[k] ?? options[0]);
  return (
    <select aria-label={label} className="hb-select" value={v} onChange={(e) => useApp.setState((st) => ({ units: { ...st.units, [k]: e.target.value } }))}>
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

const TRI: Array<[Tri, string]> = [['yes', 'yes'], ['no', 'no'], ['unknown', 'not sure']];

export function Questionnaire({ onCheck }: { onCheck: () => void }) {
  const s = useApp();
  const ft = (s.units.height ?? 'cm') === 'ft';

  const toggleSymptom = (id: Symptom, on: boolean) => {
    const next = on ? [...s.input.symptoms, id] : s.input.symptoms.filter((x) => x !== id);
    s.setInput({ symptoms: next });
    const urgent = clientUrgent(next);
    // Emergency interrupt fires on selection — never waits for the server.
    if (on && EMERGENCY_SYMPTOMS.includes(id)) useApp.setState({ urgent, urgentOpen: true });
    else useApp.setState({ urgent });
    // The beat follows a confirmed palpitations answer straight away (fallback order).
    if (id === 'palpitations') useApp.getState().applyHeartRateSource();
  };

  return (
    <form className="hb-form" noValidate aria-label="Questions about your heart" onSubmit={(e) => { e.preventDefault(); onCheck(); }}>
      <p className="hb-intro">A few questions about you. Answer what you can, skip the rest.</p>

      <Q n={1} title="Are you feeling any of these right now?">
        <div className="hb-stack">
          {SYMPTOMS.map((sy) => (
            <label key={sy.id} className="hb-choice">
              <input type="checkbox" checked={s.input.symptoms.includes(sy.id)} onChange={(e) => toggleSymptom(sy.id, e.target.checked)} />
              {sy.label}
            </label>
          ))}
        </div>
        {s.urgent && !s.urgentOpen && (
          <button type="button" className="hb-urgent" onClick={() => useApp.setState({ urgentOpen: true })}>
            <strong>Urgent:</strong> if this is happening now, call your local emergency number. Show what to do.
          </button>
        )}
      </Q>

      <div className="hb-row" style={{ marginTop: 30 }}>
        <Q n={2} title="How old are you?">
          <Num id="age" label="Age" unit="years" width="5.5rem" placeholder="52" />
        </Q>
        <Q n={3} title="Sex (at birth)" className="hb-grow">
          <Radios k="sex" options={[['female', 'female'], ['male', 'male'], ['__null', 'rather not say']]} />
        </Q>
      </div>

      <Q n={4} title="Height and weight" className="mt-5">
        <div className="hb-inline !gap-x-6">
          {ft ? (
            <div className="hb-field">
              <span className="hb-label">Height</span>
              <span className="flex items-center gap-2">
                <input aria-label="Height, feet" className="hb-input mono" style={{ width: '3.6rem' }} inputMode="numeric" value={s.drafts.heightFt ?? ''} onChange={(e) => useApp.setState((st) => ({ drafts: { ...st.drafts, heightFt: e.target.value }, fieldErrors: { ...st.fieldErrors, heightCm: '' } }))} />ft
                <input aria-label="Height, inches" className="hb-input mono" style={{ width: '3.6rem' }} inputMode="numeric" value={s.drafts.heightIn ?? ''} onChange={(e) => useApp.setState((st) => ({ drafts: { ...st.drafts, heightIn: e.target.value } }))} />in
                <UnitSelect k="height" options={['cm', 'ft']} label="Height unit" />
              </span>
              {s.fieldErrors.heightCm && <span className="hb-err" role="alert">{s.fieldErrors.heightCm}</span>}
            </div>
          ) : (
            <Num id="heightCm" label="Height" width="6rem" placeholder="170" after={<UnitSelect k="height" options={['cm', 'ft']} label="Height unit" />} />
          )}
          <Num id="weight" label="Weight" width="5.2rem" placeholder="72" after={<UnitSelect k="weight" options={['kg', 'lb']} label="Weight unit" />} />
        </div>
      </Q>

      <Q n={5} title="Do you smoke?" className="mt-8">
        <Radios k="smoking" options={[['never', 'never'], ['former', 'I used to'], ['current', 'yes'], ['unknown', 'rather not say']]} />
      </Q>

      <Q n={6} title="Has a doctor ever told you that you have…" className="mt-6">
        <div className="hb-grid">
          <span className="hb-sub">diabetes</span><Radios k="diabetes" options={TRI} />
          <span className="hb-sub">high blood pressure</span><Radios k="hypertension" options={TRI} />
          <span className="hb-sub">heart disease, heart attack, stroke or heart failure</span><Radios k="knownCvd" options={TRI} />
        </div>
      </Q>

      <div className="hb-row mt-7">
        <Q n={7} title="Parent or sibling with heart trouble young?" className="hb-grow">
          <Radios k="familyHistoryCvd" options={TRI} />
          <span className="hb-hint">(before 55 for men, 65 for women)</span>
        </Q>
        <Q n={8} title="How active are you?">
          <select aria-label="Activity in a typical week" className="hb-select" value={s.input.physicalActivity}
            onChange={(e) => s.setInput({ physicalActivity: e.target.value as AssessmentInput['physicalActivity'] })}>
            <option value="unknown">— pick one —</option>
            <option value="low">mostly inactive (under 60 min/week)</option>
            <option value="moderate">somewhat (60–149 min/week)</option>
            <option value="high">active (150+ min/week)</option>
          </select>
        </Q>
      </div>

      <Q n={9} title="If you ever get chest pain, what is it like?" className="mt-7">
        <Radios k="chestPainType" inline={false} options={[
          ['typical', 'pressure or tightness when I’m active that goes away when I rest'],
          ['atypical', 'chest pain, but not quite like that'],
          ['non_anginal', 'sharp or sore pain that doesn’t feel like my heart'],
          ['none', 'I don’t get chest pain'],
          ['__null', 'not sure'],
        ]} />
      </Q>

      <Q n={10} title={<>Your numbers <span className="hb-optional">(optional — from a recent check-up)</span></>} className="mt-9">
        <div className="hb-inline !items-start !gap-x-7 !gap-y-4">
          <Num id="systolicBp" label="Blood pressure (top number)" unit="mmHg" width="5.5rem" placeholder="128" />
          <div className="hb-field">
            <span className="hb-label">On blood-pressure pills?</span>
            <Radios k="onBpMedication" options={TRI} />
          </div>
          <Num id="totalCholesterol" label="Total cholesterol" width="5.5rem" placeholder="195" after={<UnitSelect k="chol" options={['mg/dL', 'mmol/L']} label="Cholesterol unit" />} />
          <Num id="hdl" label="HDL" width="4.6rem" placeholder="50" unit={s.units.chol ?? 'mg/dL'} />
          <div className="hb-field">
            <span className="hb-label">Taking a statin?</span>
            <Radios k="onStatin" options={TRI} />
          </div>
          <Num id="egfr" label="eGFR (kidney)" unit="mL/min" width="5rem" placeholder="90" />
          <Num id="restingHeartRate" label="Resting heart rate" unit="bpm" width="4.6rem" placeholder="64" />
          <Num id="glucose" label="Fasting blood sugar" unit="mg/dL" width="5rem" placeholder="95" />
        </div>
      </Q>

      <Q n={11} title={<>Heart test results <span className="hb-optional">(only if you’ve had them — skip otherwise)</span></>} className="mt-8">
        <div className="hb-inline !items-start !gap-x-8 !gap-y-4">
          <div className="hb-field">
            <label htmlFor="q-restingEcg" className="hb-label">Resting ECG said</label>
            <select id="q-restingEcg" className="hb-select" value={s.input.restingEcg ?? ''}
              onChange={(e) => s.setInput({ restingEcg: (e.target.value || null) as AssessmentInput['restingEcg'] })}>
              <option value="">— don’t know —</option>
              <option value="normal">normal</option>
              <option value="st_t_abnormality">ST-T wave abnormality</option>
              <option value="lv_hypertrophy">left ventricular hypertrophy (LVH)</option>
            </select>
          </div>
          <Num id="maxHeartRate" label="Highest heart rate on a treadmill test" unit="bpm" width="4.6rem" placeholder="150" />
        </div>
        <div className="mt-5">
          <Num id="cacScore" label="Coronary calcium score (from a CT calcium scan)" unit="Agatston" width="5.5rem" placeholder="0" />
          <details className="mt-2">
            <summary className="hb-hint cursor-pointer">my report lists a score for each artery</summary>
            <div className="hb-inline mt-2 !gap-x-5 !gap-y-3">
              <Num id="cacLm" label="Left main" width="4.4rem" placeholder="0" />
              <Num id="cacLad" label="LAD" width="4.4rem" placeholder="0" />
              <Num id="cacLcx" label="LCx" width="4.4rem" placeholder="0" />
              <Num id="cacRca" label="RCA" width="4.4rem" placeholder="0" />
            </div>
          </details>
          <span className="hb-hint">Only a CT scan can measure calcium in the heart’s arteries. If you haven’t had one, leave this blank.</span>
        </div>
      </Q>

      <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 pb-2">
        <button type="submit" className="hb-button">Check my heart</button>
        <button type="button" className="hb-link" onClick={() => useApp.getState().clearAnswers()}>clear answers</button>
      </div>
      <p className="hb-hint pb-4">Nothing is saved. Your answers are only used to work out your results.</p>
    </form>
  );
}
