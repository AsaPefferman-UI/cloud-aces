import { describe, expect, it } from 'vitest';
import { GUNS } from '../src/planes/guns';
import { Rattle, closest, nearPlane, nearRound } from '../src/sim/feel';
import { rng } from '../src/util';
const M: [number, number, number][] = [[0, 0, 0]];
/** two seconds of holding the trigger: loudest and average camera pitch and travel */
const fire = (g: { rof: number; kick: number }, fps = 60) => { const r = new Rattle(), n = rng(5); let due = 0, peak = 0, sum = 0; for (let i = 0; i < fps * 2; i++) { while (due <= i / fps) { r.recoil(g.kick, n); due += 1 / g.rof; } r.update(1 / fps); const a = Math.hypot(r.p[0], r.p[1], r.p[2]); peak = Math.max(peak, a); sum += a * a; } return { peak, rms: Math.sqrt(sum / fps / 2), end: r }; };
describe('recoil', () => {
  const G = [GUNS.light(M), GUNS.mixed(M), GUNS.quad(M), GUNS.heavy(M), GUNS.auto(M), GUNS.cannon(M)], F = G.map(g => fire(g));
  it('shakes least for light guns and most for cannons', () => { console.log(G.map((g, i) => `${g.kind} peak ${(F[i].peak * 100).toFixed(1)} cm, rms ${(F[i].rms * 100).toFixed(1)} cm`).join('\n')); for (let i = 1; i < F.length; i++) expect(F[i].peak, G[i].kind).toBeGreaterThan(F[i - 1].peak); });
  it('settles soon after the last shot', () => { for (const f of F) { for (let i = 0; i < 40; i++) f.end.update(1 / 60); expect(Math.hypot(...f.end.p)).toBeLessThan(.005); } });
  it('feels the same at 30 and 120 frames a second', () => { const a = fire(GUNS.cannon(M), 30).peak, b = fire(GUNS.cannon(M), 120).peak; expect(Math.abs(a / b - 1)).toBeLessThan(.25); });
});
describe('near misses', () => {
  it('finds the closest point', () => { const c = closest(-50, 4, 0, 100, 0, 0); expect(c.t).toBeCloseTo(.5); expect(c.d).toBeCloseTo(4); });
  it('fades with distance', () => { expect(nearRound(1)).toBeGreaterThan(nearRound(6)); expect(nearRound(14)).toBe(0); expect(nearPlane(12, 120)).toBeGreaterThan(nearPlane(30, 120)); expect(nearPlane(50, 200)).toBe(0); });
  it('ignores wingmen in formation', () => { expect(nearPlane(12, 20)).toBe(0); });
});
