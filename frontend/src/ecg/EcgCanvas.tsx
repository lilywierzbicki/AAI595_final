import { useEffect, useRef } from 'react';
import { heartbeat, beatMorphology } from '../engine/heartbeat';
import { stage } from '../engine/stage';

/**
 * Procedural, illustrative ECG trace drawn behind the interface.
 * Driven by the shared heartbeat engine: the R peak passes the glowing head
 * exactly when the 3D ventricles begin to contract.
 */
export function EcgCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    let w = 0, h = 0, dpr = 1;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    };
    resize();
    window.addEventListener('resize', resize);

    const pts: number[] = [];
    const off = heartbeat.onFrame((f) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const dark = stage.dark;
      const alpha = stage.ecgAlpha;
      if (alpha <= 0.01) return;
      const headX = w * stage.ecgHead;
      const baseY = h * stage.ecgY;
      const amp = Math.max(60, h * stage.ecgAmp);
      const pxPerSec = Math.max(110, Math.min(220, w / 8.5));
      const step = w > 1200 ? 2 : 1.5;

      pts.length = 0;
      const staticMode = !f.motion;
      for (let x = 0; x <= headX; x += step) {
        let v: number;
        if (staticMode) {
          // Static strip for reduced motion: regular beats at the current rate.
          const rr = 60 / f.bpm;
          const tt = (headX - x) / pxPerSec;
          const u = (((0.3 - tt) % rr) + rr) % rr; // time since the previous R
          const p = heartbeat.rhythm === 'sinus';
          v = beatMorphology(u, rr, p) + beatMorphology(u - rr, rr, p);
        } else {
          v = heartbeat.ecgAt(f.t - (headX - x) / pxPerSec);
        }
        pts.push(x, baseY - v * amp);
      }

      // Trace colour: crimson on porcelain, blush on the oxblood stage (low opacity — CONTRACT §9).
      const r = Math.round(200 + (245 - 200) * dark), gg = Math.round(36 + (217 - 36) * dark), b = Math.round(58 + (214 - 58) * dark);
      // Fade in from the right edge of the text column (stage.ecgFrom) so the trace never sits behind copy.
      const from = Math.min(headX - 80, Math.max(0, stage.ecgFrom));
      const fs = from / headX, fe = Math.min(0.98, (from + 140) / headX);
      const grad = ctx.createLinearGradient(0, 0, headX, 0);
      grad.addColorStop(0, `rgba(${r},${gg},${b},0)`);
      if (fs > 0) grad.addColorStop(fs, `rgba(${r},${gg},${b},0)`);
      grad.addColorStop(Math.max(fe, 0.35), `rgba(${r},${gg},${b},${0.14 * alpha})`);
      grad.addColorStop(1, `rgba(${r},${gg},${b},${(0.3 + 0.12 * dark) * alpha})`);

      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      // Soft under-glow
      const glow = ctx.createLinearGradient(0, 0, headX, 0);
      glow.addColorStop(0, 'rgba(200,36,58,0)');
      if (fe > 0) glow.addColorStop(fe, 'rgba(200,36,58,0)');
      glow.addColorStop(1, `rgba(200,36,58,${0.1 * alpha})`);
      ctx.strokeStyle = glow; ctx.lineWidth = 7;
      tracePath(ctx, pts); ctx.stroke();
      ctx.strokeStyle = grad; ctx.lineWidth = 1.6;
      tracePath(ctx, pts); ctx.stroke();

      // Faint baseline continuation ahead of the head
      ctx.strokeStyle = `rgba(${r},${gg},${b},${0.07 * alpha})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 6]);
      ctx.beginPath(); ctx.moveTo(headX + 14, baseY); ctx.lineTo(w, baseY); ctx.stroke();
      ctx.setLineDash([]);

      // Head marker — brightens on each R wave.
      const hy = pts[pts.length - 1];
      const p = f.pulse;
      const cr = 200 + Math.round(55 * p * dark), cg = Math.round(36 + (120 + 99 * dark) * p), cb = Math.round(58 + (110 + 87 * dark) * p);
      const halo = ctx.createRadialGradient(headX, hy, 0, headX, hy, 18 + 10 * p);
      halo.addColorStop(0, `rgba(${cr},${cg},${cb},${0.45 * alpha})`);
      halo.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(headX, hy, 28, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(${cr},${cg},${cb},${0.95 * alpha})`;
      ctx.beginPath(); ctx.arc(headX, hy, 2.6, 0, Math.PI * 2); ctx.fill();
    }, 0);

    return () => { off(); window.removeEventListener('resize', resize); };
  }, []);

  return <canvas ref={ref} className="pointer-events-none fixed inset-0 z-[1]" aria-hidden="true" />;
}

function tracePath(ctx: CanvasRenderingContext2D, pts: number[]) {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
}
