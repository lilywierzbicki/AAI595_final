import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CalciumSummary } from '../api/types';
import { useApp } from '../state/store';
import { CORONARY_RAW } from './anatomy3d';
import { makePlaqueMaterial } from './materials';

/**
 * Coronary calcium deposits, drawn ONLY from the user's own CT calcium score (or a clearly
 * labelled example the user switches on). Nothing here is inferred from questionnaire answers.
 *
 * Amount follows the score's MedlinePlus band. With per-artery scores the deposits go on those
 * arteries; with a total only they are spread the way calcium is most often found (LAD > RCA > LCx).
 * The exact spots along each artery are illustrative, weighted towards the first part of the
 * artery, where calcified plaque most often builds up.
 */

type Vessel = 'lm' | 'lad' | 'lcx' | 'rca';
export interface CalciumSpec { kind: 'measured' | 'example'; category: CalciumSummary['category']; vessels: Partial<Record<Vessel, number>>; perVessel: boolean }

const COUNT: Record<CalciumSummary['category'], (s: number) => number> = {
  none: () => 0,
  minimal: () => 2,
  mild: (s) => Math.round(3 + Math.min(4, s / 25)),
  moderate: (s) => Math.round(8 + Math.min(8, (s - 100) / 25)),
  severe: (s) => Math.round(16 + Math.min(14, (s - 300) / 50)),
  extreme: (s) => Math.round(30 + Math.min(15, (s - 1000) / 200)),
};
const SIZE: Record<CalciumSummary['category'], number> = { none: 0, minimal: 0.013, mild: 0.015, moderate: 0.018, severe: 0.021, extreme: 0.024 };
const TYPICAL_SHARE: Record<Vessel, number> = { lad: 0.45, rca: 0.3, lcx: 0.2, lm: 0.05 };

export function calciumSpec(calcium: CalciumSummary | null | undefined, example: boolean): CalciumSpec | null {
  if (calcium && calcium.score > 0) {
    return { kind: 'measured', category: calcium.category, vessels: calcium.vessels, perVessel: calcium.perVesselGiven };
  }
  if (!calcium && example) return { kind: 'example', category: 'moderate', vessels: {}, perVessel: false };
  return null;
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How many deposits each artery gets. */
function allocate(spec: CalciumSpec, score: number): Record<Vessel, number> {
  const out: Record<Vessel, number> = { lm: 0, lad: 0, lcx: 0, rca: 0 };
  const n = COUNT[spec.category](score);
  if (spec.perVessel) {
    const entries = (Object.entries(spec.vessels) as Array<[Vessel, number]>).filter(([, v]) => v > 0);
    const sum = entries.reduce((a, [, v]) => a + v, 0) || 1;
    for (const [k, v] of entries) out[k] = Math.max(1, Math.round((n * v) / sum));
    return out;
  }
  let left = n;
  for (const k of ['lad', 'rca', 'lcx', 'lm'] as Vessel[]) {
    if (k === 'lm' && n < 8) continue;
    out[k] = Math.round(n * TYPICAL_SHARE[k]);
    left -= out[k];
  }
  out.lad += Math.max(0, left);
  return out;
}

/** An irregular, rock-like nodule: icosphere with direction-based jitter (no cracks between faces). */
function nodule(r: () => number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const p1 = r() * 10, p2 = r() * 10;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = 1 + 0.22 * Math.sin(x * 3.1 + p1) * Math.cos(y * 2.7 + p2) + 0.12 * Math.sin(z * 4.3 + p1 * 0.5);
    pos.setXYZ(i, x * k, y * k, z * k);
  }
  return g;
}

export function buildCalcium(spec: CalciumSpec, score: number, curves: Array<{ key: string; curve: THREE.CatmullRomCurve3 }>): THREE.BufferGeometry | null {
  const byKey = Object.fromEntries(curves.map((c) => [c.key, c.curve]));
  const counts = allocate(spec, score);
  const r = rng(Math.round(score * 7) + (spec.perVessel ? 101 : 0) + (spec.kind === 'example' ? 7 : 0));
  const base = SIZE[spec.category];
  const parts: THREE.BufferGeometry[] = [];
  const P = new THREE.Vector3(), T = new THREE.Vector3(), N = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion(), m = new THREE.Matrix4(), s = new THREE.Vector3();

  const place = (curveKey: string, raw: keyof typeof CORONARY_RAW, uMin: number, uMax: number, bias: number) => {
    const curve = byKey[curveKey];
    if (!curve) return;
    const def = CORONARY_RAW[raw];
    const u = uMin + (uMax - uMin) * Math.pow(r(), bias);
    curve.getPointAt(u, P);
    curve.getTangentAt(u, T);
    // A direction perpendicular to the artery, at a random angle around it.
    N.crossVectors(T, Math.abs(T.dot(up)) > 0.9 ? new THREE.Vector3(1, 0, 0) : up).normalize();
    N.applyAxisAngle(T, r() * Math.PI * 2);
    const radius = def.r0 + (def.r1 - def.r0) * u;
    P.addScaledVector(N, radius * 0.8);
    const size = base * (0.7 + 0.6 * r());
    const g = nodule(r);
    q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), T);
    s.set(size, size * (0.8 + 0.3 * r()), size * (1.3 + 0.9 * r())); // elongated along the artery
    m.compose(P, q, s);
    g.applyMatrix4(m);
    parts.push(g);
  };

  for (let i = 0; i < counts.lad; i++) place(i % 5 === 4 && spec.category !== 'minimal' ? 'ladDiagonal' : 'lad', i % 5 === 4 && spec.category !== 'minimal' ? 'ladDiagonal' : 'lad', 0.04, 0.75, 1.7);
  for (let i = 0; i < counts.rca; i++) place('rca', 'rca', 0.04, 0.8, 1.5);
  for (let i = 0; i < counts.lcx; i++) place(i % 4 === 3 && spec.category !== 'minimal' ? 'lcxMarginal' : 'lcx', i % 4 === 3 && spec.category !== 'minimal' ? 'lcxMarginal' : 'lcx', 0.04, 0.7, 1.6);
  // Left main: the short trunk where the LAD and LCx begin.
  for (let i = 0; i < counts.lm; i++) place(i % 2 ? 'lcx' : 'lad', i % 2 ? 'lcx' : 'lad', 0.0, 0.07, 1);

  if (!parts.length) return null;
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  merged?.computeVertexNormals();
  return merged;
}

const IVORY = new THREE.Color('#F3ECDD');

export function Calcium({ coronaries }: { coronaries: Array<{ key: string; curve: THREE.CatmullRomCurve3 }> | null }) {
  const calcium = useApp((s) => s.prediction?.calcium ?? null);
  const example = useApp((s) => s.calciumExample);
  const spec = useMemo(() => calciumSpec(calcium, example), [calcium, example]);
  const score = calcium?.score ?? 180;
  const geometry = useMemo(() => (spec && coronaries ? buildCalcium(spec, score, coronaries) : null), [spec, score, coronaries]);
  const material = useMemo(() => {
    const m = makePlaqueMaterial();
    m.uniforms.uColor = { value: IVORY };
    m.depthWrite = true;
    return m;
  }, []);

  useFrame((_, dt) => {
    const target = geometry ? 1 : 0;
    const u = material.uniforms.uOpacity;
    u.value += (target - u.value) * (1 - Math.exp(-6 * Math.min(dt, 0.1)));
  });

  if (!geometry) return null;
  return <mesh geometry={geometry} material={material} renderOrder={8} />;
}
