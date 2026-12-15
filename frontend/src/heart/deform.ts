/**
 * Cardiac contraction deformation, shared by every heart material (GLSL) and
 * by CPU-side particles/anchors (JS mirror) so walls, vessels and blood move
 * together.
 *
 * Ventricular systole: radial squeeze, base descending toward a nearly fixed
 * apex (longitudinal shortening) and a base-to-apex wringing twist.
 * Atrial systole: a small squeeze toward each atrial centre just before the
 * ventricles fire. Not a uniform scale.
 */
import { AXIS, AXIS_LEN, BASE, LA_CENTER, RA_CENTER, type V3 } from './anatomy3d';

const f = (v: number) => v.toFixed(4);
const vec = (v: V3) => `vec3(${f(v[0])}, ${f(v[1])}, ${f(v[2])})`;

export const DEFORM_GLSL = /* glsl */ `
uniform float uVent;
uniform float uAtr;
const vec3 H_BASE = ${vec(BASE)};
const vec3 H_AXIS = ${vec(AXIS)};
const float H_LEN = ${f(AXIS_LEN)};
const vec3 RA_C = ${vec(RA_CENTER)};
const vec3 LA_C = ${vec(LA_CENTER)};

vec3 rotAxis(vec3 v, vec3 k, float a) {
  float c = cos(a), s = sin(a);
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}

vec3 heartDeform(vec3 p) {
  vec3 rel = p - H_BASE;
  float s = dot(rel, H_AXIS);
  vec3 radial = rel - H_AXIS * s;
  float vesselMask = 1.0 - smoothstep(0.5, 0.78, p.y);
  float vw = smoothstep(-0.06, 0.2, s) * vesselMask;
  float sn = clamp(s / H_LEN, 0.0, 1.0);
  float c = uVent * vw;
  radial *= 1.0 - 0.085 * c * (0.55 + 0.45 * sn);
  float sNew = s + 0.075 * c * (1.0 - sn);
  radial = rotAxis(radial, H_AXIS, 0.17 * c * (sn - 0.25));
  vec3 q = H_BASE + H_AXIS * sNew + radial;

  float aw = (1.0 - smoothstep(-0.22, 0.05, s)) * vesselMask;
  float side = smoothstep(-0.36, -0.04, p.x);
  vec3 ac = mix(RA_C, LA_C, side);
  q += (ac - q) * (0.085 * uAtr - 0.025 * uVent) * aw;
  return q;
}
`;

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** JS mirror of heartDeform (writes into out). */
export function deformPoint(p: V3, vent: number, atr: number, out: V3): V3 {
  const rel: V3 = [p[0] - BASE[0], p[1] - BASE[1], p[2] - BASE[2]];
  const s = dot(rel, AXIS);
  let rx = rel[0] - AXIS[0] * s, ry = rel[1] - AXIS[1] * s, rz = rel[2] - AXIS[2] * s;
  const vesselMask = 1 - smooth(0.5, 0.78, p[1]);
  const vw = smooth(-0.06, 0.2, s) * vesselMask;
  const sn = Math.min(1, Math.max(0, s / AXIS_LEN));
  const c = vent * vw;
  const sq = 1 - 0.085 * c * (0.55 + 0.45 * sn);
  rx *= sq; ry *= sq; rz *= sq;
  const sNew = s + 0.075 * c * (1 - sn);
  const a = 0.17 * c * (sn - 0.25);
  const ca = Math.cos(a), sa = Math.sin(a);
  const [kx, ky, kz] = AXIS;
  const kd = kx * rx + ky * ry + kz * rz;
  const cx = ky * rz - kz * ry, cy = kz * rx - kx * rz, cz = kx * ry - ky * rx;
  const qx0 = rx * ca + cx * sa + kx * kd * (1 - ca);
  const qy0 = ry * ca + cy * sa + ky * kd * (1 - ca);
  const qz0 = rz * ca + cz * sa + kz * kd * (1 - ca);
  let qx = BASE[0] + AXIS[0] * sNew + qx0, qy = BASE[1] + AXIS[1] * sNew + qy0, qz = BASE[2] + AXIS[2] * sNew + qz0;
  const aw = (1 - smooth(-0.22, 0.05, s)) * vesselMask;
  const side = smooth(-0.36, -0.04, p[0]);
  const acx = RA_CENTER[0] + (LA_CENTER[0] - RA_CENTER[0]) * side;
  const acy = RA_CENTER[1] + (LA_CENTER[1] - RA_CENTER[1]) * side;
  const acz = RA_CENTER[2] + (LA_CENTER[2] - RA_CENTER[2]) * side;
  const k = (0.085 * atr - 0.025 * vent) * aw;
  qx += (acx - qx) * k; qy += (acy - qy) * k; qz += (acz - qz) * k;
  out[0] = qx; out[1] = qy; out[2] = qz;
  return out;
}
