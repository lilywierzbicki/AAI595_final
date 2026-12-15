import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { heartbeat } from '../engine/heartbeat';
import { useApp } from '../state/store';
import { Icon, useDialogFocus, useViewport } from './common';

export const DISCLAIMER = 'For education and risk awareness. Not a medical diagnosis.';

export function Logo({ path }: { path: string | null }) {
  return (
    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--primary)] text-white" aria-hidden="true">
      {path
        ? <svg viewBox="0 0 1000 1000" width="22" height="22"><path d={path} fill="none" stroke="currentColor" strokeWidth="60" strokeLinejoin="round" /></svg>
        : <Icon name="heart" size={20} />}
    </span>
  );
}

/** Live BPM readout driven by the shared heartbeat engine (DOM refs, no re-render per frame). */
function BeatReadout() {
  const dot = useRef<HTMLSpanElement>(null);
  const num = useRef<HTMLSpanElement>(null);
  const src = useApp((s) => s.bpmSource);
  const note = useApp((s) => s.bpmNote);
  const docked = useApp((s) => s.heartView === 'docked');
  const label = useApp((s) => (s.heartView === 'docked' ? s.bpmLabel : null));
  useEffect(() => heartbeat.onFrame((f) => {
    if (dot.current) dot.current.style.transform = `scale(${1 + f.pulse * 0.28})`;
    if (num.current) { const t = String(Math.round(f.bpm)); if (num.current.textContent !== t) num.current.textContent = t; }
  }, 20), []);
  const short = src === 'measured' ? 'Your resting rate' : label ? 'Illustration' : 'Example rate';
  return (
    <div className="flex flex-col items-end gap-1 text-right">
      <span className="beat" title={note ?? undefined}>
        <span ref={dot} className="beat-heart" aria-hidden="true"><Icon name="heart" size={18} /></span>
        <span className="beat-num"><span ref={num}>68</span></span>
        <span className="beat-unit">bpm</span>
      </span>
      <span className="beat-src">{short}</span>
      {label && <span className="max-w-[260px] text-[16px] leading-snug muted">{label}</span>}
      {note && docked && <span className="max-w-[260px] text-[16px] leading-snug muted">{note}</span>}
    </div>
  );
}

/** Minimal top bar: the heart icon (home) on the left, the live beat on the right. */
export function TopNav({ outline }: { outline: string | null }) {
  const s = useApp();
  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-[30] flex h-[68px] items-center justify-between gap-4 px-[clamp(16px,4vw,64px)]">
      <button className="pointer-events-auto flex min-h-[44px] items-center" aria-label="Home"
        onClick={() => { if (s.heartView !== 'docked') s.dispatch({ type: 'EXIT_EXPLORER' }); }}>
        <Logo path={outline} />
      </button>
      <div className="pointer-events-auto pt-1"><BeatReadout /></div>
    </header>
  );
}

export function BottomBar() {
  const s = useApp();
  const { phone } = useViewport();
  return (
    <footer className="pointer-events-none fixed inset-x-0 bottom-0 z-[30] flex h-[60px] items-center justify-between gap-3 px-[clamp(16px,4vw,64px)]">
      <p className="pointer-events-auto flex items-center gap-2 text-[14px] soft">
        <Icon name="info" size={16} className="flex-none" />
        <span>{phone ? 'Education only. Not a diagnosis.' : DISCLAIMER}</span>
      </p>
      {s.backend === 'offline' && <span className="pointer-events-auto flex items-center gap-2 text-[14px] soft"><span className="status-dot off" aria-hidden="true" /> Analysis service offline</span>}
    </footer>
  );
}

/** Emergency guidance: solid oxblood panel, white text, warning icon, explicit words (distinct from ordinary red UI). */
export function EmergencyOverlay() {
  const s = useApp();
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, s.urgentOpen);
  if (!s.urgentOpen || !s.urgent) return null;
  const u = s.urgent;
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[rgba(31,13,16,.6)] p-3">
      <div ref={ref} role="alertdialog" aria-modal="true" aria-labelledby="em-title" aria-describedby="em-desc"
        className="w-[min(560px,100%)] rounded-[22px] bg-[var(--primary-deep)] p-6 text-white shadow-2xl ring-1 ring-white/15">
        <p className="flex items-center gap-2 font-semibold"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[var(--primary-deep)]"><Icon name="alert" size={18} /></span> Medical emergency warning</p>
        <h2 id="em-title" className="h2 mt-3 text-[clamp(1.7rem,3vw,2.3rem)]">Get emergency help now.</h2>
        <p id="em-desc" className="mt-2 text-[17px]">{u.message}</p>
        {u.reasons.length > 0 && <p className="mt-2 text-[15px] text-white/80">You selected: {u.reasons.join('; ')}.</p>}
        <ul className="mt-4 grid gap-2">
          {u.actions.map((a) => <li key={a} className="flex gap-2.5 text-[17px]"><Icon name="phone" size={18} className="mt-1 flex-none" />{a}</li>)}
        </ul>
        <p className="mt-4 text-[15px] text-white/80">A risk estimate from this site can’t rule out an emergency. Please don’t wait to finish the questions.</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <a href="tel:911" className="btn bg-white text-[var(--primary-deep)] hover:bg-[var(--blush)]"><Icon name="phone" size={18} /> Call 911 (US)</a>
          <button data-autofocus className="btn border border-white/40 text-white hover:border-white" onClick={() => s.set({ urgentOpen: false })}>I understand</button>
        </div>
      </div>
    </div>
  );
}

/** "Connecting the signals." — fine-line heart silhouette + ECG, tied to real loading tasks. */
export function Loader({ progress, done, outline }: { progress: number; done: boolean; outline: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(false);
  const ecg = useRef<SVGPolylineElement>(null);
  useEffect(() => {
    if (!done || !ref.current) return;
    const tl = gsap.timeline({ onComplete: () => setGone(true) });
    tl.to(ref.current.querySelector('.ld-heart'), { opacity: 1, filter: 'drop-shadow(0 0 18px rgba(200,36,58,.5))', duration: 0.45 })
      .to(ref.current, { opacity: 0, duration: 0.8, ease: 'power2.inOut' }, '+=0.15');
  }, [done]);
  useEffect(() => heartbeat.onFrame((f) => {
    if (!ecg.current) return;
    const pts: string[] = [];
    for (let x = 0; x <= 240; x += 2) pts.push(`${x},${30 - heartbeat.ecgAt(f.t - (240 - x) / 90) * 22}`);
    ecg.current.setAttribute('points', pts.join(' '));
  }, 30), []);
  if (gone) return null;
  return (
    <div ref={ref} className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[var(--bg)] text-[var(--primary)]" role="status" aria-live="polite">
      <svg className="ld-heart h-[min(34vh,260px)] w-auto opacity-70 transition-opacity" viewBox="0 0 1000 1000" aria-hidden="true">
        {outline
          ? <path d={outline} fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - Math.max(0.08, progress)} style={{ transition: 'stroke-dashoffset .6s ease' }} />
          : <circle cx="500" cy="500" r="300" fill="none" stroke="currentColor" strokeWidth="3" />}
      </svg>
      <svg width="240" height="60" viewBox="0 0 240 60" className="mt-2" aria-hidden="true"><polyline ref={ecg} fill="none" stroke="#C8243A" strokeOpacity="0.7" strokeWidth="1.6" strokeLinejoin="round" /></svg>
      <p className="display mt-6 text-[clamp(1.5rem,2.4vw,2.1rem)] text-[var(--ink)]">Connecting the signals.</p>
      <p className="mt-1 text-[16px] text-[#75605F]">Preparing your experience.</p>
      <div className="mt-6 h-[3px] w-[min(260px,60vw)] overflow-hidden rounded-full bg-[rgba(200,36,58,.12)]" role="progressbar" aria-label="Loading" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
        <div className="h-full rounded-full bg-[var(--primary)] transition-[width] duration-500" style={{ width: `${progress * 100}%` }} />
      </div>
    </div>
  );
}
