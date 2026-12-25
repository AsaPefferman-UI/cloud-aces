import { describe, expect, it } from 'vitest'; import * as THREE from 'three/webgpu';
import { Body, type Controls } from '../src/sim/flight'; import { ROSTER, type PlaneId } from '../src/planes/roster'; import { power, strainRate, wear, whole, zone, mend, type Parts } from '../src/sim/damage';
const dt = 1 / 90, ids = Object.keys(ROSTER) as PlaneId[];
const mk = (id: PlaneId, hurt: Partial<Parts>, v = 60) => { const b = new Body(ROSTER[id]); b.place(new THREE.Vector3(0, 2500, 0), new THREE.Vector3(0, 0, -1), v); Object.assign(b.parts, hurt); return b; };
const ctl = (x: number, y: number, z: number): Controls => ({ aim: new THREE.Vector3(x, y, z).normalize(), throttle: 1, boost: false, roll: 0, yaw: 0 });
const run = (b: Body, c: Controls, s: number, f?: () => void) => { for (let i = 0; i < s / dt; i++) { b.step(c, dt); f?.(); } return b; };
const turn = (id: PlaneId, h: Partial<Parts>, c = ctl(1, 0, 0)) => { const b = mk(id, h); let t = 0, at = 20; run(b, c, 14, () => { t += dt; if (at === 20 && b.fwd.dot(c.aim) > .98) at = t; }); return at; };
describe('where hits land', () => {
  it('reads the wings from the side of the hit and the body from the direction', () => { expect(zone(-2, 0, 0, .5)).toBe('wingL'); expect(zone(2, 0, 0, .5)).toBe('wingR'); expect(zone(0, 0, -1, .1)).toBe('tail'); expect(zone(0, 0, 1, .1)).toBe('engine'); });
  it('wears and mends within 0..1', () => { const p = whole(); wear(p, 'tail', 500, 0); expect(p.tail).toBe(0); mend(p, 5); expect(p.tail).toBe(1); expect(p.engine).toBe(1); });
  it('keeps a wrecked engine turning over, and a whole one steady', () => { for (let t = 0; t < 20; t += .1) { expect(power(1, t)).toBe(1); expect(power(0, t)).toBeGreaterThan(.1); } });
});
describe.each(ids)('damaged %s', id => {
  it('is slower with a sick engine', () => { const c = ctl(0, .02, -1), a = run(mk(id, {}), c, 30).speed, b = run(mk(id, { engine: .1 }), c, 30).speed; expect(b).toBeLessThan(a * .85); expect(b).toBeGreaterThan(ROSTER[id].vs); });
  it('turns worse with a broken tail or broken wings', () => { const a = turn(id, {}); expect(turn(id, { tail: 0 })).toBeGreaterThan(a * 1.1); expect(turn(id, { wingL: 0, wingR: 0 })).toBeGreaterThan(a * 1.1); expect(turn(id, { tail: 0 })).toBeLessThan(14); });
  it('drops a damaged wing but stays flyable', () => { const b = mk(id, { wingR: 0 }), c = ctl(0, .02, -1); let lean = 0; run(b, c, 3, () => { lean += b.right.y * dt; }); expect(lean).toBeLessThan(-.02); run(b, c, 15); expect(b.up.y).toBeGreaterThan(.4); });
  it('can grey out a pilot in a sustained hard turn, never in cruise', () => { const go = (c: Controls, spin: boolean) => { const b = mk(id, {}, ROSTER[id].vmax * 1.1); let s = 0, m = 0; run(b, c, 8, () => { if (spin) c.aim.copy(b.right).multiplyScalar(Math.sign(b.right.y || 1) * .2).addScaledVector(b.up, 1).addScaledVector(b.fwd, .3).normalize(); s = Math.min(1, Math.max(0, s + strainRate(b.gload) * dt)); m = Math.max(m, s); }); return m; }; const hard = go(ctl(0, 1, -.3), true); console.log(id, 'peak strain', hard.toFixed(2)); expect(go(ctl(0, .02, -1), false)).toBeLessThan(.05); expect(hard).toBeGreaterThan(.25); });
});
