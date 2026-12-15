/**
 * Anatomical layout of the procedural heart in CONTRACT §2 coordinates:
 * +X = patient's left (viewer's right in an anterior view), +Y = superior,
 * +Z = anterior. Origin near the geometric centre; overall height ≈ 2 units.
 *
 * This is a stylised, educational model. Proportions follow standard
 * anatomical illustrations (anterior surface mostly right ventricle, apex
 * inferior-left-anterior, aortic arch passing posteriorly over the pulmonary
 * bifurcation, SVC/IVC on the patient's right) — not any individual's anatomy.
 */
import type { StructureId } from '../api/types';

export type V3 = [number, number, number];

/** Heart long axis: from the atrioventricular base plane centre to the apex. */
export const BASE: V3 = [-0.08, 0.16, 0.04];
export const APEX: V3 = [0.45, -0.88, 0.34];
const ax = [APEX[0] - BASE[0], APEX[1] - BASE[1], APEX[2] - BASE[2]];
const axLen = Math.hypot(ax[0], ax[1], ax[2]);
export const AXIS: V3 = [ax[0] / axLen, ax[1] / axLen, ax[2] / axLen];
export const AXIS_LEN = axLen;
export const RA_CENTER: V3 = [-0.5, 0.26, 0.02];
export const LA_CENTER: V3 = [0.08, 0.34, -0.36];

// ---- Chamber primitives for the signed-distance shell ----
export const PRIM = {
  lv: { a: [0.06, 0.02, -0.08] as V3, b: [0.4, -0.76, 0.29] as V3, r1: 0.43, r2: 0.12 },
  rv: { a: [-0.25, 0.0, 0.2] as V3, b: [0.16, -0.6, 0.38] as V3, r1: 0.37, r2: 0.11 },
  ra: { c: RA_CENTER, r: [0.27, 0.3, 0.26] as V3 },
  raApp: { c: [-0.34, 0.45, 0.25] as V3, r: [0.16, 0.07, 0.085] as V3 },
  la: { c: LA_CENTER, r: [0.34, 0.22, 0.25] as V3 },
  laApp: { c: [0.38, 0.36, 0.04] as V3, r: [0.13, 0.055, 0.085] as V3 },
};

export const SHELL_BOUNDS = { min: [-0.86, -1.0, -0.7] as V3, max: [0.7, 0.66, 0.62] as V3 };

// ---- Coronary arteries (raw control points; projected onto the shell surface in the worker) ----
export const CORONARY_RAW: Record<string, { id: StructureId; pts: V3[]; r0: number; r1: number }> = {
  rca: { id: 'coronary_rca', r0: 0.034, r1: 0.017, pts: [[-0.08, 0.36, 0.14], [-0.24, 0.24, 0.3], [-0.42, 0.1, 0.32], [-0.56, -0.06, 0.18], [-0.52, -0.2, -0.04], [-0.36, -0.3, -0.22], [-0.14, -0.38, -0.3], [0.06, -0.52, -0.24], [0.22, -0.7, -0.08]] },
  rcaMarginal: { id: 'coronary_rca', r0: 0.016, r1: 0.009, pts: [[-0.5, 0.0, 0.26], [-0.34, -0.24, 0.38], [-0.12, -0.44, 0.4]] },
  lad: { id: 'coronary_lad', r0: 0.034, r1: 0.014, pts: [[0.08, 0.38, 0.06], [0.2, 0.32, 0.18], [0.16, 0.16, 0.38], [0.14, -0.1, 0.48], [0.24, -0.4, 0.47], [0.36, -0.66, 0.42], [0.45, -0.84, 0.32]] },
  ladDiagonal: { id: 'coronary_lad', r0: 0.016, r1: 0.008, pts: [[0.16, 0.08, 0.42], [0.36, -0.06, 0.36], [0.52, -0.26, 0.24]] },
  lcx: { id: 'coronary_lcx', r0: 0.03, r1: 0.014, pts: [[0.12, 0.37, 0.05], [0.3, 0.3, -0.02], [0.46, 0.18, -0.12], [0.52, 0.02, -0.28], [0.4, -0.12, -0.42], [0.2, -0.2, -0.5]] },
  lcxMarginal: { id: 'coronary_lcx', r0: 0.016, r1: 0.008, pts: [[0.5, 0.1, -0.18], [0.62, -0.14, -0.08], [0.6, -0.4, 0.02]] },
};
/** Curves that also carve shallow grooves (AV and interventricular sulci). */
export const GROOVE_KEYS = ['rca', 'lad', 'lcx'];

// ---- Great vessels ----
export interface VesselDef { id: StructureId; pts: V3[]; r0: number; r1: number; blood: 'oxy' | 'venous'; fadeStart?: boolean; fadeEnd?: boolean }
export const VESSELS: Record<string, VesselDef> = {
  aorta: { id: 'aorta', blood: 'oxy', r0: 0.135, r1: 0.115, fadeEnd: true, pts: [[-0.02, 0.18, 0.02], [0.0, 0.44, 0.05], [0.02, 0.7, 0.03], [0.1, 0.88, -0.1], [0.26, 0.91, -0.3], [0.36, 0.75, -0.46], [0.38, 0.45, -0.52], [0.38, 0.05, -0.52]] },
  brachiocephalic: { id: 'aorta', blood: 'oxy', r0: 0.055, r1: 0.045, fadeEnd: true, pts: [[0.05, 0.86, -0.06], [-0.02, 0.98, -0.04], [-0.1, 1.12, -0.02]] },
  carotid: { id: 'aorta', blood: 'oxy', r0: 0.038, r1: 0.032, fadeEnd: true, pts: [[0.16, 0.9, -0.17], [0.17, 1.0, -0.17], [0.18, 1.12, -0.17]] },
  subclavian: { id: 'aorta', blood: 'oxy', r0: 0.042, r1: 0.036, fadeEnd: true, pts: [[0.26, 0.88, -0.29], [0.3, 0.98, -0.3], [0.38, 1.08, -0.31]] },
  pulmonaryTrunk: { id: 'pulmonary_trunk', blood: 'venous', r0: 0.108, r1: 0.098, pts: [[-0.06, 0.12, 0.3], [-0.01, 0.38, 0.34], [0.08, 0.57, 0.23], [0.13, 0.66, 0.08]] },
  lpa: { id: 'pulmonary_trunk', blood: 'venous', r0: 0.085, r1: 0.07, fadeEnd: true, pts: [[0.13, 0.66, 0.08], [0.3, 0.69, -0.04], [0.52, 0.65, -0.17], [0.7, 0.58, -0.24]] },
  rpa: { id: 'pulmonary_trunk', blood: 'venous', r0: 0.08, r1: 0.068, fadeEnd: true, pts: [[0.13, 0.66, 0.08], [0.0, 0.65, -0.12], [-0.25, 0.61, -0.22], [-0.64, 0.56, -0.24]] },
  svc: { id: 'superior_vena_cava', blood: 'venous', r0: 0.1, r1: 0.095, fadeEnd: true, pts: [[-0.5, 0.36, 0.02], [-0.5, 0.7, 0.0], [-0.49, 1.04, -0.02]] },
  ivc: { id: 'inferior_vena_cava', blood: 'venous', r0: 0.105, r1: 0.1, fadeEnd: true, pts: [[-0.45, 0.08, -0.06], [-0.46, -0.26, -0.12], [-0.47, -0.66, -0.14]] },
  lspv: { id: 'pulmonary_veins', blood: 'oxy', r0: 0.05, r1: 0.045, fadeEnd: true, pts: [[0.2, 0.42, -0.42], [0.46, 0.5, -0.5], [0.72, 0.55, -0.55]] },
  lipv: { id: 'pulmonary_veins', blood: 'oxy', r0: 0.05, r1: 0.045, fadeEnd: true, pts: [[0.22, 0.26, -0.45], [0.46, 0.24, -0.54], [0.72, 0.22, -0.58]] },
  rspv: { id: 'pulmonary_veins', blood: 'oxy', r0: 0.05, r1: 0.045, fadeEnd: true, pts: [[-0.04, 0.42, -0.42], [-0.26, 0.48, -0.52], [-0.52, 0.5, -0.58]] },
  ripv: { id: 'pulmonary_veins', blood: 'oxy', r0: 0.05, r1: 0.045, fadeEnd: true, pts: [[-0.04, 0.26, -0.45], [-0.26, 0.24, -0.55], [-0.52, 0.22, -0.6]] },
};

// ---- Valves (centre, flow direction, radius, leaflet count) ----
export interface ValveDef { id: StructureId; c: V3; n: V3; r: number; leaflets: number; kind: 'av' | 'semilunar' }
export const VALVES: ValveDef[] = [
  { id: 'tricuspid_valve', c: [-0.31, 0.08, 0.12], n: [0.45, -0.75, 0.35], r: 0.12, leaflets: 3, kind: 'av' },
  { id: 'mitral_valve', c: [0.1, 0.1, -0.13], n: [0.35, -0.85, 0.35], r: 0.11, leaflets: 2, kind: 'av' },
  { id: 'aortic_valve', c: [-0.02, 0.22, 0.03], n: [0.04, 1, 0.08], r: 0.088, leaflets: 3, kind: 'semilunar' },
  { id: 'pulmonary_valve', c: [-0.05, 0.17, 0.3], n: [0.15, 0.95, 0.12], r: 0.088, leaflets: 3, kind: 'semilunar' },
];

// ---- Conduction system ----
export const SA_NODE: V3 = [-0.42, 0.47, 0.2];
export const AV_NODE: V3 = [-0.17, 0.1, 0.02];
export const CONDUCTION = {
  atrial: [
    [SA_NODE, [-0.36, 0.3, 0.16], [-0.26, 0.18, 0.08], AV_NODE] as V3[],
    [SA_NODE, [-0.2, 0.48, 0.02], [0.05, 0.46, -0.18], [0.28, 0.4, -0.3]] as V3[],
    [SA_NODE, [-0.58, 0.3, 0.12], [-0.6, 0.1, -0.02], [-0.42, 0.06, -0.06]] as V3[],
  ],
  ventricular: [
    [AV_NODE, [-0.06, 0.02, 0.12], [0.06, -0.2, 0.22], [0.2, -0.46, 0.27], [0.35, -0.72, 0.3]] as V3[],
    [AV_NODE, [-0.06, 0.02, 0.12], [0.02, -0.18, 0.28], [0.06, -0.44, 0.36], [0.12, -0.6, 0.4]] as V3[],
    [[0.2, -0.46, 0.27], [0.36, -0.4, 0.14], [0.48, -0.18, 0.02]] as V3[],
    [[0.35, -0.72, 0.3], [0.46, -0.55, 0.1], [0.5, -0.3, -0.12]] as V3[],
    [[0.06, -0.44, 0.36], [-0.12, -0.3, 0.4], [-0.3, -0.12, 0.34]] as V3[],
  ],
};

// ---- Blood-flow pathways (CatmullRom control points). uAV / uSL mark valve crossings (fractions of path). ----
export interface FlowPath { pts: V3[]; blood: 'oxy' | 'venous'; weight: number }
const toRA_SVC: V3[] = [[-0.49, 1.02, -0.02], [-0.5, 0.66, 0.0], [-0.5, 0.34, 0.04]];
const toRA_IVC: V3[] = [[-0.47, -0.64, -0.14], [-0.46, -0.24, -0.11], [-0.48, 0.12, -0.01]];
const rightHeart: V3[] = [[-0.44, 0.2, 0.08], [-0.31, 0.08, 0.12], [-0.14, -0.12, 0.26], [0.04, -0.4, 0.33], [0.02, -0.2, 0.36], [-0.04, 0.02, 0.33], [-0.05, 0.2, 0.31], [0.0, 0.42, 0.33], [0.1, 0.6, 0.2], [0.13, 0.66, 0.08]];
const toLPA: V3[] = [[0.32, 0.69, -0.05], [0.52, 0.65, -0.17], [0.7, 0.58, -0.24]];
const toRPA: V3[] = [[0.0, 0.65, -0.12], [-0.25, 0.61, -0.22], [-0.64, 0.56, -0.24]];
const leftHeart: V3[] = [[0.08, 0.32, -0.34], [0.1, 0.12, -0.14], [0.2, -0.14, 0.0], [0.33, -0.52, 0.16], [0.22, -0.3, 0.12], [0.06, -0.04, 0.06], [-0.02, 0.22, 0.03], [0.0, 0.46, 0.05]];
const aortaOut: V3[] = [[0.02, 0.7, 0.03], [0.1, 0.88, -0.1], [0.26, 0.91, -0.3], [0.36, 0.75, -0.46], [0.38, 0.45, -0.52], [0.38, 0.05, -0.52]];
const pv = (key: 'lspv' | 'lipv' | 'rspv' | 'ripv') => [...VESSELS[key].pts].reverse() as V3[];

export const FLOW_PATHS: FlowPath[] = [
  { blood: 'venous', weight: 1, pts: [...toRA_SVC, ...rightHeart, ...toLPA] },
  { blood: 'venous', weight: 1, pts: [...toRA_SVC, ...rightHeart, ...toRPA] },
  { blood: 'venous', weight: 1, pts: [...toRA_IVC, ...rightHeart, ...toLPA] },
  { blood: 'venous', weight: 1, pts: [...toRA_IVC, ...rightHeart, ...toRPA] },
  { blood: 'oxy', weight: 0.8, pts: [...pv('lspv'), ...leftHeart, ...aortaOut] },
  { blood: 'oxy', weight: 0.8, pts: [...pv('lipv'), ...leftHeart, ...aortaOut] },
  { blood: 'oxy', weight: 0.8, pts: [...pv('rspv'), ...leftHeart, ...aortaOut] },
  { blood: 'oxy', weight: 0.8, pts: [...pv('ripv'), ...leftHeart, ...aortaOut.slice(0, 2), ...VESSELS.brachiocephalic.pts.slice(1)] },
];

// ---- Label / hotspot anchors ----
export const ANCHORS: Partial<Record<StructureId, V3>> = {
  right_atrium: [-0.74, 0.28, 0.12],
  left_atrium: [0.36, 0.4, -0.5],
  right_ventricle: [-0.12, -0.24, 0.52],
  left_ventricle: [0.6, -0.36, 0.1],
  myocardium: [0.3, -0.66, 0.4],
  aorta: [0.04, 0.78, 0.15],
  pulmonary_trunk: [0.07, 0.48, 0.42],
  pulmonary_veins: [0.66, 0.5, -0.54],
  superior_vena_cava: [-0.56, 0.86, 0.06],
  inferior_vena_cava: [-0.48, -0.52, -0.04],
  tricuspid_valve: VALVES[0].c,
  mitral_valve: VALVES[1].c,
  aortic_valve: VALVES[2].c,
  pulmonary_valve: VALVES[3].c,
  sa_node: SA_NODE,
  av_node: AV_NODE,
  his_purkinje: [0.2, -0.46, 0.27],
};
/** Structures that sit inside the heart (focus makes the shell translucent). */
export const INTERNAL: StructureId[] = ['tricuspid_valve', 'mitral_valve', 'aortic_valve', 'pulmonary_valve', 'av_node', 'his_purkinje', 'left_atrium'];

/** Region ids written into the shell's vertex attribute. */
export const REGION: Record<string, number> = { left_ventricle: 0, right_ventricle: 1, right_atrium: 2, left_atrium: 3 };
