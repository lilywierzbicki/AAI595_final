import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { heartbeat } from '../engine/heartbeat';
import { FLOW_PATHS, VALVES, type V3 } from './anatomy3d';
import { curveOf } from './builders';
import { deformPoint } from './deform';
import { makeParticleMaterial } from './materials';
import { isLowPower } from './geometryLoader';
import { vis } from './visual';

/**
 * Instanced blood particles travelling along defined anatomical pathways:
 * venous (blue) SVC/IVC → right atrium → tricuspid → right ventricle →
 * pulmonary valve → pulmonary arteries; oxygenated (red) pulmonary veins →
 * left atrium → mitral → left ventricle → aortic valve → aorta.
 * Speed is phase-dependent: ventricular filling in diastole, ejection in systole.
 */

const SAMPLES = 360;
const TRAIL = 3;

interface Track { pos: Float32Array; tan: Float32Array; uAV: number; uSL: number; blood: 'oxy' | 'venous'; length: number; coronary?: boolean; narrowing?: [number, number] }

function sampleCurve(curve: THREE.Curve<THREE.Vector3>): { pos: Float32Array; tan: Float32Array } {
  const pos = new Float32Array((SAMPLES + 1) * 3), tan = new Float32Array((SAMPLES + 1) * 3);
  const p = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i <= SAMPLES; i++) {
    const u = i / SAMPLES;
    curve.getPointAt(u, p); curve.getTangentAt(u, t);
    pos.set([p.x, p.y, p.z], i * 3); tan.set([t.x, t.y, t.z], i * 3);
  }
  return { pos, tan };
}

function nearestU(s: { pos: Float32Array }, c: V3) {
  let best = 1e9, bu = 0;
  for (let i = 0; i <= SAMPLES; i++) {
    const d = (s.pos[i * 3] - c[0]) ** 2 + (s.pos[i * 3 + 1] - c[1]) ** 2 + (s.pos[i * 3 + 2] - c[2]) ** 2;
    if (d < best) { best = d; bu = i / SAMPLES; }
  }
  return bu;
}

interface Particle { track: number; u: number; ox: number; oy: number; oz: number; speed: number }

const tmpIn: V3 = [0, 0, 0], tmpOut: V3 = [0, 0, 0];
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3(), zAxis = new THREE.Vector3(0, 0, 1), tv = new THREE.Vector3();

export function BloodFlow({ coronaryCurves }: { coronaryCurves: Array<{ key: string; curve: THREE.CatmullRomCurve3 }> | null }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const low = isLowPower();

  const tracks = useMemo<Track[]>(() => {
    const out: Track[] = FLOW_PATHS.map((fp) => {
      const curve = curveOf(fp.pts, 0.5);
      const s = sampleCurve(curve);
      const av = fp.blood === 'venous' ? VALVES[0].c : VALVES[1].c;
      const sl = fp.blood === 'venous' ? VALVES[3].c : VALVES[2].c;
      return { ...s, uAV: nearestU(s, av), uSL: nearestU(s, sl), blood: fp.blood, length: curve.getLength() };
    });
    if (coronaryCurves) {
      for (const c of coronaryCurves) {
        if (c.key.includes('Marginal') || c.key.includes('Diagonal')) continue;
        const s = sampleCurve(c.curve);
        out.push({ ...s, uAV: -1, uSL: -1, blood: 'oxy', length: c.curve.getLength(), coronary: true, narrowing: c.key === 'lad' ? [0.3, 0.44] : undefined });
      }
    }
    return out;
  }, [coronaryCurves]);

  const particles = useMemo<Particle[]>(() => {
    const ps: Particle[] = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    tracks.forEach((tr, ti) => {
      const n = tr.coronary ? (low ? 10 : 18) : (low ? 16 : 30);
      for (let i = 0; i < n; i++) {
        const r = tr.coronary ? 0.006 : 0.03 + rnd() * 0.035;
        const a = rnd() * Math.PI * 2, b = rnd() * Math.PI - Math.PI / 2;
        ps.push({ track: ti, u: (i + rnd() * 0.6) / n, ox: Math.cos(a) * Math.cos(b) * r, oy: Math.sin(b) * r, oz: Math.sin(a) * Math.cos(b) * r, speed: 0.85 + rnd() * 0.3 });
      }
    });
    return ps;
  }, [tracks, low]);

  const count = particles.length * TRAIL;
  const geometry = useMemo(() => {
    const g = new THREE.SphereGeometry(1, 10, 8);
    g.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(new Float32Array(count).fill(1), 1));
    return g;
  }, [count]);
  const material = useMemo(() => makeParticleMaterial(), []);

  const colorsSet = useRef(false);
  const oxy = new THREE.Color('#E0656B'), ven = new THREE.Color('#6A9FD6');

  useFrame((_, delta) => {
    const m = mesh.current;
    if (!m) return;
    if (!colorsSet.current || m.userData.count !== count) {
      particles.forEach((p, i) => {
        const col = tracks[p.track].blood === 'oxy' ? oxy : ven;
        for (let k = 0; k < TRAIL; k++) m.setColorAt(i * TRAIL + k, col);
      });
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      colorsSet.current = true; m.userData.count = count;
    }
    const f = heartbeat.frame;
    const showMain = vis.flow, showCor = vis.coronaryFlow;
    material.uniforms.uOpacity.value = Math.max(showMain, showCor);
    m.visible = showMain > 0.01 || showCor > 0.01;
    if (!m.visible) return;
    const dt = f.motion && !heartbeat.paused ? Math.min(delta, 0.05) : 0;
    const alphaAttr = geometry.getAttribute('aAlpha') as THREE.InstancedBufferAttribute;
    const plaque = vis.plaque;

    particles.forEach((p, i) => {
      const tr = tracks[p.track];
      const groupAlpha = tr.coronary ? showCor : showMain;
      // Phase-dependent speed (units/s along the path).
      let v: number;
      if (tr.coronary) {
        v = 0.16 * (1.35 - 1.0 * f.vent); // coronary perfusion is mostly diastolic
        if (tr.narrowing && plaque > 0.05) {
          const [a, b] = tr.narrowing;
          if (p.u > a && p.u < b) v *= 1 + 1.2 * plaque; // faster through the narrowed lumen
          else if (p.u >= b) v *= 1 - 0.45 * plaque;     // less flow beyond it
        }
      } else if (p.u < tr.uAV) v = 0.22 * (1.25 - 0.8 * f.vent) + 0.18 * f.atr;   // venous return / atrial filling
      else if (p.u < tr.uSL) v = 0.12 + 0.55 * f.vent;                         // ventricle: fills, then ejects
      else v = 0.12 + 0.75 * f.vent;                                            // outflow surges on ejection
      p.u += (dt * v * p.speed) / tr.length;
      if (p.u >= 1) p.u -= 1;

      for (let k = 0; k < TRAIL; k++) {
        const uu = p.u - k * (tr.coronary ? 0.004 : 0.007);
        const idx = Math.max(0, Math.min(SAMPLES, Math.floor((uu < 0 ? uu + 1 : uu) * SAMPLES)));
        let squeeze = 1;
        let fade = 1;
        if (tr.narrowing && plaque > 0.05) {
          const [a, b] = tr.narrowing;
          if (uu > a && uu < b) squeeze = 1 - 0.8 * plaque * Math.sin(((uu - a) / (b - a)) * Math.PI);
          if (uu >= b) fade = 1 - 0.55 * plaque;
        }
        tmpIn[0] = tr.pos[idx * 3] + p.ox * squeeze; tmpIn[1] = tr.pos[idx * 3 + 1] + p.oy * squeeze; tmpIn[2] = tr.pos[idx * 3 + 2] + p.oz * squeeze;
        deformPoint(tmpIn, f.vent, f.atr, tmpOut);
        pv.set(tmpOut[0], tmpOut[1], tmpOut[2]);
        tv.set(tr.tan[idx * 3], tr.tan[idx * 3 + 1], tr.tan[idx * 3 + 2]);
        q.setFromUnitVectors(zAxis, tv);
        const base = tr.coronary ? 0.009 : 0.014;
        const s = base * (1 - k * 0.24);
        sc.set(s, s, s * (k === 0 ? 2.2 : 1.6));
        m4.compose(pv, q, sc);
        m.setMatrixAt(i * TRAIL + k, m4);
        // fade particles near path ends so streams emerge and dissolve smoothly
        const edge = Math.min(1, Math.min(uu, 1 - uu) / 0.06);
        alphaAttr.setX(i * TRAIL + k, groupAlpha * (1 - k * 0.32) * Math.max(0, edge) * fade);
      }
    });
    m.instanceMatrix.needsUpdate = true;
    alphaAttr.needsUpdate = true;
  });

  return <instancedMesh key={count} ref={mesh} args={[geometry, material, count]} renderOrder={10} frustumCulled={false} />;
}
