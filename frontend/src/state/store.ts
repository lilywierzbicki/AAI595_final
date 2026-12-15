import { create } from 'zustand';
import type {
  AssessmentInput, BpmSource, ExplorerCategory, HealthResponse, PredictionResponse,
  ScenarioId, StructureId, UrgentFlag, VizCommand,
} from '../api/types';
import { heartbeat } from '../engine/heartbeat';

/** v3 (CONTRACT §10): one screen — the questionnaire on the left, the heart on the right. */
export type Screen = 'home';
/** docked = right side; explorer = centred heart + results panel; focus = one area up close */
export type HeartView = 'docked' | 'explorer' | 'focus';

export const ILLUSTRATIVE_BPM = 68;
export const SCENARIO_BPM: Partial<Record<ScenarioId, number>> = { normal_rhythm: 68, fast_rate_demo: 115, slow_rate_demo: 48 };
export const PALPITATIONS_LABEL = 'Illustrating the racing heartbeat you described — not a measurement';

/** results panel lifecycle. `key` identifies the answers the last run used. */
export interface Readout {
  status: 'idle' | 'running' | 'done' | 'invalid' | 'offline';
  step: string;
  key: string | null;
  note: string | null;
  errors: string[];
}

export const emptyInput = (): AssessmentInput => ({
  mode: 'quick', age: null, sex: null, heightCm: null, weightKg: null, smoking: 'unknown', diabetes: 'unknown',
  hypertension: 'unknown', familyHistoryCvd: 'unknown', knownCvd: 'unknown', physicalActivity: 'unknown', symptoms: [],
});

interface Toggles { labels: boolean; transparent: boolean; flow: boolean; paused: boolean }

export interface AppState {
  booted: boolean;
  screen: Screen;
  heartView: HeartView;
  returnView: HeartView;
  /** Explorer opened by mouse hover: leaving the heart region closes it (with hysteresis). */
  explorerViaHover: boolean;
  /** Show a clearly labelled example of coronary calcium when the user has no scan score. */
  calciumExample: boolean;
  explorerCategory: ExplorerCategory | null;
  focusedStructure: StructureId | null;
  focusReason: 'education' | 'result_topic' | 'user_selected' | null;
  scenario: ScenarioId;
  toggles: Toggles;
  reducedMotion: boolean;
  cameraResetToken: number;

  bpm: number;
  bpmSource: BpmSource;
  bpmNote: string | null;
  /** Visible caption explaining where the beat comes from (e.g. the palpitations illustration). */
  bpmLabel: string | null;
  measuredBpm: number | null;

  /** Choice answers live here; typed numbers live in `drafts` until a read-out run parses them. */
  input: AssessmentInput;
  drafts: Record<string, string>;
  units: Record<string, string>;
  fieldErrors: Record<string, string>;
  urgent: UrgentFlag | null;
  urgentOpen: boolean;

  backend: 'unknown' | 'online' | 'offline';
  health: HealthResponse | null;
  prediction: PredictionResponse | null;
  readout: Readout;

  liveMessage: string;
  heartHit: { cx: number; cy: number; r: number } | null;
  exploreHit: { cx: number; cy: number; r: number } | null;
  geometryReady: boolean;

  set: (p: Partial<AppState>) => void;
  setInput: (p: Partial<AssessmentInput>) => void;
  setToggle: (k: keyof Toggles, v: boolean) => void;
  dispatch: (cmd: VizCommand) => void;
  applyHeartRateSource: () => void;
  announce: (msg: string) => void;
  clearAnswers: () => void;
}

const defaultToggles: Toggles = { labels: false, transparent: false, flow: true, paused: false };
export const emptyReadout = (): Readout => ({ status: 'idle', step: '', key: null, note: null, errors: [] });

export const useApp = create<AppState>()((set, get) => ({
  booted: false,
  screen: 'home',
  heartView: 'docked',
  returnView: 'docked',
  explorerViaHover: false,
  calciumExample: false,
  explorerCategory: null,
  focusedStructure: null,
  focusReason: null,
  scenario: 'normal_rhythm',
  toggles: { ...defaultToggles },
  reducedMotion: typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  cameraResetToken: 0,

  bpm: ILLUSTRATIVE_BPM,
  bpmSource: 'illustrative',
  bpmNote: null,
  bpmLabel: null,
  measuredBpm: null,

  input: emptyInput(),
  drafts: {},
  units: {},
  fieldErrors: {},
  urgent: null,
  urgentOpen: false,

  backend: 'unknown',
  health: null,
  prediction: null,
  readout: emptyReadout(),

  liveMessage: '',
  heartHit: null,
  exploreHit: null,
  geometryReady: false,

  set: (p) => set(p),
  setInput: (p) => set((s) => ({ input: { ...s.input, ...p } })),
  setToggle: (k, v) => {
    set((s) => ({ toggles: { ...s.toggles, [k]: v } }));
    if (k === 'paused') heartbeat.setPaused(v);
  },
  announce: (msg) => {
    set({ liveMessage: '' });
    setTimeout(() => set({ liveMessage: msg }), 30);
  },

  /**
   * Fallback beat when no AI `heart_rate` event applies (CONTRACT §10):
   * measured resting HR > reported palpitations (labelled demo) > illustrative 68. Rhythm stays regular.
   */
  applyHeartRateSource: () => {
    const s = get();
    const hr = s.input.restingHeartRate;
    heartbeat.setRhythm('sinus');
    if (hr != null) {
      s.dispatch({ type: 'SET_HEART_RATE', bpm: hr, source: 'measured' });
      set({ bpmLabel: null, scenario: 'normal_rhythm' });
      return;
    }
    if (s.measuredBpm != null) set({ measuredBpm: null });
    if (s.input.symptoms.includes('palpitations')) {
      heartbeat.setBpm(SCENARIO_BPM.fast_rate_demo!);
      set({ scenario: 'fast_rate_demo', bpm: SCENARIO_BPM.fast_rate_demo!, bpmSource: 'scenario', bpmNote: null, bpmLabel: PALPITATIONS_LABEL });
      return;
    }
    heartbeat.setBpm(ILLUSTRATIVE_BPM);
    set({ scenario: 'normal_rhythm', bpm: ILLUSTRATIVE_BPM, bpmSource: 'illustrative', bpmNote: null, bpmLabel: null });
  },

  clearAnswers: () => {
    set({
      input: emptyInput(), drafts: {}, units: {}, fieldErrors: {}, urgent: null, urgentOpen: false,
      prediction: null, calciumExample: false, readout: emptyReadout(), heartView: 'docked', focusedStructure: null,
    });
    get().applyHeartRateSource();
    get().announce('Your answers were cleared from this page.');
  },

  dispatch: (cmd) => {
    const s = get();
    switch (cmd.type) {
      case 'SET_HEART_RATE': {
        const raw = cmd.bpm;
        const bpm = Math.max(35, Math.min(180, raw));
        const note = raw !== bpm ? `Animation shown at ${bpm} bpm (display range 35–180); your entered value was ${raw} bpm.` : null;
        heartbeat.setRhythm('sinus');
        heartbeat.setBpm(bpm);
        set({
          bpm, bpmSource: cmd.source, bpmNote: note, scenario: 'normal_rhythm',
          bpmLabel: null,
          ...(cmd.source === 'measured' ? { measuredBpm: raw } : {}),
        });
        return;
      }
      case 'ENTER_EXPLORER':
        // One explorer view: chambers, with labels, see-through and blood flow already on.
        set({
          heartView: 'explorer', returnView: 'explorer', explorerCategory: cmd.category ?? 'chambers',
          focusedStructure: null, focusReason: null,
          toggles: { ...s.toggles, labels: true, transparent: true, flow: true, paused: false },
        });
        heartbeat.setPaused(false);
        return;
      case 'EXIT_EXPLORER':
        set({ heartView: 'docked', returnView: 'docked', explorerViaHover: false, explorerCategory: null, focusedStructure: null, focusReason: null, toggles: { ...defaultToggles } });
        return;
      case 'FOCUS_ANATOMY': {
        const from = s.heartView === 'focus' ? s.returnView : s.heartView;
        set({ heartView: 'focus', returnView: from, explorerViaHover: false, focusedStructure: cmd.structureId, focusReason: cmd.reason ?? 'education' });
        return;
      }
      case 'SHOW_CIRCULATION':
        get().dispatch({ type: 'ENTER_EXPLORER', category: 'chambers' });
        return;
      case 'SHOW_EDUCATIONAL_SCENARIO':
        return; // rhythm demos are not user-selectable in v2/v3
      case 'RESET_VIEW':
        set({ cameraResetToken: s.cameraResetToken + 1 });
        return;
      case 'SHOW_RESULT':
        return; // results live in the results panel (CONTRACT §10)
    }
  },
}));
