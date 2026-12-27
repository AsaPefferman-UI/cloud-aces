import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CHUNKS, cutsFor, makeKit, split } from '../src/planes/breakup';
import { Wreck, type World } from '../src/sim/wreck';
import { Body } from '../src/sim/flight';
import { ROSTER } from '../src/planes/roster';
import { FATES, type Fate, type Plan } from '../src/sim/fate';
const plane = () => { const g = new THREE.BoxGeometry(8.4, 1.2, 7, 24, 3, 24); const hi = new THREE.Group(), add = (n: string, x: number, z: number, geo: THREE.BufferGeometry = new THREE.BoxGeometry(.4, .1, .4)) => { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial()); m.name = n; m.position.set(x, 0, z); hi.add(m); }; add('body', 0, 0, g); add('prop', 0, -2); add('elevator', 0, 3.5); add('aileron_L', -3.5, 0); add('aileron_R', 3.5, 0); add('torso', 0, .5); add('head', 0, .5); return makeKit(hi, new THREE.Mesh(g.clone(), new THREE.MeshStandardMaterial()), 4.2); };
const world = (o: { water?: boolean } = {}) => { const heard: string[] = [], group = new THREE.Group(), kit = plane(), g = { group, fx: { emit() {}, once() {} }, engine: { flashes: [], flash() {}, carve() {}, densityAt: () => 0 }, terrain: { height: () => 0, water: () => !!o.water, mud: () => 0 }, models: { kit: () => kit }, sound: (k: string) => { heard.push(k); }, jolt() {} } as unknown as World; return { g, heard, group, kit }; };
const plan = (fate: Fate, p: Partial<Plan> = {}): Plan => ({ fate, fire: fate === 'torch' ? 1 : 0, off: [fate === 'wing', false], boomAt: fate === 'burst' ? 0 : fate === 'ammo' ? 1.2 : Infinity, dir: -1, ...p });
const body = (y: number, down = 0) => { const b = new Body(ROSTER.camel); b.place(new THREE.Vector3(0, y, 0), new THREE.Vector3(0, -down, -1).normalize(), 60); return b; };
const cam = new THREE.Vector3(0, 50, 60), count = (a: string[], k: string) => a.filter(x => x === k).length;
/** run until it is gone; returns the seconds it took and when the fuselage touched down */
const fly = (w: Wreck, max = 160) => { let t = 0, down = -1; while (!w.done && t < max) { w.update(1 / 60, cam); t += 1 / 60; if (down < 0 && w.core.down) down = t; for (const b of w.bits) if (!Number.isFinite(b.pos.lengthSq() + b.vel.lengthSq() + b.q.x + b.w.lengthSq())) throw new Error('lost a piece'); } return { t, down }; };
describe('cutting a plane up', () => {
  it('puts every triangle in exactly one piece', () => { const g = new THREE.BoxGeometry(8.4, 1.2, 7, 24, 3, 24), s = split(g, cutsFor(4.2, 3.5)); expect(CHUNKS.reduce((n, k) => n + s[k].geo.getIndex()!.count, 0)).toBe(g.getIndex()!.count); for (const k of CHUNKS) expect(s[k].geo.getIndex()!.count).toBeGreaterThan(0); });
  it('hands pieces back in their first pose', () => { const k = plane(), a = k.piece('core', false), torso = a.hi.children.find(o => o.name === 'torso')!, was = torso.quaternion.clone(); torso.rotateX(1); k.free('core', false, a); const b = k.piece('core', false); expect(b.obj).toBe(a.obj); expect(torso.quaternion.angleTo(was)).toBeLessThan(1e-6); expect(k.piece('core', false).obj).not.toBe(a.obj); });
});
describe('wrecks', () => {
  for (const f of FATES) it(`${f}: falls, lands once and cleans up`, () => { for (let i = 0; i < 6; i++) { const W = world(), w = new Wreck(W.g, plan(f), ROSTER.camel, body(f === 'crash' ? 1.5 : 400, f === 'crash' ? 1 : 0), null, {}), r = fly(w); expect(w.done).toBe(true); expect(r.down).toBeGreaterThan(0); expect(r.t - r.down).toBeGreaterThan(20); expect(W.group.children.length).toBe(0); } });
  it('flying into the ground explodes once', () => { const W = world(), w = new Wreck(W.g, plan('crash'), ROSTER.camel, body(1.5, 1), null, {}); for (let i = 0; i < 30; i++) w.update(1 / 60, cam); expect(count(W.heard, 'boom')).toBe(1); });
  it('flying into the river splashes once and never burns', () => { const W = world({ water: true }), w = new Wreck(W.g, plan('crash'), ROSTER.camel, body(1.5, 1), null, {}); fly(w); expect(count(W.heard, 'splash')).toBe(1); expect(count(W.heard, 'boom')).toBe(0); });
  it('burns its full time on the ground even from great height', () => { const w = new Wreck(world().g, plan('tail'), ROSTER.camel, body(2200), null, {}), r = fly(w); expect(r.down).toBeGreaterThan(20); expect(r.t - r.down).toBeGreaterThan(20); });
  it('does not howl on after the crash', () => { for (let i = 0; i < 12; i++) { const W = world(), w = new Wreck(W.g, plan('pilot'), ROSTER.camel, body(150 + i * 40), null, {}); let t = 0, at = -1; while (!w.core.down && t < 60) { w.update(1 / 60, cam); t += 1 / 60; if (at < 0 && W.heard.includes('howl')) at = t; } if (at >= 0) expect(t - at).toBeGreaterThan(2.2); } });
  it('a shallow arrival bounces before it stops', () => { const b = body(3, .1), w = new Wreck(world().g, plan('torch'), ROSTER.camel, b, null, {}); let most = 0; for (let i = 0; i < 600; i++) { w.update(1 / 60, cam); most = Math.max(most, w.core.bounces); } expect(most).toBeGreaterThan(1); });
});
