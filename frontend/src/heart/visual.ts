import { INTERNAL, REGION } from './anatomy3d';
import { useApp } from '../state/store';
import type { StructureId } from '../api/types';

/** Smoothed per-frame presentation values derived from app state (read by meshes, particles, labels). */
export const vis = {
  shell: 1,
  cavity: 0,
  valves: 0,
  conduction: 0,
  flow: 0,
  coronaryFlow: 0,
  plaque: 0,
  vesselGlow: {} as Record<string, number>,
  regionHl: -1,
  regionAmt: 0,
  cavityGlow: { lv: 0, rv: 0, ra: 0, la: 0 } as Record<string, number>,
  valveGlow: {} as Record<string, number>,
  labels: 0,
  zoom: 0, // 0 = far, 1 = closest
};

const CHAMBER_KEYS: Record<string, 'lv' | 'rv' | 'ra' | 'la'> = { left_ventricle: 'lv', right_ventricle: 'rv', right_atrium: 'ra', left_atrium: 'la' };

const approach = (cur: number, target: number, k: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-k * dt));

/** Update vis from store + camera zoom. `zoom` 0..1 from rig distance. */
export function updateVisual(dt: number, zoom: number) {
  const s = useApp.getState();
  const view = s.heartView;
  const cat = s.explorerCategory;
  const focus = s.focusedStructure as StructureId | null;
  const t = s.toggles;
  const engaged = view !== 'docked';

  let shell = 1;
  if (view === 'explorer') {
    shell = cat === 'coronary' || cat === 'vessels' ? 0.97 : cat === 'chambers' ? 0.42 : cat === 'conduction' ? 0.24 : 0.3;
    shell = Math.min(shell, 1 - 0.7 * zoom);
  }
  if (view === 'focus' && focus) {
    if (INTERNAL.includes(focus) || focus === 'sa_node') shell = 0.26;
    else if (focus in CHAMBER_KEYS) shell = 0.5;
    else shell = 0.97;
    // Only internal structures turn the wall see-through as you zoom in.
    if (shell < 0.9) shell = Math.min(shell, 1 - 0.6 * zoom);
  }
  if (engaged && t.transparent) shell = Math.min(shell, 0.22);
  shell = Math.max(0.12, shell);

  const conductionOn = (view === 'explorer' && cat === 'conduction') || (view === 'focus' && (focus === 'sa_node' || focus === 'av_node' || focus === 'his_purkinje'));
  // Blood flow is shown where it is the subject: circulation, close-up explore, chambers, or an internal focus.
  const flowContext = view === 'explorer' ? cat === 'circulation' || cat === 'chambers' : view === 'focus' ? !!focus && INTERNAL.includes(focus) : false;
  const flowOn = engaged && t.flow && flowContext;
  const coronaryOn = engaged && t.flow && ((view === 'explorer' && cat === 'coronary') || (view === 'focus' && !!focus && focus.startsWith('coronary')));

  vis.shell = approach(vis.shell, shell, 5, dt);
  vis.cavity = approach(vis.cavity, Math.min(0.9, Math.max(0, (1 - vis.shell) * 1.15)), 6, dt);
  vis.valves = approach(vis.valves, Math.max(0, (1 - vis.shell) * 1.1), 6, dt);
  vis.conduction = approach(vis.conduction, conductionOn ? 1 : 0, 5, dt);
  vis.flow = approach(vis.flow, flowOn ? 1 : 0, 4, dt);
  vis.coronaryFlow = approach(vis.coronaryFlow, coronaryOn ? 1 : 0, 4, dt);
  vis.plaque = approach(vis.plaque, 0, 4, dt);
  vis.labels = approach(vis.labels, engaged && t.labels ? 1 : 0, 6, dt);
  vis.zoom = zoom;

  const vesselIds = ['aorta', 'pulmonary_trunk', 'pulmonary_veins', 'superior_vena_cava', 'inferior_vena_cava', 'coronary_rca', 'coronary_lad', 'coronary_lcx'];
  for (const id of vesselIds) {
    let g = 0;
    if (view === 'explorer' && cat === 'vessels' && !id.startsWith('coronary')) g = 0.35;
    if (view === 'explorer' && cat === 'coronary' && id.startsWith('coronary')) g = 0.55;
    if (view === 'focus' && focus === id) g = 0.85;
    vis.vesselGlow[id] = approach(vis.vesselGlow[id] ?? 0, g, 6, dt);
  }
  for (const k of ['lv', 'rv', 'ra', 'la']) {
    let g = 0;
    if (view === 'explorer' && cat === 'chambers') g = 0.25;
    if (view === 'focus' && focus && CHAMBER_KEYS[focus] === k) g = 1;
    vis.cavityGlow[k] = approach(vis.cavityGlow[k], g, 6, dt);
  }
  for (const id of ['tricuspid_valve', 'pulmonary_valve', 'mitral_valve', 'aortic_valve']) {
    let g = 0;
    if (view === 'explorer' && cat === 'valves') g = 0.35;
    if (view === 'focus' && focus === id) g = 1;
    vis.valveGlow[id] = approach(vis.valveGlow[id] ?? 0, g, 6, dt);
  }
  const reg = view === 'focus' && focus && focus in REGION ? REGION[focus] : -1;
  if (reg >= 0) vis.regionHl = reg;
  vis.regionAmt = approach(vis.regionAmt, reg >= 0 ? 1 : 0, 6, dt);
}
