// @ts-expect-error the project does not install Node's types
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GUNS, MOTORS, Pacer, VoicePool, doppler, engineRate, firing, misfires, renderEngine, type EngineId, type GunSound } from '../src/audio/synth';
import { FX, renderFx, type FxName } from '../src/audio/foley';
const SR = 44100;
/** power spectrum, zero-padded or cut to N */
function spectrum(x: Float32Array, N = 65536) { const a = new Float64Array(N), b = new Float64Array(N); for (let i = 0; i < Math.min(N, x.length); i++) a[i] = x[i]; for (let i = 1, j = 0; i < N; i++) { let k = N >> 1; for (; j & k; k >>= 1) j ^= k; j ^= k; if (i < j) { [a[i], a[j]] = [a[j], a[i]]; } } for (let L = 2; L <= N; L <<= 1) { const h = L / 2, w = -2 * Math.PI / L; for (let k = 0; k < h; k++) { const c = Math.cos(w * k), s = Math.sin(w * k); for (let i = k; i < N; i += L) { const p = a[i + h] * c - b[i + h] * s, q = a[i + h] * s + b[i + h] * c; a[i + h] = a[i] - p; b[i + h] = b[i] - q; a[i] += p; b[i] += q; } } } return Array.from({ length: N / 2 }, (_, i) => a[i] ** 2 + b[i] ** 2); }
const centroid = (P: number[]) => { let e = 0, m = 0; P.forEach((v, i) => { e += v; m += v * i; }); return m / e * SR / (P.length * 2); };
const at = (P: number[], f: number) => { const k = f * P.length * 2 / SR; let m = 0; for (let i = Math.floor(k * .985); i <= Math.ceil(k * 1.015); i++) m = Math.max(m, P[i]); return m; };
const sane = (x: Float32Array) => { let p = 0; for (const v of x) { if (!Number.isFinite(v)) return NaN; p = Math.max(p, Math.abs(v)); } return p; };
const len = (x: Float32Array) => { let e = 0, s = 0; for (const v of x) e += v * v; for (let i = 0; i < x.length; i++) if ((s += x[i] ** 2) > e * .9) return i / SR * 1000; return 0; };
/** a take from the recording the game plays */
const take = (k: GunSound, i = 0) => { const b = readFileSync(`public/sounds/${k}.wav`), at = b.indexOf('data') + 8, n = Math.floor((b.length - at) / 2 / GUNS[k].takes); return Float32Array.from({ length: n }, (_, j: number) => b.readInt16LE(at + (i * n + j) * 2) / 32768); };
describe('guns', () => {
  it('have clean takes of the promised length', () => { for (const k of Object.keys(GUNS) as GunSound[]) for (let i = 0; i < GUNS[k].takes; i++) { const x = take(k, i); expect(x.length / SR, k).toBeCloseTo(GUNS[k].dur, 2); expect(sane(x), k).toBeGreaterThan(.5); expect(Math.abs(x[x.length - 1]), k).toBeLessThan(.01); let m = 0; for (const v of x) m += v; expect(Math.abs(m / x.length), k).toBeLessThan(.02); } });
  const ks = Object.keys(GUNS) as GunSound[], R = ks.map(k => { const x = take(k); return { k, x, c: centroid(spectrum(x)), ms: len(x) }; });
  it('are clean', () => { for (const { k, x } of R) { expect(sane(x), k).toBeLessThan(1); expect(sane(x), k).toBeGreaterThan(.5); expect(Math.abs(x[x.length - 1])).toBeLessThan(.01); } });
  it('all differ in brightness or length', () => { console.log(R.map(r => `${r.k} centroid ${r.c.toFixed(0)} Hz, 90% energy ${r.ms.toFixed(0)} ms`).join('\n')); for (const a of R) for (const b of R) if (a.k < b.k) expect(Math.max(Math.abs(Math.log2(a.c / b.c)), Math.abs(Math.log2(a.ms / b.ms))), a.k + ' ' + b.k).toBeGreaterThan(.35); });
});
describe('hits and near misses', () => {
  const ks = Object.keys(FX) as FxName[], R = ks.map(k => { const x = renderFx(k, SR); return { k, x, c: centroid(spectrum(x)), ms: len(x) }; });
  it('are clean in every take', () => { for (const k of ks) for (let s = 1; s <= FX[k].takes; s++) { const x = renderFx(k, SR, s); expect(sane(x), k).toBeLessThan(1); expect(sane(x), k).toBeGreaterThan(.5); expect(Math.abs(x[x.length - 1]), k).toBeLessThan(.01); } });
  it('all differ', () => { console.log(R.map(r => `${r.k} centroid ${r.c.toFixed(0)} Hz, 90% energy ${r.ms.toFixed(0)} ms`).join('\n')); for (const a of R) for (const b of R) if (a.k < b.k) expect(Math.max(Math.abs(Math.log2(a.c / b.c)), Math.abs(Math.log2(a.ms / b.ms))), a.k + ' ' + b.k).toBeGreaterThan(.3); });
});
describe('engines', () => {
  const ks = Object.keys(MOTORS) as EngineId[], R = ks.map(k => { const x = renderEngine(k, SR), P = spectrum(x); return { k, x, P, c: centroid(P), f: firing(k) }; });
  it('are clean and loop without a click', () => { for (const { k, x } of R) { expect(sane(x), k).toBeLessThan(1); let m = 0; for (let i = 1; i < x.length; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1])); expect(Math.abs(x[0] - x[x.length - 1]), k).toBeLessThanOrEqual(m); } });
  it('beat at their firing rate', () => { for (const { k, P, f } of R) { const loud = Math.max(at(P, f), at(P, f * 2)); expect(loud, k).toBeGreaterThan(10 * at(P, f * 1.31)); } });
  it('all differ in rate or timbre', () => { console.log(R.map(r => `${r.k} fires ${r.f.toFixed(0)}/s, centroid ${r.c.toFixed(0)} Hz`).join('\n')); for (const a of R) for (const b of R) if (a.k < b.k) expect(Math.abs(Math.log2(a.f / b.f)) + Math.abs(Math.log2(a.c / b.c)), a.k + ' ' + b.k).toBeGreaterThan(.3); });
  it('slow down and misfire when hurt', () => { expect(engineRate(1, 60, false, 0)).toBeLessThan(engineRate(1, 60, false, 1) * .35); expect(misfires(.6)).toBe(0); expect(misfires(0)).toBeGreaterThan(misfires(.3)); expect(misfires(.3)).toBeGreaterThan(0); });
  it('rise in pitch when closing', () => { const o = { x: 0, y: 0, z: 0 }, p = { x: 100, y: 0, z: 0 }; expect(doppler(p, { x: -80, y: 0, z: 0 }, o, o)).toBeGreaterThan(1.2); expect(doppler(p, { x: 80, y: 0, z: 0 }, o, o)).toBeLessThan(.9); expect(doppler(p, { x: 80, y: 0, z: 0 }, o, { x: 80, y: 0, z: 0 })).toBeCloseTo(1); });
});
describe('mixing', () => {
  it.each([26, 36, 19, 4.5, .9, 4, 14])('plays every shot at %f a second, 60 fps', rate => { const own = new Pacer(), far = new Pacer(); let n = 0, m = 0, sent = 0, due = 0; for (let f = 0; f < 600; f++) { const t = f / 60; while (due <= t) { sent++; if (own.at('g', t, .012, .05) !== null) n++; for (let i = 0; i < 2; i++) if (far.at('g', t, .012, .05) !== null) m++; due += 1 / rate; } } expect(n).toBe(sent); expect(m).toBe(sent * 2); });
  it('lets loud voices replace quiet ones, never the reverse', () => { const p = new VoicePool<number>(3); p.admit(1, 0, 1, 1); p.admit(.2, 0, 1, 2); p.admit(.5, 0, 1, 3); expect(p.admit(.1, 0, 1, 4)).toBeNull(); expect(p.admit(.9, 0, 1, 5)).toEqual({ cut: 2 }); expect(p.admit(.1, 2, 1, 6)).toEqual({ cut: null }); });
});
