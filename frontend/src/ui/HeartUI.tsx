import { Fragment, useEffect, useMemo, useRef } from 'react';
import gsap from 'gsap';
import { useApp } from '../state/store';
import type { PredictionResponse } from '../api/types';
import { runReadout } from '../readout/readout';
import { getStructure, structureName } from '../content/anatomy';
import { linkSentence, relatedAreas } from '../content/related';
import { Icon, useViewport } from './common';

/**
 * Invisible-but-focusable target over the docked heart. Hover (short dwell), tap or Enter
 * opens the explorer straight away. When opened by hover, leaving a larger region around
 * the centred heart closes it after a short delay (hysteresis).
 */
export function HeartHitArea() {
  const hit = useApp((s) => s.heartHit);
  const view = useApp((s) => s.heartView);
  const viaHover = useApp((s) => s.explorerViaHover);
  const urgentOpen = useApp((s) => s.urgentOpen);
  const booted = useApp((s) => s.booted);
  const enterTimer = useRef<number>();
  const exitTimer = useRef<number>();
  const dragging = useRef(false);
  const { stacked } = useViewport();

  useEffect(() => {
    if (view !== 'explorer' || !viaHover) return;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const ex = useApp.getState().exploreHit;
      if (!ex) return;
      const inside = Math.hypot(e.clientX - ex.cx, e.clientY - ex.cy) < ex.r * 1.18 || dragging.current;
      const overUi = (e.target as HTMLElement)?.closest?.('[data-explore-ui]');
      if (inside || overUi) { window.clearTimeout(exitTimer.current); exitTimer.current = undefined; }
      else if (!exitTimer.current) exitTimer.current = window.setTimeout(() => {
        const st = useApp.getState();
        if (st.heartView === 'explorer' && st.explorerViaHover) st.dispatch({ type: 'EXIT_EXPLORER' });
        exitTimer.current = undefined;
      }, 450);
    };
    const down = () => { dragging.current = true; };
    const up = () => { dragging.current = false; };
    const leave = (e: MouseEvent) => { if (!e.relatedTarget) onMove({ clientX: -9999, clientY: -9999, pointerType: 'mouse', target: null } as unknown as PointerEvent); };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    document.addEventListener('mouseout', leave);
    return () => {
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerdown', down); window.removeEventListener('pointerup', up);
      document.removeEventListener('mouseout', leave); window.clearTimeout(exitTimer.current); exitTimer.current = undefined;
    };
  }, [view, viaHover]);

  if (!hit || !Number.isFinite(hit.cx) || !Number.isFinite(hit.cy) || !(hit.r > 0) || view !== 'docked' || urgentOpen) return null;
  const r = hit.r * (stacked ? 0.8 : 0.72);
  const open = (hover: boolean) => {
    const st = useApp.getState();
    st.dispatch({ type: 'ENTER_EXPLORER' });
    useApp.setState({ explorerViaHover: hover });
  };
  return (
    <button
      type="button"
      className="heart-hit fixed z-[8] rounded-full"
      style={{ left: hit.cx - r, top: hit.cy - r, width: r * 2, height: r * 2 }}
      aria-label="Explore the heart: see the chambers and blood flow up close"
      onPointerMove={(e) => {
        if (e.pointerType !== 'mouse' || !booted || enterTimer.current) return;
        enterTimer.current = window.setTimeout(() => { enterTimer.current = undefined; open(true); }, 260);
      }}
      onPointerLeave={() => { window.clearTimeout(enterTimer.current); enterTimer.current = undefined; }}
      onClick={() => { window.clearTimeout(enterTimer.current); enterTimer.current = undefined; open(false); }}
    />
  );
}

/** One-line headline: PREVENT % and category if present, else the screening summary (never the experimental model). */
function headline(p: PredictionResponse | null): { text: string; category: string | null } | null {
  if (!p) return null;
  const prevent = p.results.find((r) => r.kind === 'validated_equation' && r.eligible && r.riskEstimate);
  if (prevent) return { text: `${prevent.riskEstimate!.display} — ${prevent.predictionType.replace(/^Estimated /, 'estimated ')}`, category: prevent.riskCategory?.label ?? null };
  const sc = p.results.find((r) => r.kind === 'screening_summary') ?? p.results.find((r) => !r.experimental);
  if (!sc) return null;
  return { text: sc.riskCategory?.label ?? sc.predictionType, category: null };
}

/** The single explorer view: caption + Close, and the results panel beside the heart. */
export function ExplorerOverlay() {
  const s = useApp();
  const closeRef = useRef<HTMLButtonElement>(null);
  const { stacked } = useViewport();
  const open = s.heartView === 'explorer';
  useEffect(() => {
    if (!open) return;
    // Read the answers whenever the explorer opens (runs only if they changed since the last run).
    runReadout();
    if (!s.explorerViaHover) setTimeout(() => closeRef.current?.focus({ preventScroll: true }), 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (s.heartView === 'docked') return null;
  return (
    <>
      {open && (
        <div data-explore-ui className={`fixed left-[clamp(16px,4vw,64px)] top-[76px] z-[12] flex items-start justify-between gap-4 ${stacked ? 'right-[clamp(16px,4vw,64px)]' : 'right-[calc(min(400px,32vw)+clamp(16px,4vw,64px)+24px)]'}`}>
          <div>
            <p className="h2 text-[clamp(1.4rem,2vw,1.9rem)]">Inside your heart.</p>
            <p className="mt-1 text-[16px] soft">{stacked ? 'Drag to turn · pinch to zoom.' : 'Drag to turn · scroll to zoom · Esc to close.'}</p>
          </div>
          <button ref={closeRef} className="btn btn-primary !min-h-[44px]" onClick={() => s.dispatch({ type: 'EXIT_EXPLORER' })}><Icon name="close" size={18} /> Close</button>
        </div>
      )}
      <ReadoutPanel />
    </>
  );
}

export function ReadoutPanel() {
  const s = useApp();
  const { stacked } = useViewport();
  const r = s.readout;
  const areas = useMemo(() => relatedAreas(s.prediction, s.input), [s.prediction, s.input]);
  const head = headline(s.prediction);
  const primary = s.prediction?.results.find((x) => x.kind === 'validated_equation' && x.eligible && x.riskEstimate) ?? s.prediction?.results.find((x) => x.kind === 'screening_summary');
  const hasResult = (r.status === 'done' || r.status === 'running') && !!s.prediction && r.key != null;
  const idle = r.status === 'idle' && !s.prediction;
  return (
    <aside data-explore-ui aria-label="Your results" aria-live="polite"
      className={stacked
        ? `panel ro fixed inset-x-3 bottom-[62px] z-[12] flex flex-col p-4 ${s.heartView === 'focus' ? 'hidden' : ''} top-[54%]`
        : 'panel ro fixed bottom-[72px] right-[clamp(16px,4vw,64px)] top-[76px] z-[12] flex w-[min(400px,32vw)] min-w-[320px] flex-col p-5'}>
      <h2 className="h2 text-[22px]">Your results</h2>
      <div className="scroll-y scroll-fade mt-2 grid min-h-0 flex-1 content-start gap-3 pr-1">
        {idle && <p className="soft">Answer the questions on the left, then press Check my heart.</p>}
        {r.status === 'running' && <p className="ro-status"><span className="typing" aria-hidden="true"><span /><span /><span /></span>{r.step}</p>}
        {r.status === 'invalid' && (
          <div className="grid gap-1">
            <p className="font-medium">A couple of answers need a look first:</p>
            <ul className="grid gap-1 soft">{r.errors.map((e) => <li key={e}>• {e}</li>)}</ul>
          </div>
        )}
        {r.status === 'offline' && <p className="soft">{r.note}</p>}
        {s.urgent && <button className="rounded-xl bg-[var(--primary-deep)] p-3 text-left text-white ring-1 ring-white/20" onClick={() => useApp.setState({ urgentOpen: true })}><strong>You reported symptoms that may need emergency care.</strong> Call your local emergency number if they’re happening now.</button>}
        {hasResult && head && (
          <p className="ro-headline">{head.text}{head.category ? <span className="block text-[16px] font-medium soft" style={{ fontFamily: 'Geist, sans-serif' }}>{head.category}</span> : null}</p>
        )}
        {hasResult && (s.bpmLabel || s.bpmSource === 'measured') && (
          <p className="text-[16px]"><span className="mono">{Math.round(s.bpm)} bpm</span> — {s.bpmSource === 'measured' ? 'your measured resting rate.' : s.bpmLabel}</p>
        )}
        {hasResult && primary && (
          <div className="grid gap-2 soft">
            {primary.interpretation.map((p) => <p key={p}>{p}</p>)}
          </div>
        )}
        {hasResult && s.prediction && <TeamModelCard prediction={s.prediction} />}
        {hasResult && s.prediction && <CalciumCard prediction={s.prediction} />}
        {hasResult && s.prediction && (
          <section className="mt-1 border-t border-[var(--line)] pt-3">
            <h3 className="font-semibold">Areas linked to your answers</h3>
            {areas.length === 0 ? (
              <p className="mt-1 soft">None of your answers point to a particular area.</p>
            ) : (
              <ul className="mt-1 grid gap-0.5">
                {areas.map((a) => (
                  <li key={a.structureId}>
                    <button className="flex w-full items-start gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-[rgba(245,217,214,.1)]" onClick={() => s.dispatch({ type: 'FOCUS_ANATOMY', structureId: a.structureId, reason: 'result_topic' })}>
                      <span className="mt-2 h-2.5 w-2.5 flex-none rounded-full bg-[var(--primary)] ring-2 ring-white" aria-hidden="true" />
                      <span><span className="block font-medium">{structureName(a.structureId)}</span><span className="block text-[16px] soft">{linkSentence(a.answers)}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
      <p className="mt-2 border-t border-[var(--line)] pt-2 text-[16px] muted">Results from risk models and your answers, not a diagnosis.</p>
    </aside>
  );
}

const TEAM_MODEL_ID = 'team_mlp_uci_experimental';

/** The class team's own neural network (aai595_model.ipynb): score, top factors, honest labelling. */
function TeamModelCard({ prediction }: { prediction: PredictionResponse }) {
  const t = prediction.results.find((r) => r.modelId === TEAM_MODEL_ID);
  if (!t) return null;
  if (!t.eligible || !t.riskEstimate) {
    return (
      <section className="mt-1 border-t border-[var(--line)] pt-3">
        <h3 className="font-semibold">Our team’s model</h3>
        <p className="mt-1 text-[16px] soft">Not run: {t.ineligibleReasons[0] || (t.missingInputs.length ? `needs ${t.missingInputs.map((m) => m.label.toLowerCase()).join(' and ')}` : 'not enough answers')}.</p>
      </section>
    );
  }
  const top = t.contributors.filter((c) => c.direction !== 'neutral').slice(0, 3);
  const filled = t.missingInputs.length;
  return (
    <section className="mt-1 border-t border-[var(--line)] pt-3" aria-label="Our team's model">
      <h3 className="font-semibold">Our team’s model <span className="text-[14px] font-normal muted">· neural network · experimental</span></h3>
      <p className="mt-1 flex items-baseline gap-2">
        <span className="beat-num !text-[30px]">{t.riskEstimate.display}</span>
        <span className="text-[16px] soft">match with patients whose heart arteries were narrowed</span>
      </p>
      <p className="mt-1 text-[16px] soft">{t.interpretation[1]}</p>
      {top.length > 0 && (
        <ul className="mt-2 grid gap-0.5 text-[16px]">
          {top.map((c) => (
            <li key={c.factor} className="flex items-baseline justify-between gap-3">
              <span>{c.label} <span className="muted">({c.valueDisplay})</span></span>
              <span className="mono whitespace-nowrap">{c.direction === 'increases' ? '↑' : '↓'} {Math.abs((c.magnitude ?? 0) * 100).toFixed(0)} pts</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[14px] muted">
        Trained on 920 patients already referred for heart tests (UCI Heart Disease, 1980s).
        {t.metrics?.auroc != null && <> Test set: AUROC <span className="mono">{t.metrics.auroc.toFixed(2)}</span>.</>}
        {filled > 0 && <> {filled} of its 9 inputs were left blank and filled with typical values.</>}
      </p>
    </section>
  );
}

const VESSEL_LABEL: Record<string, string> = { lm: 'left main', lad: 'LAD', lcx: 'LCx', rca: 'RCA' };

/** Coronary calcium: the user's own CT score (never estimated), or a clearly labelled example. */
function CalciumCard({ prediction }: { prediction: PredictionResponse }) {
  const example = useApp((s) => s.calciumExample);
  const ca = prediction.calcium;
  if (!ca) {
    return (
      <section className="mt-1 border-t border-[var(--line)] pt-3" aria-label="Coronary calcium">
        <h3 className="font-semibold">Calcium in the heart’s arteries</h3>
        <p className="mt-1 text-[16px] soft">
          Only a CT calcium scan can measure this, so none is drawn on your heart. If you’ve had one, add your score in question 11.
        </p>
        <button className="hb-link mt-1 text-[16px]" onClick={() => useApp.setState({ calciumExample: !example })}>
          {example ? 'hide the example' : 'show an example of what calcium looks like'}
        </button>
        {example && <p className="mt-1 text-[14px] font-medium text-[#FFB3B9]">Example only: not based on you. Ivory spots = calcified plaque (moderate amount).</p>}
      </section>
    );
  }
  const parts = Object.entries(ca.vessels).filter(([, v]) => (v ?? 0) > 0);
  return (
    <section className="mt-1 border-t border-[var(--line)] pt-3" aria-label="Coronary calcium">
      <h3 className="font-semibold">Calcium in the heart’s arteries <span className="text-[14px] font-normal muted">· from your CT scan</span></h3>
      <p className="mt-1 flex items-baseline gap-2">
        <span className="beat-num !text-[30px]">{ca.score}</span>
        <span className="text-[16px] soft">{ca.label.toLowerCase()}</span>
      </p>
      {parts.length > 0 && <p className="text-[16px] soft">{parts.map(([k, v]) => `${VESSEL_LABEL[k]} ${v}`).join(' · ')}</p>}
      <p className="mt-1 text-[16px] soft">{ca.meaning[0]}</p>
      <p className="mt-1 text-[14px] muted">
        {ca.score === 0
          ? 'No deposits are drawn, because your scan found none.'
          : ca.perVesselGiven
            ? 'The ivory spots are drawn on the arteries your report lists; their exact positions are illustrative.'
            : 'The amount of ivory spots follows your score; where they sit is illustrative, because a total score doesn’t say where the calcium is.'}
        {' '}{ca.meaning[1]}
      </p>
      <p className="mt-1 text-[14px] muted">
        Bands: {ca.sources.map((x, i) => <Fragment key={x.url}>{i > 0 && ' · '}<a className="underline underline-offset-4" href={x.url} target="_blank" rel="noreferrer">{x.publisher}</a></Fragment>)}
      </p>
    </section>
  );
}

/** Compact panel for one area: why it's linked, what it normally does, when to get checked. */
export function FocusPanel() {
  const s = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const { stacked } = useViewport();
  const id = s.focusedStructure;
  const areas = useMemo(() => relatedAreas(s.prediction, s.input), [s.prediction, s.input]);
  useEffect(() => {
    if (s.heartView === 'focus' && ref.current) {
      gsap.fromTo(ref.current, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: s.reducedMotion ? 0 : 0.5, ease: 'power3.out', delay: s.reducedMotion ? 0 : 0.2 });
      setTimeout(() => ref.current?.querySelector<HTMLElement>('h2')?.focus(), 80);
    }
  }, [id, s.heartView, s.reducedMotion]);
  if (s.heartView !== 'focus' || !id) return null;
  const st = getStructure(id);
  const linked = areas.find((a) => a.structureId === id);
  const back = () => useApp.setState({ heartView: s.returnView === 'focus' ? 'docked' : s.returnView, focusedStructure: null });
  return (
    <aside ref={ref} data-explore-ui aria-label={`About the ${structureName(id)}`}
      className={stacked
        ? 'panel fixed inset-x-3 bottom-[62px] z-[13] max-h-[44vh] overflow-hidden p-4'
        : 'panel fixed bottom-[76px] left-[clamp(16px,4vw,64px)] z-[12] w-[min(380px,32vw)] p-5'}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow">{linked ? 'Area linked to your answers' : 'How it works'}</p>
          <h2 tabIndex={-1} className="h2 mt-1 text-[clamp(1.4rem,2vw,1.8rem)] outline-none">{st?.name ?? structureName(id)}</h2>
        </div>
        <button className="btn btn-ghost !min-h-[40px] !px-3" aria-label="Back to the whole heart" onClick={back}><Icon name="back" size={18} /></button>
      </div>
      <div className="scroll-y scroll-fade mt-2 grid max-h-[38vh] gap-2 text-[16px]">
        {linked && <p className="font-medium">{linkSentence(linked.answers)}</p>}
        {st?.normalFunction && <p className="soft">{st.normalFunction}</p>}
        {st?.seekCareWhen?.[0] && <p className="text-[16px]"><span className="font-semibold">When to get checked: </span><span className="soft">{st.seekCareWhen[0]}</span></p>}
      </div>
    </aside>
  );
}

/** Text alternative for the 3D visualization (screen readers). */
export function HeartDescription() {
  const s = useApp();
  const parts = [
    `Interactive 3D illustration of a human heart, beating at ${Math.round(s.bpm)} beats per minute (${s.bpmSource === 'measured' ? 'your measured resting rate' : s.bpmLabel ? s.bpmLabel : 'illustrative rate'}).`,
    s.heartView === 'explorer' ? 'See-through view of the four chambers with labels. Blue particles show oxygen-poor blood moving through the right side of the heart to the lungs; red particles show oxygen-rich blood from the lungs through the left side to the body.' : '',
    s.heartView === 'focus' && s.focusedStructure ? `Focused on the ${structureName(s.focusedStructure)}.` : '',
  ];
  return <p className="sr-only" aria-live="polite">{parts.filter(Boolean).join(' ')}</p>;
}
