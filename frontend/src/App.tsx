import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { EcgCanvas } from './ecg/EcgCanvas';
import { HeartCanvas } from './heart/HeartCanvas';
import { heartbeat } from './engine/heartbeat';
import { stage } from './engine/stage';
import { useApp } from './state/store';
import { api } from './api/client';
import { assetUrl, loadManifest, loadMatcaps, loadOutlinePath, preloadCritical, type Manifest } from './assets/manifest';
import { BottomBar, EmergencyOverlay, Loader, TopNav } from './ui/Shell';
import { Questionnaire } from './ui/Questionnaire';
import { runReadout } from './readout/readout';
import { ExplorerOverlay, FocusPanel, HeartDescription, HeartHitArea } from './ui/HeartUI';
import { useViewport } from './ui/common';
import { loadHeartGeometry } from './heart/geometryLoader';
import { hitAreasFor } from './heart/rig';

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

export function App() {
  const s = useApp();
  const { stacked, w, h: vh } = useViewport();
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [outline, setOutline] = useState<string | null>(null);
  const [tasks, setTasks] = useState({ fonts: false, manifest: false, critical: false, health: false, timeout: false, geoFailed: false });
  const [gl] = useState(webglAvailable);
  const left = useRef<HTMLDivElement>(null);

  // ---- Boot: real loading tasks drive the loader ----
  useEffect(() => {
    heartbeat.start();
    const onStall = () => { gsap.ticker.lagSmoothing(0); gsap.ticker.tick(); };
    heartbeat.stallHooks.add(onStall);
    const root = document.documentElement;
    let n = 0;
    const offFrame = heartbeat.onFrame(() => {
      root.style.setProperty('--dark', stage.dark.toFixed(3));
      // Scroll affordance: drop the bottom fade once a panel is scrolled to its end (or fits).
      if (n++ % 8 === 0) document.querySelectorAll<HTMLElement>('.scroll-fade').forEach((el) => {
        const end = el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
        if (el.dataset.end !== String(end)) el.dataset.end = String(end);
      });
    }, 5);
    document.fonts?.ready.then(() => setTasks((t) => ({ ...t, fonts: true })));
    // Start building the procedural heart immediately (Web Worker), independent of canvas mount.
    loadHeartGeometry().then(() => useApp.setState({ geometryReady: true })).catch(() => setTasks((t) => ({ ...t, geoFailed: true })));
    // Never hold the user on the loader indefinitely.
    const maxWait = setTimeout(() => setTasks((t) => ({ ...t, timeout: true })), 7000);
    loadManifest().then(async (m) => {
      setManifest(m);
      setTasks((t) => ({ ...t, manifest: true }));
      loadOutlinePath(m).then(setOutline);
      await preloadCritical(m);
      setTasks((t) => ({ ...t, critical: true }));
      loadMatcaps(m);
    });
    // Health is checked but never blocks the experience.
    const healthTimeout = setTimeout(() => setTasks((t) => ({ ...t, health: true })), 2500);
    api.health()
      .then((h) => useApp.setState({ health: h, backend: 'online' }))
      .catch(() => useApp.setState({ backend: 'offline' }))
      .finally(() => { clearTimeout(healthTimeout); setTasks((t) => ({ ...t, health: true })); });
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMq = () => useApp.setState({ reducedMotion: mq.matches });
    mq.addEventListener('change', onMq);
    return () => { clearTimeout(maxWait); offFrame(); heartbeat.stallHooks.delete(onStall); mq.removeEventListener('change', onMq); };
  }, []);

  useEffect(() => {
    heartbeat.setMotion(!s.reducedMotion);
    document.documentElement.dataset.motion = s.reducedMotion ? 'reduced' : 'full';
  }, [s.reducedMotion]);

  useEffect(() => {
    document.documentElement.dataset.stage = s.heartView === 'docked' ? 'light' : 'dark';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', s.heartView === 'docked' ? '#FAF4F2' : '#5A1420');
  }, [s.heartView]);

  // Hover/tap hit-areas derive from layout alone (independent of the WebGL canvas).
  useEffect(() => {
    // Single owner of heartHit/exploreHit; re-measure from window in case the hook value is stale.
    const ww = window.innerWidth || w, hh = window.innerHeight || vh;
    useApp.setState(hitAreasFor(s.screen, ww, hh, true));
  }, [s.screen, w, vh]);

  // ---- Left panel steps aside while the heart takes centre stage ----
  useEffect(() => {
    if (!left.current) return;
    const away = s.heartView !== 'docked';
    gsap.to(left.current, { autoAlpha: away ? 0 : 1, x: away ? (stacked ? 0 : -48) : 0, y: away && stacked ? 40 : 0, duration: s.reducedMotion ? 0 : away ? 0.5 : 0.7, ease: 'power3.inOut', delay: away ? 0 : 0.2 });
  }, [s.heartView, stacked, s.reducedMotion]);


  // ---- Keyboard: Esc closes the top-most layer ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const st = useApp.getState();
      if (st.urgentOpen) return st.set({ urgentOpen: false });
      if (st.heartView === 'focus') return st.set({ heartView: st.returnView === 'focus' ? 'docked' : st.returnView, focusedStructure: null });
      if (st.heartView === 'explorer') return st.dispatch({ type: 'EXIT_EXPLORER' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const booted = tasks.timeout || (tasks.fonts && tasks.manifest && tasks.critical && tasks.health && (s.geometryReady || !gl || tasks.geoFailed));
  useEffect(() => { if (booted && !s.booted) useApp.setState({ booted: true }); }, [booted, s.booted]);
  const progress = (Number(tasks.fonts) + Number(tasks.manifest) + Number(tasks.critical) + Number(tasks.health) + Number(s.geometryReady || !gl) * 2) / 6;
  const bg = assetUrl(manifest, 'ambient-background');
  const poster = assetUrl(manifest, 'heart-ref-threequarter');
  const showStatic = !gl && s.heartHit;

  const leftClass = stacked
    ? 'fixed inset-x-0 bottom-[60px] top-[33%] z-[10] flex flex-col px-[clamp(16px,5vw,40px)]'
    : 'fixed bottom-[64px] top-[76px] z-[10] flex flex-col pl-[clamp(24px,5.5vw,96px)] w-[min(50vw,720px)]';

  return (
    <>
      <div className="ambient" aria-hidden="true">{bg && <div className="ambient-img" style={{ backgroundImage: `url(${bg})` }} />}</div>
      <div className="stage-dark" aria-hidden="true" />
      <EcgCanvas />
      {gl ? <HeartCanvas /> : null}
      {showStatic && poster && s.heartHit && s.heartView === 'docked' && (
        <img src={poster} alt="" aria-hidden="true" className="pointer-events-none fixed z-[2] object-contain"
          style={{ left: s.heartHit.cx - s.heartHit.r * 0.75, top: s.heartHit.cy - s.heartHit.r, width: s.heartHit.r * 1.5, height: s.heartHit.r * 2, opacity: gl ? 0 : 1 }} />
      )}
      <HeartDescription />

      <TopNav outline={outline} />
      <main ref={left} className={leftClass} aria-label="Questions about your heart">
        {/* The questionnaire scrolls inside this panel; the document never scrolls. */}
        <div className={`scroll-y scroll-fade min-h-0 flex-1 ${stacked ? 'pb-2' : 'pr-6 pt-3'}`}>
          <Questionnaire onCheck={() => { const st = useApp.getState(); st.dispatch({ type: 'ENTER_EXPLORER' }); useApp.setState({ explorerViaHover: false }); runReadout(); }} />
        </div>
        {!gl && <p className="mb-2 text-[14px] muted">3D view isn’t supported on this device; showing a still illustration instead.</p>}
      </main>

      <HeartHitArea />
      <ExplorerOverlay />
      <FocusPanel />
      <BottomBar />
      <EmergencyOverlay />
      <p className="sr-only" role="status" aria-live="polite">{s.liveMessage}</p>
      <Loader progress={progress} done={booted} outline={outline} />
      {w < 320 && <p className="sr-only">Screen is very narrow.</p>}
    </>
  );
}

