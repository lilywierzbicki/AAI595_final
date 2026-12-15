/**
 * Camera / framing rig. Plain numbers tweened by GSAP; read every frame by
 * the CameraRig component. offX/offY move the heart across the viewport
 * through a projection view-offset, so the 3D heart can travel from the right
 * side to the exact centre without moving the camera through the scene.
 */
import type { HeartView, Screen } from '../state/store';

export const FOV = 30;
const TAN = Math.tan(((FOV / 2) * Math.PI) / 180);
export const HEART_H = 2.15;
export const HEART_W = 1.65;

export const rig = {
  offX: 0.2,
  offY: 0.02,
  dist: 7,
  exploreDist: 4.6,
  minDist: 1.8,
  maxDist: 9,
  yaw: -0.42,
  pitch: 0.1,
  userYaw: 0,
  userPitch: 0,
  hoverYaw: 0,
  hoverPitch: 0,
  tx: 0, ty: 0, tz: 0,
  zoom01() {
    const z = (this.exploreDist - this.dist) / (this.exploreDist - this.minDist);
    return Math.max(0, Math.min(1, z));
  },
};

export type LayoutKind = 'wide' | 'stacked';
export const layoutKind = (w: number, h: number): LayoutKind => (w < 900 || w / h < 0.95 ? 'stacked' : 'wide');

export function distanceFor(heightFrac: number, widthFrac: number, w: number, h: number) {
  if (!(w > 0 && h > 0)) return 7;
  const aspect = w / h;
  const dh = HEART_H / (heightFrac * 2 * TAN);
  const dw = HEART_W / (widthFrac * 2 * TAN * aspect);
  return Math.max(dh, dw);
}

export interface Framing { offX: number; offY: number; dist: number }

/**
 * Where the heart sits for each app state and viewport.
 * `sidePanel` = a compact panel sits at the lower left in explorer/focus (related areas or an area's notes).
 */
export function framingFor(view: HeartView, screen: Screen, w: number, h: number, sidePanel: boolean): Framing {
  const kind = layoutKind(w, h);
  if (kind === 'wide') {
    if (view === 'docked') return { offX: 0.23, offY: 0.02, dist: distanceFor(0.62, 0.36, w, h) };
    // Explorer/focus: the results panel sits on the right; in focus an area panel sits lower-left.
    const gutter = Math.min(64, Math.max(16, w * 0.04));
    const readout = Math.max(320, Math.min(400, w * 0.32));
    const panelRight = view === 'focus' && sidePanel ? gutter + Math.min(380, w * 0.32) + 24 : 24;
    const rightEdge = w - gutter - readout - 24;
    const avail = Math.max(240, rightEdge - panelRight);
    const dist = Math.max(distanceFor(0.66, 0.46, w, h), HEART_W * 1.15 / ((avail / w) * 2 * TAN * (w / h)));
    return { offX: (panelRight + rightEdge) / 2 / w - 0.5, offY: 0.01, dist };
  }
  // Stacked (tablet portrait / phones): heart in the upper area.
  if (view === 'docked') {
    // v3: the questionnaire fills the lower two-thirds, so the docked heart sits small at the top.
    void screen;
    return { offX: 0, offY: -0.325, dist: distanceFor(0.22, 0.5, w, h) };
  }
  // Stacked explorer: heart in the top half, results panel below it.
  void sidePanel;
  return { offX: 0, offY: -0.2, dist: distanceFor(0.31, 0.8, w, h) };
}

/** Screen-space centre and radius (px) of the heart for a framing (used for the hover hit area). Null if layout is unknown. */
export function screenCircle(f: Framing, w: number, h: number): { cx: number; cy: number; r: number } | null {
  if (!(w > 0 && h > 0) || !Number.isFinite(f.dist) || f.dist <= 0) return null;
  const visH = 2 * f.dist * TAN;
  const pxPerUnit = h / visH;
  const c = { cx: w * (0.5 + f.offX), cy: h * (0.5 + f.offY), r: (HEART_H * pxPerUnit) / 2 };
  return Number.isFinite(c.cx) && Number.isFinite(c.cy) && Number.isFinite(c.r) && c.r > 0 ? c : null;
}

/** Single owner of the hover/tap hit areas (called from App on layout changes). */
export function hitAreasFor(screen: Screen, w: number, h: number, sidePanel: boolean) {
  return {
    heartHit: screenCircle(framingFor('docked', screen, w, h, false), w, h),
    exploreHit: screenCircle(framingFor('explorer', screen, w, h, sidePanel), w, h),
  };
}
