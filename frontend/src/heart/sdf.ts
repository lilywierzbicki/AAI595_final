/** Signed-distance description of the heart shell and its chamber cavities (pure math, worker-safe). */
import { BASE, AXIS, PRIM, CORONARY_RAW, GROOVE_KEYS, type V3 } from './anatomy3d';

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function sdRoundCone(px: number, py: number, pz: number, a: V3, b: V3, r1: number, r2: number): number {
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const pax = px - a[0], pay = py - a[1], paz = pz - a[2];
  const y = pax * bax + pay * bay + paz * baz;
  const z = y - l2;
  const xvx = pax * l2 - bax * y, xvy = pay * l2 - bay * y, xvz = paz * l2 - baz * y;
  const x2 = xvx * xvx + xvy * xvy + xvz * xvz;
  const y2 = y * y * l2;
  const z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}

export function sdEllipsoid(px: number, py: number, pz: number, c: V3, r: V3): number {
  const x = px - c[0], y = py - c[1], z = pz - c[2];
  const k0 = Math.hypot(x / r[0], y / r[1], z / r[2]);
  const k1 = Math.hypot(x / (r[0] * r[0]), y / (r[1] * r[1]), z / (r[2] * r[2]));
  return k1 === 0 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
}

export function smin(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

// Polylines for grooves (densified raw coronary control points)
function densify(pts: V3[], n = 6): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const t = j / n;
      out.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t, pts[i][2] + (pts[i + 1][2] - pts[i][2]) * t]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
const GROOVES = GROOVE_KEYS.map((k) => densify(CORONARY_RAW[k].pts, 3));

function distToPolyline(px: number, py: number, pz: number, pl: V3[]): number {
  let best = 1e9;
  for (let i = 0; i < pl.length - 1; i++) {
    const a = pl[i], b = pl[i + 1];
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const apx = px - a[0], apy = py - a[1], apz = pz - a[2];
    const l2 = abx * abx + aby * aby + abz * abz;
    let t = (apx * abx + apy * aby + apz * abz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

export interface PrimDistances { lv: number; rv: number; ra: number; la: number }

export function primDistances(x: number, y: number, z: number): PrimDistances {
  const lv = sdRoundCone(x, y, z, PRIM.lv.a, PRIM.lv.b, PRIM.lv.r1, PRIM.lv.r2);
  const rv = sdRoundCone(x, y, z, PRIM.rv.a, PRIM.rv.b, PRIM.rv.r1, PRIM.rv.r2);
  const ra = smin(sdEllipsoid(x, y, z, PRIM.ra.c, PRIM.ra.r), sdEllipsoid(x, y, z, PRIM.raApp.c, PRIM.raApp.r), 0.08);
  const la = smin(sdEllipsoid(x, y, z, PRIM.la.c, PRIM.la.r), sdEllipsoid(x, y, z, PRIM.laApp.c, PRIM.laApp.r), 0.07);
  return { lv, rv, ra, la };
}

/** Outer epicardial surface. */
export function shellSdf(x: number, y: number, z: number): number {
  const p = primDistances(x, y, z);
  let d = smin(p.lv, p.rv, 0.16);
  d = smin(d, p.ra, 0.1);
  d = smin(d, p.la, 0.12);
  // Atrioventricular sulcus — shallow groove around the base plane.
  const s = dot([x - BASE[0], y - BASE[1], z - BASE[2]], AXIS);
  d += 0.022 * Math.exp(-((s + 0.02) * (s + 0.02)) / 0.004);
  // Coronary grooves (vessels sit in shallow channels).
  for (const g of GROOVES) {
    const q = distToPolyline(x, y, z, g);
    d += 0.014 * Math.exp(-(q * q) / 0.0016);
  }
  // Very subtle organic irregularity.
  d += 0.004 * Math.sin(x * 13.0 + 0.7) * Math.sin(y * 11.0 + 1.3) * Math.sin(z * 12.0 + 2.1);
  return d;
}

/** Chamber cavities, used for the translucent internal view. */
export function cavitySdf(which: 'lv' | 'rv' | 'ra' | 'la', x: number, y: number, z: number): number {
  switch (which) {
    case 'lv': return sdRoundCone(x, y, z, [0.08, -0.02, -0.06], [0.34, -0.64, 0.24], 0.27, 0.05);
    case 'rv': {
      const rv = sdRoundCone(x, y, z, [-0.24, -0.02, 0.22], [0.12, -0.52, 0.36], 0.26, 0.05);
      const lvOuter = sdRoundCone(x, y, z, PRIM.lv.a, PRIM.lv.b, PRIM.lv.r1 + 0.02, PRIM.lv.r2 + 0.02);
      return Math.max(rv, -lvOuter);
    }
    case 'ra': return sdEllipsoid(x, y, z, PRIM.ra.c, [0.2, 0.22, 0.19]);
    case 'la': return sdEllipsoid(x, y, z, PRIM.la.c, [0.25, 0.15, 0.17]);
  }
}

export function gradient(f: (x: number, y: number, z: number) => number, x: number, y: number, z: number, e = 0.004): V3 {
  const gx = f(x + e, y, z) - f(x - e, y, z);
  const gy = f(x, y + e, z) - f(x, y - e, z);
  const gz = f(x, y, z + e) - f(x, y, z - e);
  const l = Math.hypot(gx, gy, gz) || 1;
  return [gx / l, gy / l, gz / l];
}

/** Move a point onto the zero level set (a few Newton steps along the gradient). */
export function projectToSurface(f: (x: number, y: number, z: number) => number, p: V3, offset = 0, iters = 6): V3 {
  let [x, y, z] = p;
  for (let i = 0; i < iters; i++) {
    const d = f(x, y, z) - offset;
    const g = gradient(f, x, y, z);
    x -= g[0] * d; y -= g[1] * d; z -= g[2] * d;
  }
  return [x, y, z];
}
