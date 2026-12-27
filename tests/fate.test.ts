import { describe, expect, it } from 'vitest';
import { FATES, decide, type Blow, type Fate } from '../src/sim/fate';
import { FALL, fall, fallSpeed } from '../src/sim/wreck';
import { chunkAt, cutsFor } from '../src/planes/breakup';
import { whole, type Part } from '../src/sim/damage';
import { rng } from '../src/util';
const many = (b: Partial<Blow>, n = 600) => { const r = rng(11), c = Object.fromEntries(FATES.map(f => [f, 0])) as Record<Fate, number>, plans = Array.from({ length: n }, () => decide({ how: 'guns', gun: 'mixed', parts: whole(), agl: 600, ...b }, r)); for (const p of plans) c[p.fate] += 1 / n; return { c, plans }; };
const hurt = (k: Part, v = .1) => ({ ...whole(), [k]: v });
describe('how a plane dies', () => {
  it.each([['engine', 'torch'], ['wingL', 'wing'], ['wingR', 'wing'], ['tail', 'tail'], ['guns', 'ammo']] as [Part, Fate][])('wrecked %s mostly ends in %s', (part, fate) => { const { c } = many({ parts: hurt(part), part }); expect(c[fate]).toBeGreaterThan(.6); expect(c[fate]).toBeLessThan(1.001); });
  it('explosives and shells blow it apart', () => { for (const b of [{ how: 'rocket' }, { how: 'mine' }, { gun: 'cannon' as const }]) expect(many({ ...b, gun: b.gun }).c.burst).toBeGreaterThan(.6); expect(many({}).c.burst).toBeLessThan(.1); });
  it('light rounds on a sound airframe get the pilot', () => expect(many({ gun: 'light' }).c.pilot).toBeGreaterThan(.7));
  it('ramming takes a wing', () => expect(many({ how: 'ram', gun: undefined, parts: hurt('wingL', .4), part: 'wingL' }).c.wing).toBeGreaterThan(.8));
  it('flying into the ground is always a crash', () => expect(many({ how: 'ground' }).c.crash).toBeCloseTo(1));
  it('the broken wing is the one that comes off, and it rolls that way', () => { for (const p of many({ parts: hurt('wingL', 0), part: 'wingL' }).plans) { expect(p.dir).toBe(-1); if (p.fate === 'wing') expect(p.off).toEqual([true, false]); } });
  it('height decides whether the tank goes in the air', () => { const share = (agl: number) => { const P = many({ parts: hurt('engine'), part: 'engine', agl }).plans.filter(p => p.fate === 'torch'); return P.filter(p => p.boomAt < Infinity).length / P.length; }; expect(share(80)).toBe(0); expect(share(1200)).toBeGreaterThan(share(300) + .2); });
  it('burns when the engine was wrecked, whatever broke', () => { const p = { ...hurt('wingR', 0), engine: .1 }; expect(many({ parts: p, part: 'wingR' }).plans.every(q => q.fire > .3)).toBe(true); });
  it('avoids showing the same thing twice', () => { const b = { parts: { ...whole(), engine: .3, tail: .3 } }; expect(many({ ...b, last: 'torch' }).c.torch).toBeLessThan(many(b).c.torch * .7); });
  it('a mixed fight shows every kind', () => { const r = rng(5), seen = new Set<Fate>(); for (let i = 0; i < 300; i++) seen.add(decide({ how: ['guns', 'guns', 'guns', 'rocket', 'ground'][i % 5], gun: 'mixed', agl: r() * 1500, parts: { engine: r(), wingL: r(), wingR: r(), tail: r(), guns: r() } }, r).fate); expect(seen.size).toBe(FATES.length); });
});
describe('falling pieces', () => {
  it('settle at their own speed', () => { for (const vt of Object.values(FALL)) { const v = { x: 70, y: 0, z: 0 }; for (let i = 0; i < 60 * 40; i++) fall(v, vt, 1 / 60); expect(-v.y).toBeGreaterThan(vt * .93); expect(-v.y).toBeLessThan(vt * 1.04); expect(Math.abs(v.x)).toBeLessThan(3); } });
  it('a torn wing falls far slower than the fuselage', () => expect(fallSpeed(['wingL', 'tipL']) * 3).toBeLessThan(fallSpeed(['core'])));
  it('cuts a plane in the right places', () => { const c = cutsFor(4.2, 3.85); expect(chunkAt(0, 0, 0, c)).toBe('core'); expect(chunkAt(-1.6, 1, 0, c)).toBe('wingL'); expect(chunkAt(4, 1, 0, c)).toBe('tipR'); expect(chunkAt(1, .1, 3.8, c)).toBe('tail'); expect(chunkAt(.8, -1.3, -.5, c)).toBe('core'); });
});
