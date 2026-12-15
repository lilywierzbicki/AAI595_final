import * as THREE from 'three';
import type { V3, ValveDef } from './anatomy3d';

export const v3 = (p: V3) => new THREE.Vector3(p[0], p[1], p[2]);

/**
 * Tapered tube along a curve. Writes:
 *  - aFade: 0 at faded ends → 1 elsewhere (vessels dissolve softly instead of ending as cut stumps)
 *  - aT: normalised arc parameter (for travelling conduction fronts)
 */
export function taperedTube(
  curve: THREE.Curve<THREE.Vector3>, r0: number, r1: number, segments = 64, radial = 16,
  opts: { fadeStart?: boolean; fadeEnd?: boolean; fadeLen?: number } = {},
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(segments, false);
  const pos: number[] = [], nor: number[] = [], fade: number[] = [], tt: number[] = [], idx: number[] = [];
  const fl = opts.fadeLen ?? 0.18;
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const p = curve.getPointAt(u);
    const N = frames.normals[i], B = frames.binormals[i];
    const r = r0 + (r1 - r0) * u;
    let f = 1;
    if (opts.fadeEnd) f = Math.min(f, (1 - u) / fl);
    if (opts.fadeStart) f = Math.min(f, u / fl);
    f = Math.max(0, Math.min(1, f));
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const nx = Math.cos(a) * N.x + Math.sin(a) * B.x;
      const ny = Math.cos(a) * N.y + Math.sin(a) * B.y;
      const nz = Math.cos(a) * N.z + Math.sin(a) * B.z;
      pos.push(p.x + nx * r, p.y + ny * r, p.z + nz * r);
      nor.push(nx, ny, nz);
      fade.push(f);
      tt.push(u);
    }
  }
  for (let i = 0; i < segments; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aFade', new THREE.Float32BufferAttribute(fade, 1));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(tt, 1));
  g.setIndex(idx);
  return g;
}

export function curveOf(pts: V3[] | number[], tension = 0.5): THREE.CatmullRomCurve3 {
  const vs: THREE.Vector3[] = [];
  if (typeof pts[0] === 'number') {
    const a = pts as number[];
    for (let i = 0; i < a.length; i += 3) vs.push(new THREE.Vector3(a[i], a[i + 1], a[i + 2]));
  } else for (const p of pts as V3[]) vs.push(v3(p));
  return new THREE.CatmullRomCurve3(vs, false, 'catmullrom', tension);
}

/**
 * Valve leaflets baked into heart model space.
 * position = closed (leaflets meet, bowing slightly upstream); aOpen = open
 * (leaflets folded along the flow direction toward the walls).
 */
export function valveGeometry(def: ValveDef): THREE.BufferGeometry {
  const n = v3(def.n).normalize();
  const c = v3(def.c);
  const t1 = new THREE.Vector3(0, 1, 0).cross(n);
  if (t1.lengthSq() < 1e-4) t1.set(1, 0, 0).cross(n);
  t1.normalize();
  const t2 = n.clone().cross(t1).normalize();
  const pos: number[] = [], open: number[] = [], nor: number[] = [], idx: number[] = [];
  const RS = 8, AS = 10;
  const gap = 0.06;
  for (let L = 0; L < def.leaflets; L++) {
    const th0 = (L / def.leaflets) * Math.PI * 2 + gap * 0.5;
    const th1 = ((L + 1) / def.leaflets) * Math.PI * 2 - gap * 0.5;
    const base = pos.length / 3;
    for (let ri = 0; ri <= RS; ri++) {
      const u = ri / RS; // 0 = hinge on annulus, 1 = free edge near centre
      for (let ai = 0; ai <= AS; ai++) {
        const th = th0 + (th1 - th0) * (ai / AS);
        const dir = t1.clone().multiplyScalar(Math.cos(th)).add(t2.clone().multiplyScalar(Math.sin(th)));
        // Closed: radius shrinks to centre, slight upstream belly (semilunar cusps) or downstream dome (AV).
        const bow = def.kind === 'semilunar' ? -0.035 : 0.03;
        const rc = def.r * (1 - u * 0.97);
        const pc = c.clone().add(dir.clone().multiplyScalar(rc)).add(n.clone().multiplyScalar(bow * Math.sin(u * Math.PI * 0.9)));
        // Open: leaflet swings to lie along the wall, pointing downstream.
        const len = def.r * (def.kind === 'av' ? 1.25 : 0.95);
        const ro = def.r * (1 - 0.18 * u);
        const po = c.clone().add(dir.clone().multiplyScalar(ro)).add(n.clone().multiplyScalar(len * u));
        pos.push(pc.x, pc.y, pc.z);
        open.push(po.x, po.y, po.z);
        nor.push(n.x, n.y, n.z);
      }
    }
    for (let ri = 0; ri < RS; ri++) for (let ai = 0; ai < AS; ai++) {
      const a = base + ri * (AS + 1) + ai, b = a + AS + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aOpen', new THREE.Float32BufferAttribute(open, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** Annulus ring for each valve (model space). */
export function valveRing(def: ValveDef): THREE.BufferGeometry {
  const n = v3(def.n).normalize();
  const g = new THREE.TorusGeometry(def.r, def.r * 0.09, 8, 48);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
  g.applyQuaternion(q);
  g.translate(def.c[0], def.c[1], def.c[2]);
  const count = g.attributes.position.count;
  g.setAttribute('aFade', new THREE.Float32BufferAttribute(new Float32Array(count).fill(1), 1));
  return g;
}

export function meshFromData(d: { positions: Float32Array; normals: Float32Array; indices: Uint32Array; region?: Float32Array; ao?: Float32Array }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(d.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(d.normals, 3));
  if (d.region) g.setAttribute('region', new THREE.BufferAttribute(d.region, 1));
  if (d.ao) g.setAttribute('ao', new THREE.BufferAttribute(d.ao, 1));
  g.setIndex(new THREE.BufferAttribute(d.indices, 1));
  g.computeBoundingSphere();
  return g;
}
