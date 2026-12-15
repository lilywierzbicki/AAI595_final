import type { GeometryResult } from './heartGeometry.worker';

let promise: Promise<GeometryResult> | null = null;

export const isLowPower = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(max-width: 767px)').matches || (navigator.hardwareConcurrency ?? 8) <= 4);

/** Generates the procedural heart surfaces in a Web Worker (once). */
export function loadHeartGeometry(): Promise<GeometryResult> {
  if (promise) return promise;
  promise = new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./heartGeometry.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<GeometryResult>) => { resolve(e.data); worker.terminate(); };
    worker.onerror = (e) => { reject(new Error(e.message || 'Heart geometry worker failed')); worker.terminate(); };
    worker.postMessage({ cell: isLowPower() ? 0.027 : 0.019 });
  });
  return promise;
}
