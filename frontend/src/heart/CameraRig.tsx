import { useEffect, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import gsap from 'gsap';
import * as THREE from 'three';
import { useApp } from '../state/store';
import { stage } from '../engine/stage';
import { ANCHORS, INTERNAL } from './anatomy3d';
import { framingFor, layoutKind, rig } from './rig';
import { heartGeo } from './HeartModel';
import { curveOf } from './builders';
import type { StructureId } from '../api/types';

const BASE_YAW = -0.42, BASE_PITCH = 0.1;

export function anchorFor(id: StructureId | string): THREE.Vector3 | null {
  const geo = heartGeo.geo;
  if (id.startsWith('coronary') && geo) {
    const key = id === 'coronary_rca' ? 'rca' : id === 'coronary_lad' ? 'lad' : 'lcx';
    const u = key === 'rca' ? 0.28 : key === 'lad' ? 0.37 : 0.3;
    return curveOf(geo.coronaries[key]).getPointAt(u);
  }
  const a = ANCHORS[id as StructureId];
  return a ? new THREE.Vector3(a[0], a[1], a[2]) : null;
}

/** Rotation that turns an anchor toward the camera. */
export function orientationFor(a: THREE.Vector3) {
  const yaw = -Math.atan2(a.x, a.z);
  const pitch = Math.atan2(a.y, Math.hypot(a.x, a.z)) * 0.55;
  return { yaw, pitch };
}

export function CameraRig({ heart }: { heart: RefObject<THREE.Group> }) {
  const { camera, size, gl } = useThree();
  if (import.meta.env.DEV) (window as unknown as { __rig: unknown; __geo: unknown }).__rig = rig;
  if (import.meta.env.DEV) (window as unknown as { __geo: unknown }).__geo = heartGeo;

  // Tween framing whenever the relevant state or viewport changes.
  useEffect(() => {
    let prevKey = '';
    const apply = () => {
      const s = useApp.getState();
      const w = window.innerWidth, h = window.innerHeight;
      const sidePanel = s.heartView !== 'docked';
      const key = [s.heartView, s.screen, s.focusedStructure, sidePanel, s.cameraResetToken, s.scenario, w, h].join('|');
      if (key === prevKey) return;
      const prevParts = prevKey.split('|');
      const resetOnly = prevKey !== '' && prevParts[4] !== String(s.cameraResetToken);
      // First layout and viewport resizes apply instantly (no tween), so framing is right even if animation is throttled.
      const instant = prevKey === '' || prevParts[6] !== String(w) || prevParts[7] !== String(h);
      prevKey = key;
      const dur = s.reducedMotion || instant ? 0 : 0.9;
      const fr = framingFor(s.heartView, s.screen, w, h, sidePanel);
      const wide = layoutKind(w, h) === 'wide';
      let yaw = BASE_YAW, pitch = BASE_PITCH, tx = 0, ty = 0, tz = 0, dist = fr.dist, offX = fr.offX, offY = fr.offY;

      if (s.heartView === 'focus' && s.focusedStructure) {
        const a = anchorFor(s.focusedStructure);
        if (a) {
          const o = orientationFor(a);
          yaw = o.yaw; pitch = o.pitch;
          const e = new THREE.Euler(pitch, yaw, 0, 'XYZ');
          const wa = a.clone().applyEuler(e);
          const internal = INTERNAL.includes(s.focusedStructure);
          const pan = internal ? 0.55 : 0.8;
          tx = wa.x * pan; ty = wa.y * pan; tz = wa.z * (internal ? 0.2 : 0.6);
          const close = internal ? 0.85 : 0.8;
          dist = fr.dist * close;
        }
      }
      const target = { offX, offY, dist, yaw, pitch, tx, ty, tz };
      if (s.heartView === 'docked') {
        // Returning to the docked heart discards any explorer zoom/see-through state.
        gsap.killTweensOf(rig);
        if (s.toggles.transparent) useApp.setState({ toggles: { ...s.toggles, transparent: false } });
      }
      if (dur === 0) gsap.set(rig, target);
      else gsap.to(rig, { ...target, duration: resetOnly ? Math.min(dur, 0.7) : dur, ease: 'power3.inOut', overwrite: 'auto' });
      gsap.to(rig, { userYaw: 0, userPitch: 0, duration: dur * 0.8, ease: 'power2.out', overwrite: 'auto' });


      // Background stage: darker, calmer surface when the heart is the focus.
      const dark = s.heartView === 'docked' ? 0 : 0.94;
      if (dur === 0) gsap.set(stage, { dark }); else gsap.to(stage, { dark, duration: dur * 0.9, ease: 'power2.inOut', overwrite: 'auto' });
      // ECG sits behind the heart; on stacked layouts it stays in the heart area above the text.
      const ecgY = wide ? (s.heartView === 'docked' ? 0.6 : 0.66) : s.heartView === 'docked' ? 0.17 : 0.25;
      // Mask the trace under the left column on wide layouts.
      let ecgFrom = 0;
      if (wide) {
        const pad = Math.min(96, Math.max(24, w * 0.055));
        if (s.heartView === 'docked') ecgFrom = pad + Math.min(w * 0.5, 720);
        else if (s.heartView === 'focus') ecgFrom = Math.min(64, Math.max(16, w * 0.04)) + Math.min(380, w * 0.32) + 16;
      }
      const roLeft = w - Math.min(64, Math.max(16, w * 0.04)) - Math.max(320, Math.min(400, w * 0.32));
      // In the explorer the trace ends just before the results panel so it never runs behind the text.
      const ecgHead = wide ? (s.heartView === 'docked' ? 0.8 : Math.max(0.4, (roLeft - 40) / w)) : 0.86;
      const ecg = { ecgY, ecgHead, ecgAmp: wide ? 0.15 : 0.07, ecgFrom };
      if (dur === 0) gsap.set(stage, ecg); else gsap.to(stage, { ...ecg, duration: dur, ease: 'power2.inOut' });
      const hiRisk = s.prediction?.results.some((r) => !r.experimental && r.riskCategory?.id === 'higher');
      const elevated = s.prediction?.results.some((r) => !r.experimental && r.riskCategory?.id === 'elevated');
      gsap.to(stage, { accent: hiRisk ? 0.75 : elevated ? 0.4 : 0, duration: 1.2 });
    };
    apply();
    const unsub = useApp.subscribe(apply);
    window.addEventListener('resize', apply);
    return () => { unsub(); window.removeEventListener('resize', apply); };
  }, []);

  // Pointer, wheel and pinch controls.
  useEffect(() => {
    const el = gl.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    let dragging = false, lastX = 0, lastY = 0, velYaw = 0, velPitch = 0, pinchStart = 0, distStart = 0;
    const engaged = () => useApp.getState().heartView !== 'docked';

    const onDown = (e: PointerEvent) => {
      if (!engaged()) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      el.setPointerCapture(e.pointerId);
      if (pointers.size === 1) { dragging = true; lastX = e.clientX; lastY = e.clientY; velYaw = velPitch = 0; gsap.killTweensOf(rig, 'userYaw,userPitch'); }
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinchStart = Math.hypot(a.x - b.x, a.y - b.y); distStart = rig.dist; dragging = false;
      }
    };
    const onMove = (e: PointerEvent) => {
      const w = window.innerWidth, h = window.innerHeight;
      if (!pointers.has(e.pointerId)) {
        // Restrained hover rotation follows the cursor.
        if (e.pointerType === 'mouse') {
          const k = engaged() ? 0.32 : 0.14;
          rig.hoverYaw += ((e.clientX / w - 0.5) * k - rig.hoverYaw) * 0.08;
          rig.hoverPitch += ((e.clientY / h - 0.5) * k * 0.5 - rig.hoverPitch) * 0.08;
        }
        return;
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchStart > 0) rig.dist = THREE.MathUtils.clamp(distStart * (pinchStart / d), rig.minDist, rig.maxDist);
        return;
      }
      if (!dragging) return;
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      velYaw = dx * 0.0065; velPitch = dy * 0.0045;
      rig.userYaw += velYaw;
      rig.userPitch = THREE.MathUtils.clamp(rig.userPitch + velPitch, -0.9, 0.9);
    };
    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinchStart = 0;
      if (pointers.size === 0 && dragging) {
        dragging = false;
        // gentle inertia
        gsap.to(rig, { userYaw: rig.userYaw + velYaw * 12, userPitch: THREE.MathUtils.clamp(rig.userPitch + velPitch * 8, -0.9, 0.9), duration: 0.9, ease: 'power3.out' });
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!engaged()) return;
      gsap.killTweensOf(rig, 'dist');
      rig.dist = THREE.MathUtils.clamp(rig.dist * Math.exp(e.deltaY * 0.0011), rig.minDist, rig.maxDist);
    };
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.style.touchAction = 'none';
    return () => {
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      el.removeEventListener('wheel', onWheel);
    };
  }, [gl]);

  useFrame(() => {
    const w = size.width, h = size.height;
    const cam = camera as THREE.PerspectiveCamera;
    cam.setViewOffset(w, h, -rig.offX * w, -rig.offY * h, w, h);
    cam.position.set(rig.tx, rig.ty, rig.tz + rig.dist);
    cam.lookAt(rig.tx, rig.ty, rig.tz);
    cam.near = 0.05; cam.far = 50;
    cam.updateProjectionMatrix();
    if (heart.current) {
      heart.current.rotation.set(rig.pitch + rig.userPitch + rig.hoverPitch, rig.yaw + rig.userYaw + rig.hoverYaw, 0, 'XYZ');
    }
  }, -1);

  return null;
}
