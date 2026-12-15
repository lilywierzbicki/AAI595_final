/**
 * The single shared heartbeat clock (CONTRACT §4).
 *
 * One requestAnimationFrame loop owns time. Every frame it advances simulated
 * time, schedules beats (R-peak times), derives the mechanical phase and
 * notifies subscribers in order: ECG canvas, 3D renderer (R3F advance), DOM
 * readouts. Nothing else in the app runs its own animation timer for the
 * heartbeat, so the trace, the contraction, the blood pulses and the BPM
 * readout cannot drift apart.
 *
 * Everything here is an illustrative, educational simulation — never a
 * recording of the user's own cardiac activity.
 */

export type Rhythm = 'sinus' | 'af';

export interface Beat {
  /** R-peak time in simulated seconds; ventricular contraction starts here. */
  r: number;
  /** RR interval leading into the next beat (s). */
  rr: number;
  /** Whether an organised P wave / atrial kick precedes this beat. */
  hasP: boolean;
}

export interface HeartFrame {
  t: number;            // simulated seconds
  dt: number;           // real seconds since last frame (clamped)
  now: number;          // performance.now() ms
  bpm: number;          // displayed rate
  vent: number;         // ventricular contraction 0..1
  atr: number;          // atrial contraction 0..1
  sinceR: number;       // seconds since most recent R peak
  rr: number;           // current RR interval (s)
  untilR: number;       // seconds until the next R peak
  nextHasP: boolean;    // next beat preceded by organised atrial activation
  pulse: number;       // 1 at R, decays — used for light/flow pulses
  systole: boolean;
  beatIndex: number;
  motion: boolean;      // false when reduced motion / static mode
}

type FrameListener = (f: HeartFrame) => void;
type BeatListener = (b: Beat, index: number) => void;

const PR = 0.16; // P-onset to R (s), simplified PR interval

// Small seeded PRNG so the AF demonstration is reproducible run to run.
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class HeartbeatEngine {
  private simTime = 0;
  private lastNow = 0;
  private raf = 0;
  private running = false;
  private frameListeners: FrameListener[] = [];
  private beatListeners = new Set<BeatListener>();
  private beats: Beat[] = [];
  private beatCounter = 0;
  private lastEmitted = -1;
  private rand = mulberry32(20261104);

  bpm = 68;
  rhythm: Rhythm = 'sinus';
  paused = false;
  motion = true;
  frame: HeartFrame = { t: 0, dt: 0, now: 0, bpm: 68, vent: 0, atr: 0, sinceR: 1, rr: 0.88, untilR: 0.5, nextHasP: true, pulse: 0, systole: false, beatIndex: 0, motion: true };

  constructor() {
    this.beats.push({ r: 0.35, rr: 60 / this.bpm, hasP: true });
    this.ensureSchedule();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.stopLoop();
        else if (this.running) this.startLoop();
      });
    }
  }

  /** Subscribers run in priority order (lower first). */
  onFrame(fn: FrameListener, priority = 0): () => void {
    (fn as FrameListener & { _p?: number })._p = priority;
    this.frameListeners.push(fn);
    this.frameListeners.sort((a, b) => ((a as { _p?: number })._p ?? 0) - ((b as { _p?: number })._p ?? 0));
    return () => { this.frameListeners = this.frameListeners.filter((f) => f !== fn); };
  }

  onBeat(fn: BeatListener): () => void {
    this.beatListeners.add(fn);
    return () => this.beatListeners.delete(fn);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.startLoop();
  }

  private startLoop() {
    if (this.raf) return;
    this.lastNow = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      this.tick(now);
    };
    this.raf = requestAnimationFrame(loop);
    // Watchdog: some embedded webviews stall rAF while still reporting the page as visible.
    // Keep the same single clock ticking at a low rate until rAF resumes.
    if (!this.watchdog) {
      this.watchdog = window.setInterval(() => {
        if (!this.running || document.hidden) return;
        const now = performance.now();
        if (now - this.lastNow > 250) { this.stallHooks.forEach((fn) => fn()); this.tick(now); }
      }, 100);
    }
  }
  private watchdog = 0;
  /** Called when rAF has stalled (e.g. to manually advance other rAF-driven tickers such as GSAP). */
  stallHooks = new Set<() => void>();

  private stopLoop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  setBpm(bpm: number) {
    const clamped = Math.max(35, Math.min(180, bpm));
    if (Math.abs(clamped - this.bpm) < 0.01) return;
    this.bpm = clamped;
    this.reschedule();
  }

  setRhythm(r: Rhythm) {
    if (r === this.rhythm) return;
    this.rhythm = r;
    this.reschedule();
  }

  setPaused(p: boolean) { this.paused = p; }
  setMotion(m: boolean) { this.motion = m; }

  /** Drop future beats beyond the next one and rebuild with current settings. */
  private reschedule() {
    const t = this.simTime;
    const keep: Beat[] = [];
    for (const b of this.beats) {
      keep.push(b);
      if (b.r > t) break; // keep the very next beat so nothing jumps
    }
    this.beats = keep;
    const last = this.beats[this.beats.length - 1];
    last.rr = this.nextRR();
    last.hasP = last.r <= t ? last.hasP : this.rhythm === 'sinus';
    this.ensureSchedule();
  }

  private nextRR(): number {
    if (this.rhythm === 'af') {
      // Irregularly irregular intervals, mean ≈ 95 bpm, for the labelled demo only.
      const base = 60 / 95;
      return base * (0.62 + this.rand() * 0.82);
    }
    // Gentle respiratory variation (~2%) so the sinus rhythm feels biological.
    const hrv = 1 + 0.018 * Math.sin(this.beatCounter * 0.9);
    return (60 / this.bpm) * hrv;
  }

  private ensureSchedule() {
    const horizon = this.simTime + 4;
    while (this.beats[this.beats.length - 1].r < horizon) {
      const last = this.beats[this.beats.length - 1];
      this.beatCounter++;
      this.beats.push({ r: last.r + last.rr, rr: this.nextRR(), hasP: this.rhythm === 'sinus' });
    }
    // Keep ~14 s of history for the scrolling ECG trace.
    while (this.beats.length > 4 && this.beats[1].r < this.simTime - 14) {
      this.beats.shift();
      this.lastEmitted--;
    }
  }

  private currentBeatIndex(t: number): number {
    let idx = 0;
    for (let i = 0; i < this.beats.length; i++) if (this.beats[i].r <= t) idx = i;
    return idx;
  }

  private tick(now: number) {
    const dt = Math.min(0.1, Math.max(0, (now - this.lastNow) / 1000));
    this.lastNow = now;
    if (!this.paused) this.simTime += dt;
    const t = this.simTime;
    this.ensureSchedule();

    const i = this.currentBeatIndex(t);
    const cur = this.beats[i];
    const next = this.beats[i + 1];
    const sinceR = t - cur.r;

    if (cur.r <= t && i > this.lastEmitted) {
      this.lastEmitted = i;
      this.beatListeners.forEach((fn) => fn(cur, i));
    }

    const motion = this.motion;
    const vent = motion ? ventricularCurve(sinceR, cur.rr) : 0;
    const atr = motion && next && next.hasP ? atrialCurve(next.r - t) : 0;
    const pulse = motion ? Math.exp(-sinceR * 5) : 0;

    // Displayed rate: average of recent intervals (meaningful for irregular demo).
    let rrSum = 0, n = 0;
    for (let k = Math.max(0, i - 4); k <= i; k++) { rrSum += this.beats[k].rr; n++; }
    const bpm = this.rhythm === 'af' ? 60 / (rrSum / n) : this.bpm;

    const f = this.frame;
    f.t = t; f.dt = dt; f.now = now; f.bpm = bpm; f.vent = vent; f.atr = atr; f.sinceR = sinceR;
    f.rr = cur.rr; f.untilR = next ? next.r - t : cur.rr - sinceR; f.nextHasP = next ? next.hasP : this.rhythm === 'sinus';
    f.pulse = pulse; f.systole = sinceR < systoleDuration(cur.rr); f.beatIndex = i; f.motion = motion;

    for (const fn of this.frameListeners) fn(f);
  }

  /** Illustrative ECG amplitude (arbitrary units, baseline 0, R ≈ 1) at simulated time t. */
  ecgAt(t: number): number {
    let v = 0;
    // Find beats whose waveform could reach t (P starts ~0.25 s before R, T ends ~0.5 s after).
    for (let k = 0; k < this.beats.length; k++) {
      const b = this.beats[k];
      const d = t - b.r;
      if (d < -0.35) break;
      if (d > 0.75) continue;
      v += beatMorphology(d, b.rr, b.hasP);
    }
    if (this.rhythmAt(t) === 'af') v += fibrillatoryBaseline(t);
    return v;
  }

  private rhythmAt(t: number): Rhythm {
    for (let k = this.beats.length - 1; k >= 0; k--) if (this.beats[k].r <= t) return this.beats[k].hasP ? 'sinus' : 'af';
    return this.rhythm;
  }

  get time() { return this.simTime; }
}

/** Ventricular systole length scales roughly with √RR (Bazett-like). */
export function systoleDuration(rr: number) {
  return 0.3 * Math.sqrt(rr) + 0.04;
}

/** Smooth contraction: quick rise after R, plateau, slower relaxation. */
export function ventricularCurve(sinceR: number, rr: number): number {
  const delay = 0.025; // electromechanical delay
  const d = sinceR - delay;
  if (d <= 0) return 0;
  const ts = systoleDuration(rr);
  const rise = ts * 0.42;
  if (d < rise) {
    const x = d / rise;
    return x * x * (3 - 2 * x);
  }
  const relaxEnd = ts * 1.45;
  if (d < relaxEnd) {
    const x = (d - rise) / (relaxEnd - rise);
    return 1 - x * x * (3 - 2 * x);
  }
  return 0;
}

/** Atrial kick peaks ~70 ms before the next R. */
export function atrialCurve(untilR: number): number {
  const x = (untilR - 0.075) / 0.045;
  return Math.exp(-x * x);
}

function g(d: number, mu: number, sigma: number, amp: number) {
  const x = (d - mu) / sigma;
  return amp * Math.exp(-0.5 * x * x);
}

/** Sum-of-Gaussians P-QRS-T complex relative to the R peak (d = t − R). */
export function beatMorphology(d: number, rr: number, hasP: boolean): number {
  const qt = 0.4 * Math.sqrt(Math.max(0.3, rr)); // Bazett-style QT scaling
  let v = 0;
  if (hasP) v += g(d, -PR + 0.05, 0.026, 0.13);
  v += g(d, -0.034, 0.009, -0.11);   // Q
  v += g(d, 0, 0.0105, 1.0);          // R
  v += g(d, 0.034, 0.011, -0.24);     // S
  v += g(d, qt * 0.68, 0.052 * Math.sqrt(Math.max(0.4, rr)), 0.3); // T
  return v;
}

function fibrillatoryBaseline(t: number) {
  return 0.028 * Math.sin(t * 2 * Math.PI * 5.7) + 0.02 * Math.sin(t * 2 * Math.PI * 7.3 + 1.3) + 0.012 * Math.sin(t * 2 * Math.PI * 4.1 + 2.1);
}

export const heartbeat = new HeartbeatEngine();
