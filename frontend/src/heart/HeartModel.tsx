import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { heartbeat, systoleDuration } from '../engine/heartbeat';
import { stage } from '../engine/stage';
import { CONDUCTION, CORONARY_RAW, VALVES, VESSELS } from './anatomy3d';
import { curveOf, meshFromData, taperedTube, valveGeometry, valveRing } from './builders';
import { loadHeartGeometry } from './geometryLoader';
import type { GeometryResult } from './heartGeometry.worker';
import {
  C, makeCavityMaterial, makeConductionMaterial, makePlaqueMaterial, makeShellMaterial, makeValveMaterial,
  makeVesselMaterial, matcaps, shared,
} from './materials';
import { updateVisual, vis } from './visual';
import { BloodFlow } from './BloodFlow';
import { Calcium } from './Calcium';
import { rig } from './rig';

export interface HeartGeometryState { geo: GeometryResult | null }
export const heartGeo: HeartGeometryState = { geo: null };

export function HeartModel({ onReady }: { onReady?: () => void }) {
  const [geo, setGeo] = useState<GeometryResult | null>(heartGeo.geo);
  const motion = useRef<THREE.Group>(null);

  useEffect(() => {
    let alive = true;
    loadHeartGeometry().then((g) => {
      heartGeo.geo = g;
      if (alive) setGeo(g);
    });
    return () => { alive = false; };
  }, []);
  useEffect(() => { if (geo) onReady?.(); }, [geo, onReady]);

  // ---- Static meshes (vessels, valves, conduction) ----
  const vessels = useMemo(() => Object.entries(VESSELS).map(([key, v]) => {
    const curve = curveOf(v.pts);
    const g = taperedTube(curve, v.r0, v.r1, 72, 20, { fadeEnd: v.fadeEnd, fadeStart: v.fadeStart, fadeLen: key === 'aorta' ? 0.12 : 0.3 });
    const blood = v.blood === 'oxy' ? C.oxy : C.venous;
    const wall = v.blood === 'oxy' ? C.arteryWall : C.veinWall;
    return { key, id: v.id, g, m: makeVesselMaterial(wall, blood, v.blood === 'oxy' ? matcaps.artery : null) };
  }), []);

  const valves = useMemo(() => VALVES.map((d) => ({
    def: d, leaflets: valveGeometry(d), ring: valveRing(d), m: makeValveMaterial(), rm: makeVesselMaterial(C.leaflet, C.leaflet, null),
  })), []);

  const conduction = useMemo(() => {
    const mk = (pts: typeof CONDUCTION.atrial[number], kind: 'atrial' | 'ventricular', i: number) => ({
      g: taperedTube(curveOf(pts), 0.017, 0.011, 48, 8),
      m: makeConductionMaterial(),
      kind, i,
    });
    return [...CONDUCTION.atrial.map((p, i) => mk(p, 'atrial', i)), ...CONDUCTION.ventricular.map((p, i) => mk(p, 'ventricular', i))];
  }, []);
  const nodes = useMemo(() => {
    const sa = new THREE.SphereGeometry(0.032, 20, 14).translate(...CONDUCTION.atrial[0][0]);
    const av = new THREE.SphereGeometry(0.026, 20, 14).translate(...CONDUCTION.ventricular[0][0]);
    return { sa, av, m: makeConductionMaterial() };
  }, []);

  // ---- Worker-built meshes (shell, cavities, coronaries) ----
  const built = useMemo(() => {
    if (!geo) return null;
    const shell = { g: meshFromData(geo.shell), m: makeShellMaterial() };
    const cav = (k: 'lv' | 'rv' | 'ra' | 'la', blood: THREE.Color) => ({ k, g: meshFromData(geo.cavities[k]), m: makeCavityMaterial(blood) });
    const cavities = [cav('lv', C.oxy), cav('la', C.oxy), cav('rv', C.venous), cav('ra', C.venous)];
    const coronaries = Object.entries(CORONARY_RAW).map(([key, def]) => {
      const curve = curveOf(geo.coronaries[key], 0.5);
      return { key, id: def.id, curve, g: taperedTube(curve, def.r0, def.r1, 80, 10, { fadeEnd: true, fadeLen: 0.12 }), m: makeVesselMaterial(C.oxy, C.oxy) };
    });
    // Educational plaque: a crescent narrowing one generic LAD segment (scenario only).
    const lad = coronaries.find((c) => c.key === 'lad')!.curve;
    const seg = new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => lad.getPointAt(0.3 + (i / 8) * 0.14)));
    const plaqueGeo = taperedTube(seg, 0.022, 0.022, 32, 14);
    const pos = plaqueGeo.attributes.position as THREE.BufferAttribute;
    const at = plaqueGeo.attributes.aT as THREE.BufferAttribute;
    const nrm = plaqueGeo.attributes.normal as THREE.BufferAttribute;
    const centre = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      // Swell into a fusiform deposit and push it to one side of the lumen.
      const u = at.getX(i);
      const bump = Math.sin(Math.PI * u);
      seg.getPointAt(u, centre);
      const nx = nrm.getX(i), ny = nrm.getY(i), nz = nrm.getZ(i);
      const r = 0.008 + 0.03 * Math.pow(bump, 1.4);
      pos.setXYZ(i, centre.x + nx * r + 0.01 * bump, centre.y + ny * r, centre.z + nz * r + 0.012 * bump);
    }
    plaqueGeo.computeVertexNormals();
    return { shell, cavities, coronaries, plaque: { g: plaqueGeo, m: makePlaqueMaterial() } };
  }, [geo]);

  useFrame((_, delta) => {
    const f = heartbeat.frame;
    shared.uVent.value = f.vent;
    shared.uAtr.value = f.atr;
    shared.uPulse.value = f.pulse;
    shared.uTime.value = f.t;
    shared.uDark.value = stage.dark;
    shared.uAccent.value = stage.accent;
    updateVisual(Math.min(delta, 0.5), rig.zoom01());

    // Whole-organ motion: slight apex swing and lift with each contraction, gentle idle drift.
    if (motion.current) {
      const idle = f.motion ? Math.sin(f.t * 0.45) : 0;
      motion.current.rotation.z = -0.022 * f.vent;
      motion.current.rotation.x = 0.012 * f.vent;
      motion.current.position.y = 0.012 * f.vent + 0.018 * idle;
    }

    if (built) {
      const sm = built.shell.m.uniforms;
      sm.uOpacity.value = vis.shell;
      sm.uHighlight.value = vis.regionHl;
      sm.uHlAmount.value = vis.regionAmt;
      built.shell.m.depthWrite = vis.shell > 0.96;
      for (const c of built.cavities) {
        c.m.uniforms.uOpacity.value = vis.cavity;
        c.m.uniforms.uGlow.value = vis.cavityGlow[c.k];
      }
      for (const c of built.coronaries) {
        const corGlow = vis.vesselGlow[c.id] ?? 0;
        const base = Math.max(0.18, Math.min(1, vis.shell * 1.1), corGlow);
        c.m.uniforms.uOpacity.value = vis.plaque > 0.05 && c.key === 'lad' ? 1 - 0.68 * vis.plaque : base;
        c.m.depthWrite = base > 0.96;
        c.m.uniforms.uGlow.value = vis.vesselGlow[c.id] ?? 0;
      }
      built.plaque.m.uniforms.uOpacity.value = vis.plaque;
    }
    for (const v of vessels) {
      const glow = vis.vesselGlow[v.id] ?? 0;
      v.m.uniforms.uOpacity.value = Math.max(0.2 + 0.5 * glow, Math.min(1, vis.shell * 1.05));
      v.m.uniforms.uGlow.value = vis.vesselGlow[v.id] ?? 0;
      v.m.depthWrite = vis.shell > 0.96;
    }

    // Valves: AV valves open in diastole, semilunar valves open during ejection.
    const ejecting = f.motion && f.sinceR > 0.04 && f.sinceR < systoleDuration(f.rr) ? 1 : 0;
    const avOpen = f.motion ? THREE.MathUtils.clamp(1 - f.vent * 2.2, 0, 1) : 0.6;
    const slOpen = f.motion ? THREE.MathUtils.clamp(ejecting * (f.vent * 2.4), 0, 1) : 0;
    for (const v of valves) {
      const u = v.m.uniforms;
      const target = v.def.kind === 'av' ? avOpen : slOpen;
      u.uOpen.value += (target - u.uOpen.value) * Math.min(1, delta * 22);
      u.uOpacity.value = vis.valves * (0.55 + 0.45 * (vis.valveGlow[v.def.id] ?? 0));
      u.uGlow.value = vis.valveGlow[v.def.id] ?? 0;
      v.rm.uniforms.uOpacity.value = vis.valves * 0.75;
      v.rm.uniforms.uGlow.value = 0.3 + (vis.valveGlow[v.def.id] ?? 0) * 0.7;
    }

    // Conduction: activation front SA → atria → AV node (delay) → bundles → Purkinje.
    for (const c of conduction) {
      const u = c.m.uniforms;
      u.uOpacity.value = vis.conduction;
      let head = -1;
      if (c.kind === 'atrial') {
        if (!f.nextHasP) head = (f.t * (2.3 + c.i * 0.7) + c.i * 0.37) % 1; // disorganised (AF demo)
        else if (f.untilR < 0.17 && f.untilR > 0.04) head = (0.17 - f.untilR) / 0.1;
        else if (f.untilR <= 0.04) head = 1.2;
      } else {
        const delay = c.i < 2 ? 0 : 0.035;
        const tt = (f.untilR < 0.05 ? -f.untilR : f.sinceR) - delay;
        head = tt > -0.05 && tt < 0.12 ? (tt + 0.05) / 0.08 : -1;
      }
      u.uHead.value = head;
    }
    nodes.m.uniforms.uOpacity.value = vis.conduction;
    nodes.m.uniforms.uHead.value = f.untilR < 0.18 && f.untilR > 0.1 && f.nextHasP ? 0 : -1;
  });

  return (
    <group ref={motion}>
      {built && (
        <>
          {built.cavities.map((c) => <mesh key={c.k} geometry={c.g} material={c.m} renderOrder={1} />)}
          <mesh geometry={built.shell.g} material={built.shell.m} renderOrder={5} />
          {built.coronaries.map((c) => <mesh key={c.key} geometry={c.g} material={c.m} renderOrder={7} />)}
          <mesh geometry={built.plaque.g} material={built.plaque.m} renderOrder={8} />
        </>
      )}
      {valves.map((v) => (
        <group key={v.def.id}>
          <mesh geometry={v.leaflets} material={v.m} renderOrder={2} />
          <mesh geometry={v.ring} material={v.rm} renderOrder={2} />
        </group>
      ))}
      {conduction.map((c, i) => <mesh key={i} geometry={c.g} material={c.m} renderOrder={9} />)}
      <mesh geometry={nodes.sa} material={nodes.m} renderOrder={9} />
      <mesh geometry={nodes.av} material={nodes.m} renderOrder={9} />
      {vessels.map((v) => <mesh key={v.key} geometry={v.g} material={v.m} renderOrder={6} />)}
      <BloodFlow coronaryCurves={built?.coronaries ?? null} />
      <Calcium coronaries={built?.coronaries ?? null} />
    </group>
  );
}
