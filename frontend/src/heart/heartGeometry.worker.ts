/// <reference lib="webworker" />
/**
 * Builds the procedural heart surfaces off the main thread: the epicardial
 * shell (with per-vertex chamber region ids), four chamber cavities, and the
 * coronary artery centre-lines projected onto the shell surface.
 */
import { CORONARY_RAW, SHELL_BOUNDS, type V3 } from './anatomy3d';
import { cavitySdf, primDistances, projectToSurface, shellSdf } from './sdf';
import { surfaceNets, type MeshData } from './surfaceNets';

export interface GeometryRequest { cell: number }
export interface GeometryResult {
  shell: MeshData & { region: Float32Array; ao: Float32Array };
  cavities: Record<'lv' | 'rv' | 'ra' | 'la', MeshData>;
  coronaries: Record<string, number[]>;
  ms: number;
}

self.onmessage = (e: MessageEvent<GeometryRequest>) => {
  const t0 = performance.now();
  const cell = e.data.cell;
  const shell = surfaceNets(shellSdf, SHELL_BOUNDS.min, SHELL_BOUNDS.max, cell);

  const nv = shell.positions.length / 3;
  const region = new Float32Array(nv);
  for (let v = 0; v < nv; v++) {
    const p = primDistances(shell.positions[v * 3], shell.positions[v * 3 + 1], shell.positions[v * 3 + 2]);
    // LV=0, RV=1, RA=2, LA=3 — nearest primitive wins.
    let best = p.lv, id = 0;
    if (p.rv < best) { best = p.rv; id = 1; }
    if (p.ra < best) { best = p.ra; id = 2; }
    if (p.la < best) { id = 3; }
    region[v] = id;
  }

  // Baked SDF ambient occlusion: grooves and chamber junctions read as sculpted forms.
  const ao = new Float32Array(nv);
  for (let v = 0; v < nv; v++) {
    const x = shell.positions[v * 3], y = shell.positions[v * 3 + 1], z = shell.positions[v * 3 + 2];
    const nx = shell.normals[v * 3], ny = shell.normals[v * 3 + 1], nz = shell.normals[v * 3 + 2];
    let occ = 0, w = 1;
    for (let i = 1; i <= 5; i++) {
      const h = 0.022 * i;
      occ += w * (h - shellSdf(x + nx * h, y + ny * h, z + nz * h));
      w *= 0.6;
    }
    ao[v] = Math.max(0, Math.min(1, 1 - occ * 7));
  }

  const cavCell = cell * 1.25;
  const cavities = {
    lv: surfaceNets((x, y, z) => cavitySdf('lv', x, y, z), [-0.25, -0.75, -0.4], [0.45, 0.32, 0.4], cavCell),
    rv: surfaceNets((x, y, z) => cavitySdf('rv', x, y, z), [-0.55, -0.62, -0.1], [0.3, 0.3, 0.66], cavCell),
    ra: surfaceNets((x, y, z) => cavitySdf('ra', x, y, z), [-0.75, 0.0, -0.22], [-0.25, 0.52, 0.26], cavCell),
    la: surfaceNets((x, y, z) => cavitySdf('la', x, y, z), [-0.22, 0.14, -0.58], [0.38, 0.54, -0.14], cavCell),
  };

  const coronaries: Record<string, number[]> = {};
  for (const [key, def] of Object.entries(CORONARY_RAW)) {
    const out: number[] = [];
    for (const p of def.pts) {
      const q = projectToSurface(shellSdf, p as V3, def.r0 * 0.75);
      out.push(q[0], q[1], q[2]);
    }
    coronaries[key] = out;
  }

  const result: GeometryResult = { shell: { ...shell, region, ao }, cavities, coronaries, ms: performance.now() - t0 };
  const transfer: Transferable[] = [shell.positions.buffer, shell.normals.buffer, shell.indices.buffer, region.buffer, ao.buffer];
  for (const c of Object.values(cavities)) transfer.push(c.positions.buffer, c.normals.buffer, c.indices.buffer);
  (self as unknown as Worker).postMessage(result, transfer);
};
