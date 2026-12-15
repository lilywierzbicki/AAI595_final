// Mirrors CONTRACT.md §3, §4 and §7. Keep in sync with the backend Pydantic models.

export const STRUCTURE_IDS = [
  'right_atrium', 'left_atrium', 'right_ventricle', 'left_ventricle', 'aorta', 'pulmonary_trunk',
  'pulmonary_veins', 'superior_vena_cava', 'inferior_vena_cava', 'coronary_rca', 'coronary_lad',
  'coronary_lcx', 'tricuspid_valve', 'pulmonary_valve', 'mitral_valve', 'aortic_valve', 'sa_node',
  'av_node', 'his_purkinje', 'myocardium',
] as const;
export type StructureId = (typeof STRUCTURE_IDS)[number];

export const EXPLORER_CATEGORIES = ['chambers', 'valves', 'coronary', 'vessels', 'circulation', 'conduction'] as const;
export type ExplorerCategory = (typeof EXPLORER_CATEGORIES)[number];

export const SCENARIO_IDS = ['normal_rhythm', 'fast_rate_demo', 'slow_rate_demo', 'af_rhythm_demo', 'coronary_narrowing_demo'] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];

export type BpmSource = 'measured' | 'illustrative' | 'scenario';

export type VizCommand =
  | { type: 'SET_HEART_RATE'; bpm: number; source: BpmSource }
  | { type: 'ENTER_EXPLORER'; category?: ExplorerCategory }
  | { type: 'EXIT_EXPLORER' }
  | { type: 'FOCUS_ANATOMY'; structureId: StructureId; reason?: 'education' | 'result_topic' | 'user_selected' }
  | { type: 'SHOW_CIRCULATION' }
  | { type: 'SHOW_EDUCATIONAL_SCENARIO'; scenarioId: ScenarioId }
  | { type: 'RESET_VIEW' }
  | { type: 'SHOW_RESULT'; requestId: string };


export type Tri = 'yes' | 'no' | 'unknown';
export type Measure = { value: number; unit: string } | null;
export type Symptom = 'chest_pain_now' | 'chest_pain_exertion' | 'severe_breathlessness' | 'stroke_signs' | 'fainting' | 'palpitations';
export const EMERGENCY_SYMPTOMS: Symptom[] = ['chest_pain_now', 'severe_breathlessness', 'stroke_signs', 'fainting'];

export interface AssessmentInput {
  mode: 'quick' | 'detailed';
  age: number | null;
  sex: 'female' | 'male' | null;
  heightCm: number | null;
  weightKg: number | null;
  smoking: 'never' | 'former' | 'current' | 'unknown';
  diabetes: Tri;
  hypertension: Tri;
  familyHistoryCvd: Tri;
  knownCvd: Tri;
  physicalActivity: 'low' | 'moderate' | 'high' | 'unknown';
  symptoms: Symptom[];
  systolicBp?: number | null;
  diastolicBp?: number | null;
  totalCholesterol?: Measure;
  hdl?: Measure;
  ldl?: Measure;
  glucose?: Measure;
  hba1c?: Measure;
  egfr?: number | null;
  creatinine?: Measure;
  onBpMedication?: Tri;
  onStatin?: Tri;
  restingHeartRate?: number | null;
  /** Team model (UCI) inputs, all optional. */
  chestPainType?: 'typical' | 'atypical' | 'non_anginal' | 'none' | null;
  restingEcg?: 'normal' | 'st_t_abnormality' | 'lv_hypertrophy' | null;
  maxHeartRate?: number | null;
  /** Coronary calcium (CT calcium scan) from the user's own report. */
  cacScore?: number | null;
  cacVessels?: { lm?: number | null; lad?: number | null; lcx?: number | null; rca?: number | null } | null;
}

export interface CalciumSummary {
  source: 'ct_scan_user_entered';
  score: number;
  category: 'none' | 'minimal' | 'mild' | 'moderate' | 'severe' | 'extreme';
  label: string;
  vessels: Partial<Record<'lm' | 'lad' | 'lcx' | 'rca', number>>;
  perVesselGiven: boolean;
  meaning: string[];
  categorySource: string;
  sources: Array<{ title: string; publisher: string; url: string }>;
}

export interface UrgentFlag { level: 'emergency'; reasons: string[]; message: string; actions: string[] }

export interface ValidateResponse {
  valid: boolean;
  errors: Array<{ field: string; code: string; message: string }>;
  warnings: Array<{ field: string; message: string }>;
  urgent: UrgentFlag | null;
  completeness: Record<string, { eligible: boolean; missing: string[]; reasons: string[] }>;
}

export interface Contributor {
  factor: string; label: string; valueDisplay: string | null;
  direction: 'increases' | 'decreases' | 'neutral'; modifiable: boolean; magnitude: number | null;
  method: 'equation_term' | 'shap' | 'documented_rule'; provenance: 'user_entered' | 'derived';
}

export interface ModelResult {
  modelId: string; modelName: string; modelVersion: string;
  kind: 'validated_equation' | 'experimental_ml' | 'screening_summary';
  experimental: boolean;
  predictionType: string;
  outcome: string;
  horizonYears: number | null;
  eligiblePopulation: string;
  eligible: boolean; ineligibleReasons: string[];
  riskEstimate: { value: number; display: string } | null;
  additionalEstimates: Array<{ label: string; value: number; display: string; horizonYears: number }>;
  riskCategory: { id: 'lower' | 'elevated' | 'higher' | 'insufficient'; label: string; thresholds: string; source: string } | null;
  contributors: Contributor[];
  missingInputs: Array<{ field: string; label: string; impact: string }>;
  interpretation: string[]; limitations: string[]; nextSteps: string[];
  /** CONTRACT §9: links one of the user's answers to the area it commonly affects (never a located finding). */
  educationalTopics: Array<{ structureId: string; reason: string; basedOn?: { field: string; label: string; value: string } }>;
  metrics?: { auroc?: number; auprc?: number; brier?: number; ciNote?: string };
  details?: {
    lifesEssential8?: { citation: string; components: Array<{ component: string; points: number | null; range?: [number, number]; basis: string }>; componentsScored: number; note: string };
    riskFactorSources?: Array<{ title: string; publisher: string; url: string }>;
    activityDefinitions?: Record<string, string>;
    [k: string]: unknown;
  };
}

export interface PredictionResponse { requestId: string; generatedAt: string; urgent: UrgentFlag | null; results: ModelResult[]; calcium?: CalciumSummary | null }

export interface ModelInfo {
  modelId: string; modelName: string; modelVersion: string; kind: ModelResult['kind']; experimental: boolean;
  outcome: string; horizonYears: number | null; eligiblePopulation: string;
  requiredInputs: string[]; optionalInputs: string[];
  dataSource: { name: string; url: string; license: string; notes: string };
  validation: { status: 'published_validation' | 'internal_holdout_only' | 'not_validated'; metrics?: Record<string, unknown>; subgroupMetrics?: unknown; notes: string };
  limitations: string[];
}

export interface HealthResponse { status: 'ok'; version: string; models: Record<string, 'ready' | 'unavailable'> }



// shared/anatomy.json (CONTRACT §5)
export interface AnatomyStructure {
  id: StructureId; name: string; category: ExplorerCategory; summary: string; normalFunction: string;
  relatedConditions: Array<{ name: string; explanation: string; whyItMatters: string }>;
  reasonableNextSteps: string[]; seekCareWhen: string[];
  sources: Array<{ title: string; publisher: string; url: string }>;
}
export interface AnatomyContent {
  version: string;
  structures: AnatomyStructure[];
  categories: Array<{ id: ExplorerCategory; title: string; description: string; structureIds: StructureId[] }>;
  scenarios: Array<{ id: ScenarioId; title: string; label: string; description: string }>;
}
