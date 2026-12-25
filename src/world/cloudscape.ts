// Procedural cloud architecture. Every cloud is a hierarchy of ellipsoids: trunk cells, then lobes on
// their upper surfaces, then smaller lobes, which the GPU merges and erodes into a voxel field.
import { rng, lerp } from '../util';
export const TILE = 12288, SLAB_Y = 110, SLAB_H = 2048, BINS = 32;
export type Sky = 'towers' | 'fair' | 'storm';
export interface CloudInfo { x: number; y: number; z: number; r: number; top: number; kind: string }
export interface Cloudscape { puffs: Float32Array; bins: Uint32Array; refs: Uint32Array; tunnels: Float32Array; tunnelCount: number; clouds: CloudInfo[]; pockets: { x: number; y: number; z: number }[] }

export function buildCloudscape(seed: number, sky: Sky): Cloudscape {
  const R = rng(seed * 7919 + 17), puffs: number[] = [], tunnels: number[] = [], clouds: CloudInfo[] = [], pockets: Cloudscape['pockets'] = [];
  const rr = (a: number, b: number) => a + (b - a) * R();
  const maxY = SLAB_Y + SLAB_H - 130;
  const add = (x: number, y: number, z: number, rx: number, ry: number, rz: number, base: number, d: number) => {
    if (y + ry > maxY) ry = Math.max(30, maxY - y); if (y > maxY - 30) return;
    puffs.push(x, y, z, base, rx, ry, rz, d);
  };
  const lobes = (x: number, y: number, z: number, r: number, base: number, d: number, depth: number) => {
    const n = depth > 1 ? 7 : 5;
    for (let i = 0; i < n; i++) {
      const a = R() * 6.283, e = Math.asin(rr(-0.15, 1)), k = r * rr(0.7, 0.95), s = r * rr(0.36, 0.56);
      const nx = x + Math.cos(a) * Math.cos(e) * k, ny = y + Math.sin(e) * k, nz = z + Math.sin(a) * Math.cos(e) * k;
      if (ny < base) continue;
      add(nx, ny, nz, s * rr(.95, 1.2), s * rr(.8, 1), s * rr(.95, 1.2), base, d);
      if (depth > 1 && s > 65) lobes(nx, ny, nz, s, base, d, depth - 1);
    }
  };
  const cumulus = (x: number, z: number, rad: number, height: number, base: number, kind: string, d = 1) => {
    const n = kind === 'tower' ? 9 : kind === 'cumulus' ? 7 : 4, lean = rr(-0.25, 0.25), leanZ = rr(-0.25, 0.25), stretch = rr(0.7, 1.4), ang = R() * 6.283;
    for (let i = 0; i < n; i++) {
      const a = i * 2.399 + R(), q = Math.sqrt(i / n) * rad * 0.72, lx = Math.cos(a) * q * stretch, lz = Math.sin(a) * q / stretch;
      const px = x + lx * Math.cos(ang) - lz * Math.sin(ang), pz = z + lx * Math.sin(ang) + lz * Math.cos(ang);
      const h = height * (1 - 0.72 * (q / rad) ** 1.3) * rr(0.72, 1.05), s = rad * rr(0.32, 0.46);
      // a column of cells narrowing and widening as it rises
      const cells = Math.max(1, Math.round(h / (s * 1.05)));
      for (let c = 0; c < cells; c++) {
        const f = cells === 1 ? 0.4 : c / (cells - 1), w = s * lerp(1.08, 0.72, f) * rr(0.86, 1.15), y = base + s * 0.35 + f * Math.max(0, h - s);
        const cx = px + lean * (y - base) + rr(-.2, .2) * s, cz = pz + leanZ * (y - base) + rr(-.2, .2) * s;
        add(cx, y, cz, w * 1.08, w * 0.9, w * 1.08, base, d);
        lobes(cx, y, cz, w, base, d, w > 150 ? 2 : 1);
      }
    }
    clouds.push({ x, y: base + height * 0.45, z, r: rad, top: base + height, kind });
  };
  const free: [number, number, number][] = [];
  const place = (r: number, gap: number): [number, number] | null => {
    for (let t = 0; t < 60; t++) {
      const x = R() * TILE, z = R() * TILE;
      if (free.every(([a, b, q]) => { let dx = Math.abs(a - x), dz = Math.abs(b - z); dx = Math.min(dx, TILE - dx); dz = Math.min(dz, TILE - dz); return Math.hypot(dx, dz) > (q + r) * gap; })) { free.push([x, z, r]); return [x, z]; }
    }
    return null;
  };
  const cfg = { towers: [20, 120, 130, 0.9], fair: [11, 165, 210, 0.6], storm: [24, 105, 100, 1.5] }[sky];
  // towers: the landmarks you fly around, with canyons and bored-out tunnels
  for (let i = 0; i < cfg[0]; i++) {
    const r = rr(560, 900), p = place(r, 0.72); if (!p) continue;
    const base = SLAB_Y + rr(120, 220), h = rr(1050, 1580); cumulus(p[0], p[1], r, h, base, 'tower');
    if (i % 2 === 0) { // tunnel straight through, with a hollow chamber where the pickups hide
      const a = R() * 6.283, y = base + h * rr(0.22, 0.4), L = r * 1.7, dy = rr(-90, 90);
      tunnels.push(p[0] - Math.cos(a) * L, y - dy, p[1] - Math.sin(a) * L, rr(85, 115), p[0] + Math.cos(a) * L, y + dy, p[1] + Math.sin(a) * L, 0);
      tunnels.push(p[0] - 60, y, p[1], 190, p[0] + 60, y, p[1] + 1, 0);
      pockets.push({ x: p[0], y, z: p[1] });
    }
    if (sky === 'storm' && i < 3) for (let k = 0; k < 26; k++) { // anvil
      const a = R() * 6.283, q = Math.sqrt(R()) * r * 1.9, s = rr(200, 330);
      add(p[0] + Math.cos(a) * q + r * .5, maxY - rr(90, 190), p[1] + Math.sin(a) * q, s * 1.5, s * 0.34, s * 1.5, base, 0.75);
    }
  }
  for (let i = 0; i < cfg[1]; i++) { const r = rr(240, 460), p = place(r, 0.6); if (p) cumulus(p[0], p[1], r, r * (sky === 'fair' ? rr(1.3, 2.3) : rr(0.95, 1.7)), SLAB_Y + rr(115, 380), 'cumulus'); }
  for (let i = 0; i < cfg[2]; i++) { const r = rr(95, 210), p = place(r, 0.52); if (p) cumulus(p[0], p[1], r, r * rr(0.5, 0.9), SLAB_Y + rr(120, 950), 'wisp', rr(0.45, 0.8)); }
  // broken stratocumulus shelves
  const shelves = Math.round(cfg[3] * 7);
  for (let k = 0; k < shelves; k++) {
    const x = R() * TILE, z = R() * TILE, y = SLAB_Y + rr(650, 1500), rad = rr(900, 1500);
    for (let i = 0; i < 55; i++) {
      const a = R() * 6.283, q = Math.sqrt(R()) * rad, s = rr(90, 200);
      add(x + Math.cos(a) * q, y + rr(-35, 35), z + Math.sin(a) * q * 0.6, s * 1.35, s * 0.42, s * 1.35, y - 70, 0.6);
    }
  }
  // spatial bins so each voxel only visits nearby ellipsoids
  const n = puffs.length / 8, cell = TILE / BINS, lists: number[][] = Array.from({ length: BINS * BINS }, () => []);
  for (let i = 0; i < n; i++) {
    const x = puffs[i * 8], z = puffs[i * 8 + 2], ex = Math.max(puffs[i * 8 + 4], puffs[i * 8 + 6]) + 490;
    const x0 = Math.floor((x - ex) / cell), x1 = Math.floor((x + ex) / cell), z0 = Math.floor((z - ex) / cell), z1 = Math.floor((z + ex) / cell);
    for (let b = z0; b <= Math.min(z1, z0 + BINS - 1); b++) for (let a = x0; a <= Math.min(x1, x0 + BINS - 1); a++) lists[((b % BINS + BINS) % BINS) * BINS + (a % BINS + BINS) % BINS].push(i);
  }
  const bins = new Uint32Array(BINS * BINS * 2), refs: number[] = [];
  lists.forEach((l, i) => { bins[i * 2] = refs.length; bins[i * 2 + 1] = l.length; for (const v of l) refs.push(v); });
  if (!tunnels.length) tunnels.push(0, -9999, 0, 1, 1, -9999, 0, 0);
  return { puffs: new Float32Array(puffs), bins, refs: new Uint32Array(refs), tunnels: new Float32Array(tunnels), tunnelCount: tunnels.length / 8, clouds, pockets };
}
