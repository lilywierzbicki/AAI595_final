import * as THREE from 'three';
import { matcaps } from '../heart/materials';
import { isLowPower } from '../heart/geometryLoader';

/** Runtime view of assets/public/manifest.json (CONTRACT §6). Everything here is optional. */
export interface AssetEntry { id: string; role: string; path: string; mobilePath?: string; critical?: boolean; usage?: string }
export interface Manifest { version: string; assets: AssetEntry[]; glb?: { available: boolean; path: string | null } }

let manifestPromise: Promise<Manifest | null> | null = null;

export function loadManifest(): Promise<Manifest | null> {
  if (!manifestPromise) {
    manifestPromise = fetch('/assets/manifest.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return manifestPromise;
}

export const assetUrl = (m: Manifest | null, id: string): string | null => {
  const a = m?.assets.find((x) => x.id === id);
  if (!a) return null;
  return isLowPower() && a.mobilePath ? a.mobilePath : a.path;
};

function preloadImage(src: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = src;
  });
}

/** Preload the manifest's critical images (loader waits on these). */
export async function preloadCritical(m: Manifest | null) {
  if (!m) return;
  const crit = m.assets.filter((a) => a.critical && /\.(webp|png|jpe?g|avif)$/i.test(a.path));
  await Promise.all(crit.map((a) => preloadImage(isLowPower() && a.mobilePath ? a.mobilePath : a.path)));
}

/** Lazily load matcap references into the heart shaders; fades them in when ready. */
export function loadMatcaps(m: Manifest | null) {
  if (!m) return;
  const loader = new THREE.TextureLoader();
  const map: Array<[keyof typeof matcaps, string]> = [
    ['tissue', 'matcap-tissue-soft'], ['artery', 'matcap-artery-wall'], ['vein', 'matcap-vein-wall'], ['plaque', 'matcap-plaque'],
  ];
  let loaded = 0;
  for (const [slot, id] of map) {
    const a = m.assets.find((x) => x.id === id);
    if (!a) continue;
    loader.load(a.path, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      (matcaps[slot] as { value: THREE.Texture | null }).value = tex;
      loaded++;
      if (slot === 'tissue') matcaps.amount.value = 1;
    });
  }
  return loaded;
}

let outline: Promise<string | null> | null = null;
/** Inline path data of the original traced heart silhouette (asset pipeline). */
export function loadOutlinePath(m: Manifest | null): Promise<string | null> {
  if (outline) return outline;
  const a = m?.assets.find((x) => x.id === 'heart-outline-svg');
  if (!a) return Promise.resolve(null);
  outline = fetch(a.path)
    .then((r) => (r.ok ? r.text() : null))
    .then((t) => (t ? t.match(/\sd="([^"]+)"/)?.[1] ?? null : null))
    .catch(() => null);
  return outline;
}
