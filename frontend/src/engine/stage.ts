/**
 * Per-frame, non-React stage values. GSAP tweens these plain numbers and the
 * render loop (ECG canvas + Three.js) reads them every frame, so layout
 * choreography never causes React re-renders.
 */
export const stage = {
  /** 0 = porcelain home surface, 1 = deep teal focus stage */
  dark: 0,
  /** ECG baseline as fraction of viewport height */
  ecgY: 0.6,
  /** ECG head position as fraction of viewport width */
  ecgHead: 0.8,
  /** ECG overall opacity multiplier */
  ecgAlpha: 1,
  /** ECG amplitude as fraction of viewport height */
  ecgAmp: 0.15,
  /** ECG fades in from this x (px) so it never runs behind the left text column (0 = no mask). */
  ecgFrom: 0,
  /** Coral emphasis on the heart (results with higher category) 0..1 */
  accent: 0,
};

export type Stage = typeof stage;
