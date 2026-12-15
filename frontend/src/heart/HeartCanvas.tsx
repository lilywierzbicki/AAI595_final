import { useCallback, useEffect, useRef } from 'react';
import { Canvas, advance } from '@react-three/fiber';
import * as THREE from 'three';
import { heartbeat } from '../engine/heartbeat';
import { useApp } from '../state/store';
import { HeartModel } from './HeartModel';
import { CameraRig } from './CameraRig';
import { Annotations } from './Annotations';
import { FOV } from './rig';
import { isLowPower } from './geometryLoader';

/**
 * The 3D heart. R3F runs with frameloop="never": the shared heartbeat engine
 * owns the only requestAnimationFrame loop and calls advance() each tick, so
 * the ECG and the 3D contraction are always rendered from the same frame.
 */
export function HeartCanvas() {
  const heart = useRef<THREE.Group>(null);
  const set = useApp((s) => s.set);
  const onReady = useCallback(() => set({ geometryReady: true }), [set]);

  useEffect(() => heartbeat.onFrame((f) => advance(f.now), 10), []);
  // Kick R3F's size measurement (it listens to window resize) in case ResizeObserver is throttled at mount.
  useEffect(() => {
    const t = [60, 400, 1200].map((ms) => setTimeout(() => window.dispatchEvent(new Event('resize')), ms));
    return () => t.forEach(clearTimeout);
  }, []);
  const engaged = useApp((s) => s.heartView !== 'docked');

  const low = isLowPower();
  return (
    <div className="heart-stage pointer-events-none fixed inset-0 z-[9]">
      <Canvas
        frameloop="never"
        flat
        dpr={low ? [1, 1.5] : [1, 2]}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance', toneMapping: THREE.NoToneMapping }}
        camera={{ fov: FOV, position: [0, 0, 7], near: 0.05, far: 50 }}
        // Docked: the canvas lets pointer events through to the hover hit-area; 3D markers stay clickable on top.
        style={{ background: 'transparent', pointerEvents: engaged ? 'auto' : 'none' }}
        onCreated={({ gl }) => gl.domElement.setAttribute('aria-hidden', 'true')}
      >
        <CameraRig heart={heart} />
        <group ref={heart}>
          <HeartModel onReady={onReady} />
          <Annotations />
        </group>
      </Canvas>
    </div>
  );
}
