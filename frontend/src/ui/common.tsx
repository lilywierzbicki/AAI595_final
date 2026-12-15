import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import gsap from 'gsap';
import { useApp } from '../state/store';

type IconName = 'close' | 'arrow' | 'back' | 'pulse' | 'chat' | 'info' | 'pause' | 'play' | 'reset' | 'eye' | 'layers' | 'drop' | 'tag' | 'alert' | 'mic' | 'send' | 'check' | 'phone' | 'external' | 'heart';

export function Icon({ name, size = 20, className = '' }: { name: IconName; size?: number; className?: string }) {
  const p = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, className, 'aria-hidden': true };
  switch (name) {
    case 'close': return <svg {...p}><path d="M6 6l12 12M18 6L6 18" /></svg>;
    case 'arrow': return <svg {...p}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
    case 'back': return <svg {...p}><path d="M19 12H5M11 6l-6 6 6 6" /></svg>;
    case 'pulse': return <svg {...p}><path d="M2 12h4l2-5 4 10 2-5h8" /></svg>;
    case 'chat': return <svg {...p}><path d="M4 5h16v11H9l-5 4V5z" /></svg>;
    case 'info': return <svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.01" /></svg>;
    case 'pause': return <svg {...p}><path d="M9 6v12M15 6v12" /></svg>;
    case 'play': return <svg {...p}><path d="M8 5l11 7-11 7V5z" /></svg>;
    case 'reset': return <svg {...p}><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4" /></svg>;
    case 'eye': return <svg {...p}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
    case 'layers': return <svg {...p}><path d="M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5" /></svg>;
    case 'drop': return <svg {...p}><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" /></svg>;
    case 'tag': return <svg {...p}><path d="M4 4h7l9 9-7 7-9-9V4z" /><circle cx="8.5" cy="8.5" r="1.2" /></svg>;
    case 'alert': return <svg {...p}><path d="M12 3l10 18H2L12 3z" /><path d="M12 10v5M12 18v.01" /></svg>;
    case 'mic': return <svg {...p}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;
    case 'send': return <svg {...p}><path d="M4 12l16-8-6 16-2-7-8-1z" /></svg>;
    case 'check': return <svg {...p}><path d="M5 12l4 4 10-10" /></svg>;
    case 'phone': return <svg {...p}><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" /></svg>;
    case 'external': return <svg {...p}><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" /></svg>;
    case 'heart': return <svg {...p}><path d="M12 20c-4.6-3.3-8-6.6-8-10.5C4 7 5.8 5 8.2 5c1.6 0 3 .9 3.8 2.3C12.8 5.9 14.2 5 15.8 5 18.2 5 20 7 20 9.5c0 1.2-.3 2.3-.9 3.3h-3.8L13.8 10l-2.2 4.6L10 11.7H7.8" /></svg>;
  }
}

/** Inline "What does this mean?" explanation. */
export function Explain({ children, label = 'What does this mean?' }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div>
      <button type="button" className="inline-flex min-h-[36px] items-center gap-1.5 text-[14px] font-medium soft hover:text-[var(--fg)]" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <Icon name="info" size={16} /> {label}
      </button>
      <div id={id} hidden={!open} className="mt-1 max-w-[52ch] text-[15px] leading-relaxed soft">{children}</div>
    </div>
  );
}

export function Toggle({ checked, onChange, label, icon }: { checked: boolean; onChange: (v: boolean) => void; label: string; icon?: IconName }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="toggle" onClick={() => onChange(!checked)}>
      <span className="sw" aria-hidden="true" />
      {icon && <Icon name={icon} size={16} />}
      {label}
    </button>
  );
}

/** Fade/rise content in whenever `k` changes (GSAP), respecting reduced motion. */
export function Reveal({ k, children, className = '', y = 14 }: { k: string | number; children: ReactNode; className?: string; y?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useApp((s) => s.reducedMotion);
  useEffect(() => {
    if (!ref.current) return;
    const items = ref.current.querySelectorAll('[data-reveal]');
    const targets = items.length ? items : [ref.current];
    if (reduced) { gsap.set(targets, { opacity: 1, y: 0 }); return; }
    gsap.fromTo(targets, { opacity: 0, y }, { opacity: 1, y: 0, duration: 0.55, ease: 'power3.out', stagger: 0.05, overwrite: true });
  }, [k, reduced, y]);
  return <div ref={ref} className={className}>{children}</div>;
}

/** Keeps focus inside an open dialog and restores it on close. */
export function useDialogFocus(ref: RefObject<HTMLElement>, open: boolean) {
  useEffect(() => {
    if (!open || !ref.current) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const focusables = () => [...el.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled') && x.offsetParent !== null);
    const first = el.querySelector<HTMLElement>('[data-autofocus]') ?? focusables()[0];
    setTimeout(() => first?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const f = focusables();
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    };
    el.addEventListener('keydown', onKey);
    return () => { el.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [open, ref]);
}

export const isStacked = () => window.innerWidth < 900 || window.innerWidth / window.innerHeight < 0.95;

export function useViewport() {
  const [vp, setVp] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const stacked = vp.w < 900 || vp.w / vp.h < 0.95;
  return { ...vp, stacked, phone: vp.w < 600 };
}
