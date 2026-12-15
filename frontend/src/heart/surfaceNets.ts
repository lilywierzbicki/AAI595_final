/** Naive Surface Nets polygonisation of a signed-distance field, with Newton snapping and SDF normals. */
import type { V3 } from './anatomy3d';
import { gradient } from './sdf';

export interface MeshData { positions: Float32Array; normals: Float32Array; indices: Uint32Array }

const CORNERS: V3[] = [];
for (let c = 0; c < 8; c++) CORNERS.push([c & 1, (c >> 1) & 1, (c >> 2) & 1]);
const EDGES: Array<[number, number]> = [];
for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) {
  const da = CORNERS[a], db = CORNERS[b];
  if (Math.abs(da[0] - db[0]) + Math.abs(da[1] - db[1]) + Math.abs(da[2] - db[2]) === 1) EDGES.push([a, b]);
}

export function surfaceNets(
  f: (x: number, y: number, z: number) => number,
  min: V3, max: V3, cell: number, field?: Float32Array,
): MeshData {
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1;
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1;
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const F = field ?? new Float32Array(nx * ny * nz);
  if (!field) {
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      F[i + nx * (j + ny * k)] = f(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
    }
  }
  const cx = nx - 1, cy = ny - 1, cz = nz - 1;
  const cellVert = new Int32Array(cx * cy * cz).fill(-1);
  const pos: number[] = [];
  const val = new Float32Array(8);

  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) {
      const o = CORNERS[c];
      const v = F[i + o[0] + nx * (j + o[1] + ny * (k + o[2]))];
      val[c] = v;
      if (v < 0) mask |= 1 << c;
    }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of EDGES) {
      const va = val[a], vb = val[b];
      if ((va < 0) === (vb < 0)) continue;
      const t = va / (va - vb);
      const A = CORNERS[a], B = CORNERS[b];
      sx += A[0] + (B[0] - A[0]) * t; sy += A[1] + (B[1] - A[1]) * t; sz += A[2] + (B[2] - A[2]) * t; n++;
    }
    cellVert[i + cx * (j + cy * k)] = pos.length / 3;
    pos.push(min[0] + (i + sx / n) * cell, min[1] + (j + sy / n) * cell, min[2] + (k + sz / n) * cell);
  }

  const idx: number[] = [];
  const cv = (i: number, j: number, k: number) => cellVert[i + cx * (j + cy * k)];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c);
    else idx.push(a, b, c, a, c, d);
  };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v0 = F[i + nx * (j + ny * k)];
    const inside = v0 < 0;
    // x-edge: shared by cells (i, j-1..j, k-1..k)
    if (i < cx && j > 0 && k > 0 && j < cy && k < cz) {
      const v1 = F[i + 1 + nx * (j + ny * k)];
      if ((v1 < 0) !== inside) quad(cv(i, j - 1, k - 1), cv(i, j, k - 1), cv(i, j, k), cv(i, j - 1, k), !inside);
    }
    // y-edge
    if (j < cy && i > 0 && k > 0 && i < cx && k < cz) {
      const v1 = F[i + nx * (j + 1 + ny * k)];
      if ((v1 < 0) !== inside) quad(cv(i - 1, j, k - 1), cv(i - 1, j, k), cv(i, j, k), cv(i, j, k - 1), !inside);
    }
    // z-edge
    if (k < cz && i > 0 && j > 0 && i < cx && j < cy) {
      const v1 = F[i + nx * (j + ny * (k + 1))];
      if ((v1 < 0) !== inside) quad(cv(i - 1, j - 1, k), cv(i, j - 1, k), cv(i, j, k), cv(i - 1, j, k), !inside);
    }
  }

  // Snap vertices onto the true surface and take normals from the SDF gradient.
  const nv = pos.length / 3;
  const positions = new Float32Array(pos);
  const normals = new Float32Array(nv * 3);
  for (let v = 0; v < nv; v++) {
    let x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    for (let it = 0; it < 2; it++) {
      const d = f(x, y, z);
      const g = gradient(f, x, y, z);
      x -= g[0] * d; y -= g[1] * d; z -= g[2] * d;
    }
    positions[v * 3] = x; positions[v * 3 + 1] = y; positions[v * 3 + 2] = z;
    const g = gradient(f, x, y, z, cell * 0.5);
    normals[v * 3] = g[0]; normals[v * 3 + 1] = g[1]; normals[v * 3 + 2] = g[2];
  }

  // Fix winding so faces point along the outward gradient.
  const indices = new Uint32Array(idx);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const e1x = positions[b] - positions[a], e1y = positions[b + 1] - positions[a + 1], e1z = positions[b + 2] - positions[a + 2];
    const e2x = positions[c] - positions[a], e2y = positions[c + 1] - positions[a + 1], e2z = positions[c + 2] - positions[a + 2];
    const fx = e1y * e2z - e1z * e2y, fy = e1z * e2x - e1x * e2z, fz = e1x * e2y - e1y * e2x;
    const nx2 = normals[a] + normals[b] + normals[c], ny2 = normals[a + 1] + normals[b + 1] + normals[c + 1], nz2 = normals[a + 2] + normals[b + 2] + normals[c + 2];
    if (fx * nx2 + fy * ny2 + fz * nz2 < 0) { const tmp = indices[t + 1]; indices[t + 1] = indices[t + 2]; indices[t + 2] = tmp; }
  }
  return { positions, normals, indices };
}
