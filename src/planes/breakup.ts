// Cuts a plane into the pieces it can break into. The cuts run along ragged lines so torn edges do not look sawn.
import * as THREE from 'three/webgpu';
export const CHUNKS = ['core', 'tail', 'wingL', 'wingR', 'tipL', 'tipR'] as const;
export type Chunk = typeof CHUNKS[number];
export interface Cuts { root: number; tip: number; tail: number }
export const cutsFor = (tip: number, elevatorZ: number): Cuts => ({ root: .68, tip: .68 + (tip - .68) * .52, tail: elevatorZ * .63 });
const rag = (a: number, b: number) => Math.sin(a * 9.1 + b * 4.3) * .5 + Math.sin(a * 23.7 - b * 17.1 + 2) * .3 + Math.sin(a * 51 + b * 39) * .2;
/** Which piece a point of the plane belongs to. Local axes: x right, y up, z back. The wheels stay with the fuselage. */
export function chunkAt(x: number, y: number, z: number, c: Cuts): Chunk {
  if (z > c.tail + rag(x, y) * .16) return 'tail'; const w = Math.abs(x); if (w < c.root + rag(z, y) * .11 || (y < -.95 && w < 1.15)) return 'core';
  return w < c.tip + rag(z + 3, y) * .2 ? (x < 0 ? 'wingL' : 'wingR') : x < 0 ? 'tipL' : 'tipR';
}
/** Same vertices, one index list per piece. */
export function split(g: THREE.BufferGeometry, c: Cuts) {
  const P = g.getAttribute('position'), I = g.getIndex()!, lists = Object.fromEntries(CHUNKS.map(k => [k, [] as number[]])) as Record<Chunk, number[]>, mid = Object.fromEntries(CHUNKS.map(k => [k, new THREE.Vector3()])) as Record<Chunk, THREE.Vector3>, out = {} as Record<Chunk, { geo: THREE.BufferGeometry; mid: THREE.Vector3 }>;
  for (let i = 0; i < I.count; i += 3) { const a = I.getX(i), b = I.getX(i + 1), d = I.getX(i + 2), x = (P.getX(a) + P.getX(b) + P.getX(d)) / 3, y = (P.getY(a) + P.getY(b) + P.getY(d)) / 3, z = (P.getZ(a) + P.getZ(b) + P.getZ(d)) / 3, k = chunkAt(x, y, z, c); lists[k].push(a, b, d); mid[k].x += x; mid[k].y += y; mid[k].z += z; }
  for (const k of CHUNKS) { const geo = new THREE.BufferGeometry(); for (const n in g.attributes) geo.setAttribute(n, g.attributes[n]); geo.setIndex(new THREE.BufferAttribute(Uint32Array.from(lists[k]), 1)); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 9); mid[k].divideScalar(Math.max(1, lists[k].length / 3)); out[k] = { geo, mid: mid[k] }; }
  return out;
}
export interface Kit { cuts: Cuts; /** a speck holding every material, drawn once so the first wreck does not stall the game */ warm(): THREE.Object3D; /** build one piece in plane space, for near and for far */ piece(k: Chunk | 'prop', burnt: boolean): { obj: THREE.Group; hi: THREE.Object3D; lo: THREE.Object3D }; /** give a piece back for the next wreck */ free(k: Chunk | 'prop', burnt: boolean, p: { obj: THREE.Group; hi: THREE.Object3D; lo: THREE.Object3D }): void; mid: Record<Chunk | 'prop', THREE.Vector3> }
const HOME: Record<string, Chunk | 'prop'> = { prop: 'prop', aileron_L: 'tipL', aileron_L2: 'tipL', aileron_R: 'tipR', aileron_R2: 'tipR', elevator: 'tail', rudder: 'tail', torso: 'core', head: 'core', turret: 'core', tguns: 'core' };
export function makeKit(hi: THREE.Object3D, lo: THREE.Mesh, tip: number): Kit {
  let body!: THREE.Mesh; const extra: THREE.Mesh[] = []; hi.traverse(o => { if (!(o as THREE.Mesh).isMesh) return; if (o.name === 'body') body = o as THREE.Mesh; else extra.push(o as THREE.Mesh); });
  const ez = extra.find(o => o.name === 'elevator')?.position.z ?? 3.9, cuts = cutsFor(tip, ez), H = split(body.geometry, cuts), L = split(lo.geometry, cuts), shade = (m: THREE.Material, v: number) => { const c = (m as THREE.MeshStandardMaterial).clone(); c.color.setScalar(v); return c; };
  const mats = { hi: [shade(body.material as THREE.Material, .85), shade(body.material as THREE.Material, .3)], lo: [shade(lo.material as THREE.Material, .85), shade(lo.material as THREE.Material, .3)] };
  const mid = { ...Object.fromEntries(CHUNKS.map(k => [k, H[k].mid])), prop: extra.find(o => o.name === 'prop')?.position.clone() ?? new THREE.Vector3(0, 0, -1.8) } as Kit['mid']; mid.core.set(0, 0, 0);
  const pool = new Map<string, { obj: THREE.Group; hi: THREE.Object3D; lo: THREE.Object3D }[]>(), key = (k: string, burnt: boolean) => k + +burnt;
  return { cuts, mid, free(k, burnt, p) { p.obj.removeFromParent(); const id = key(k, burnt), l = pool.get(id); if (l) l.push(p); else pool.set(id, [p]); }, warm() { const g = new THREE.Group(); for (const [k, m] of [[H.core.geo, mats.hi], [L.core.geo, mats.lo]] as const) for (const x of m) { const o = new THREE.Mesh(k, x); o.castShadow = o.receiveShadow = m === mats.hi; o.frustumCulled = false; g.add(o); } g.scale.setScalar(1e-4); return g; }, piece(k, burnt) {
    const used = pool.get(key(k, burnt))?.pop(); if (used) { for (const m of used.hi.children) { const e = extra.find(x => x.name === m.name); if (e) { m.position.copy(e.position); m.quaternion.copy(e.quaternion); } } return used; }
    const obj = new THREE.Group(), h = new THREE.Group(), l = new THREE.Group(), b = burnt ? 1 : 0; if (k !== 'prop') { const a = new THREE.Mesh(H[k].geo, mats.hi[b]), z = new THREE.Mesh(L[k].geo, mats.lo[b]); a.castShadow = a.receiveShadow = true; h.add(a); l.add(z); }
    for (const e of extra) if (HOME[e.name] === k) { const m = new THREE.Mesh(e.geometry, mats.hi[b]); m.name = e.name; m.position.copy(e.position); m.quaternion.copy(e.quaternion); m.castShadow = true; h.add(m); } l.visible = false; obj.add(h, l); return { obj, hi: h, lo: l }; } };
}
