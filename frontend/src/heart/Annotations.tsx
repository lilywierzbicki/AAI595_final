import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import * as THREE from 'three';
import { useApp } from '../state/store';
import type { StructureId } from '../api/types';
import { getCategory, structureName } from '../content/anatomy';
import { linkSentence, relatedAreas } from '../content/related';
import { INTERNAL } from './anatomy3d';
import { anchorFor } from './CameraRig';
import { vis } from './visual';

const wp = new THREE.Vector3(), wn = new THREE.Vector3(), cd = new THREE.Vector3(), origin = new THREE.Vector3();

function Tag({ id, kind, text, geometryReady }: { id: StructureId; kind: 'label' | 'area'; text?: string; geometryReady: boolean }) {
  const dispatch = useApp((s) => s.dispatch);
  const focused = useApp((s) => s.focusedStructure === id);
  const wrap = useRef<HTMLDivElement>(null);
  const group = useRef<THREE.Group>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const anchor = useMemo(() => anchorFor(id), [id, geometryReady]);
  const internal = INTERNAL.includes(id);
  const tip = useMemo(() => {
    if (!anchor) return null;
    return anchor.clone().add(anchor.clone().normalize().multiplyScalar(kind === 'area' ? 0.2 : 0.16));
  }, [anchor, kind]);

  useFrame(({ camera }) => {
    if (!wrap.current || !group.current || !anchor) return;
    group.current.localToWorld(wp.copy(anchor));
    group.current.localToWorld(origin.set(0, 0, 0));
    wn.copy(wp).sub(origin).normalize();
    cd.copy(camera.position).sub(wp).normalize();
    const facing = internal ? 1 - vis.shell * 0.8 : THREE.MathUtils.smoothstep(wn.dot(cd), -0.2, 0.3);
    const base = kind === 'label' ? vis.labels : 1;
    const o = Math.max(0, Math.min(1, facing * base));
    wrap.current.style.opacity = String(o);
    wrap.current.style.pointerEvents = o > 0.4 ? 'auto' : 'none';
    (wrap.current.firstElementChild as HTMLElement | null)?.setAttribute('tabindex', o > 0.4 ? '0' : '-1');
  });

  if (!anchor || !tip) return null;
  const name = structureName(id);
  const select = () => dispatch({ type: 'FOCUS_ANATOMY', structureId: id, reason: kind === 'area' ? 'result_topic' : 'user_selected' });

  return (
    <group ref={group}>
      <Line points={[anchor, tip]} color={kind === 'area' ? '#FFFFFF' : '#F5D9D6'} lineWidth={1} transparent opacity={kind === 'area' ? 0.85 : 0.55} depthTest={false} />
      <Html position={tip} center zIndexRange={[30, 20]} wrapperClass="heart-tag">
        <div ref={wrap} style={{ opacity: 0, transition: 'opacity .25s' }}>
          {kind === 'area' ? (
            <button type="button" onClick={select} className={`area-marker ${focused ? 'is-active' : ''}`} aria-label={`${name}: ${text ?? ''}`}>
              <span className="marker-tip" role="tooltip"><strong className="block">{name}</strong>{text}</span>
            </button>
          ) : (
            <button type="button" onClick={select} className={`anat-label ${focused ? 'is-active' : ''}`} aria-label={`Focus on ${name}`}>
              <span className="anat-dot" aria-hidden="true" />
              {name}
            </button>
          )}
        </div>
      </Html>
    </group>
  );
}

export function Annotations() {
  const view = useApp((s) => s.heartView);
  const cat = useApp((s) => s.explorerCategory);
  const labelsOn = useApp((s) => s.toggles.labels);
  const prediction = useApp((s) => s.prediction);
  const input = useApp((s) => s.input);
  const geometryReady = useApp((s) => s.geometryReady);

  // Related-area markers live in the explorer (and focus) once an assessment exists.
  const areas = useMemo(() => (view === 'docked' ? [] : relatedAreas(prediction, input).filter((a) => anchorFor(a.structureId))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view, prediction, input, geometryReady]);

  const labels = useMemo(() => {
    if (view === 'docked' || !labelsOn) return [] as StructureId[];
    const ids = getCategory(cat ?? 'chambers')?.structureIds ?? [];
    return ids.filter((id) => id !== 'myocardium' && !areas.some((a) => a.structureId === id));
  }, [view, cat, labelsOn, areas]);

  return (
    <>
      {areas.map((a) => <Tag key={`a-${a.structureId}`} id={a.structureId} kind="area" text={linkSentence(a.answers)} geometryReady={geometryReady} />)}
      {labels.map((id) => <Tag key={`l-${id}`} id={id} kind="label" geometryReady={geometryReady} />)}
    </>
  );
}
