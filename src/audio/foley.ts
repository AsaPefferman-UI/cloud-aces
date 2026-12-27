// Layered effects: rounds going past, and rounds striking the aircraft. Pure functions, like synth.ts.
import { rng } from '../util';
import { filter, toPeak, white } from './synth';
const TAU = Math.PI * 2, smoothEnd = (t: number, a: number, b: number) => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
/** Band-pass whose centre moves over time (state-variable filter). */
function sweep(x: Float32Array, sr: number, f: (t: number) => number, q: number) {
  const y = new Float32Array(x.length), k = 1 / q; let a = 0, b = 0;
  for (let i = 0; i < x.length; i++) { const g = Math.tan(Math.PI * Math.min(f(i / sr), sr * .45) / sr), h = 1 / (1 + g * (g + k)), v = h * (a + g * (x[i] - b)), l = b + g * v; a = 2 * v - a; b = 2 * l - b; y[i] = v * k; } return y;
}
/** Struck object: a handful of decaying modes. */
const modes = (o: Float32Array, sr: number, at: number, list: [f: number, tau: number, gain: number][], k = 1) => { const s = Math.round(at * sr); for (const [f, tau, g] of list) for (let i = s; i < Math.min(o.length, s + tau * 7 * sr); i++) { const t = (i - s) / sr; o[i] += Math.sin(TAU * f * t) * g * k * Math.min(1, t / .0004) * Math.exp(-t / tau); } };
/** Shreds and splinters: scattered tiny clicks, thinning out over time. */
const grains = (o: Float32Array, sr: number, r: () => number, count: number, from: number, spread: number, f: number, gain: number) => { const n = filter(white(o.length, r), sr, 'bp', f, 1.2); for (let c = 0; c < count; c++) { const u = r(), s = Math.round((from + u * u * spread) * sr), tau = .0015 + r() * .004, g = gain * (1 - u * .7) * (.4 + r()); for (let i = s; i < Math.min(o.length, s + tau * 6 * sr); i++) o[i] += n[i] * g * Math.exp(-(i - s) / sr / tau); } };
interface Fx { dur: number; level: number; takes: number; gap: number; render: (sr: number, r: () => number, n: number) => Float32Array }
export type FxName = 'whizz' | 'whizz_shell' | 'pass' | 'ricochet' | 'hit_canvas' | 'hit_wood' | 'hit_metal' | 'hit_shell' | 'crack' | 'ignite' | 'pops' | 'howl' | 'crunch' | 'splash';
/** gap: shortest time between two of the same, in seconds */
export const FX: Record<FxName, Fx> = {
  /** machine-gun round: supersonic snap, then the air tearing shut behind it */
  whizz: { dur: .3, level: .8, takes: 6, gap: .035, render: (sr, r, n) => {
    const w = white(n, r), top = 5200 + r() * 1800, end = 900 + r() * 500, fall = .045 + r() * .03, tear = sweep(w, sr, t => end + (top - end) * Math.exp(-t / fall), 3.2), hum = 1500 + r() * 900, flut = 55 + r() * 50, o = new Float32Array(n); let ph = 0;
    for (let i = 0; i < n; i++) { const t = i / sr; ph += TAU * (hum * .45 + hum * .55 * Math.exp(-t / .06)) / sr; o[i] = w[i] * 1.5 * Math.exp(-t / .0007) + tear[i] * 1.5 * Math.min(1, t / .006) * Math.exp(-t / .055) + Math.sin(ph) * .12 * (1 + .7 * Math.sin(TAU * flut * t)) * Math.min(1, t / .008) * Math.exp(-t / .05); } return o; } },
  /** cannon shell: slower, fatter, with a low moan */
  whizz_shell: { dur: .65, level: 1, takes: 4, gap: .06, render: (sr, r, n) => {
    const w = white(n, r), top = 2100 + r() * 500, tear = sweep(w, sr, t => 210 + top * Math.exp(-t / .09), 1.7), o = new Float32Array(n), base = 150 + r() * 40; let ph = 0;
    for (let i = 0; i < n; i++) { const t = i / sr; ph += TAU * base * (1 + 1.3 * Math.exp(-t / .1)) / sr; o[i] = w[i] * 1.1 * Math.exp(-t / .0015) + tear[i] * 1.6 * Math.min(1, t / .012) * Math.exp(-t / .13) + Math.sin(ph) * .55 * Math.min(1, t / .015) * Math.exp(-t / .14); } return o; } },
  /** an aircraft tearing past: swells, peaks at .16 s, drops away lower */
  pass: { dur: 1.1, level: 1, takes: 3, gap: .15, render: (sr, r, n) => {
    const hi = sweep(white(n, r), sr, t => t < .16 ? 1500 : 480 + 1020 * Math.exp(-(t - .16) / .12), 1), lo = filter(white(n, r), sr, 'bp', 130, 1), o = new Float32Array(n), beat = 21 + r() * 6;
    for (let i = 0; i < n; i++) { const t = i / sr - .16, e = t < 0 ? Math.exp(t / .05) : Math.exp(-t / .2); o[i] = (hi[i] * 1.1 + lo[i] * 2.6 * (1 + .5 * Math.sin(TAU * beat * t))) * e; } return o; } },
  /** glancing round spinning away */
  ricochet: { dur: .55, level: .5, takes: 4, gap: .16, render: (sr, r, n) => {
    const o = new Float32Array(n), f0 = 2500 + r() * 1100, end = .42 + r() * .15, wob = 28 + r() * 22; let ph = 0; for (let i = 0; i < n; i++) { const t = i / sr, f = f0 * (end + (1 - end) * Math.exp(-t / .2)) * (1 + .02 * Math.sin(TAU * wob * t)); ph += TAU * f / sr; o[i] = (Math.sin(ph) + .35 * Math.sin(ph * 2.01)) * Math.min(1, t / .002) * Math.exp(-t / .13); } modes(o, sr, 0, [[1730, .01, .8], [4100, .006, .6]]); return o; } },
  /** doped fabric: a flat slap and a short rip */
  hit_canvas: { dur: .22, level: .95, takes: 5, gap: .03, render: (sr, r, n) => {
    const o = new Float32Array(n), v = .85 + r() * .3, slap = filter(white(n, r), sr, 'lp', 1300 * v), w = white(n, r); let ph = 0; for (let i = 0; i < n; i++) { const t = i / sr; ph += TAU * (85 + 130 * Math.exp(-t / .012)) * v / sr; o[i] = Math.tanh(1.6 * (w[i] * .7 * Math.exp(-t / .0008) + slap[i] * 2 * Math.exp(-t / .013) + Math.sin(ph) * .9 * Math.exp(-t / .024))); } grains(o, sr, r, 16, .006, .11, 3100 * v, 1.1); return o; } },
  /** spar or frame: a dry knock and splinters */
  hit_wood: { dur: .24, level: .95, takes: 5, gap: .03, render: (sr, r, n) => {
    const o = new Float32Array(n), v = .85 + r() * .3, w = white(n, r); for (let i = 0; i < n; i++) o[i] = w[i] * 1.1 * Math.exp(-i / sr / .0013); modes(o, sr, 0, [[148, .022, .9], [395 * v, .02, .8], [760 * v, .013, .65], [1420 * v, .008, .5], [2350 * v, .005, .35]]); grains(o, sr, r, 9, .008, .13, 1900 * v, 1.2); return o; } },
  /** engine, gun or plate: a hard clang */
  hit_metal: { dur: .4, level: .9, takes: 5, gap: .03, render: (sr, r, n) => {
    const o = new Float32Array(n), v = .8 + r() * .4, w = filter(white(n, r), sr, 'hp', 1500); for (let i = 0; i < n; i++) o[i] = w[i] * 1.5 * Math.exp(-i / sr / .002); modes(o, sr, 0, [[205, .018, .8], [870 * v, .05, .5], [1493 * v, .07, .5], [2417 * v, .055, .4], [3671 * v, .035, .3], [5230 * v, .02, .2]]); return o; } },
  /** cannon shell: a deep blow through the airframe, then debris */
  hit_shell: { dur: .8, level: 1.2, takes: 3, gap: .06, render: (sr, r, n) => {
    const o = new Float32Array(n), body = filter(white(n, r), sr, 'lp', 850), w = white(n, r); let ph = 0; for (let i = 0; i < n; i++) { const t = i / sr; ph += TAU * (36 + 95 * Math.exp(-t / .03)) / sr; o[i] = Math.tanh(2.2 * (w[i] * .9 * Math.exp(-t / .0016) + body[i] * 2 * Math.exp(-t / .07) + Math.sin(ph) * 1.2 * Math.exp(-t / .12))); } modes(o, sr, .004, [[330, .05, .25], [905, .04, .2], [1710, .03, .14]]); grains(o, sr, r, 26, .03, .5, 1700, 1); return o; } },
  /** a main spar letting go: one hard snap, then the rest of the timber following */
  crack: { dur: .8, level: 1.3, takes: 4, gap: .05, render: (sr, r, n) => {
    const o = new Float32Array(n), w = white(n, r), v = .85 + r() * .3; for (let i = 0; i < n; i++) o[i] = w[i] * 1.3 * Math.exp(-i / sr / .0016); for (const [at, k] of [[0, 1], [.055 + r() * .03, .75], [.15 + r() * .05, .6]]) modes(o, sr, at, [[210 * v, .05, 1], [480 * v, .03, .8], [1150 * v, .014, .6], [2300 * v, .006, .5]], k); grains(o, sr, r, 60, .02, .6, 1700, 3.2); return o; } },
  /** fuel catching: a soft heavy whoomp that keeps roaring */
  ignite: { dur: 2.2, level: 1.2, takes: 3, gap: .1, render: (sr, r, n) => {
    const air = sweep(white(n, r), sr, t => 170 + 620 * Math.min(1, t / .16) * Math.exp(-t / .55), .8), low = filter(white(n, r), sr, 'lp', 110), o = new Float32Array(n), fl = 7 + r() * 4; for (let i = 0; i < n; i++) { const t = i / sr, e = Math.min(1, t / .09) * Math.exp(-t / .62); o[i] = (air[i] * 1.6 + low[i] * 3) * e * (1 + .35 * Math.sin(TAU * fl * t) * Math.min(1, t / .3)); } return o; } },
  /** rounds going off in the fire */
  pops: { dur: .5, level: 1, takes: 6, gap: .03, render: (sr, r, n) => {
    const o = new Float32Array(n), w = white(n, r), body = filter(white(n, r), sr, 'bp', 700, .8); let at = 0; for (let c = 0; c < 4 && at < .36; c++) { const s = Math.round(at * sr), k = .5 + r() * .5; for (let i = s; i < n; i++) { const t = (i - s) / sr; if (t > .12) break; o[i] += (w[i] * .9 * Math.exp(-t / .0012) + body[i] * 2.4 * Math.exp(-t / .014)) * k; } at += .03 + r() * .11; } return o; } },
  /** a plane coming down with nobody to throttle back: wires and engine climbing to a scream */
  howl: { dur: 3.4, level: .9, takes: 3, gap: .5, render: (sr, r, n) => {
    const o = new Float32Array(n), wind = sweep(white(n, r), sr, t => 420 + 260 * t, 5), f0 = 86 + r() * 18; let a = 0, b = 0; for (let i = 0; i < n; i++) { const t = i / sr, f = f0 * (1 + .34 * t), e = Math.min(1, t / .7) * (1 - smoothEnd(t, 2.7, 3.4)); a += TAU * f / sr; b += TAU * f * 5.02 / sr; let v = 0; for (let h = 1; h < 9; h++) v += Math.sin(a * h) / h ** .8; o[i] = e * (v * .32 + Math.sin(b + Math.sin(a * .5) * .8) * .2 + wind[i] * .9) * (1 + .12 * Math.sin(TAU * 13 * t)); } return o; } },
  /** an airframe folding up against the ground */
  crunch: { dur: 1.4, level: 1.3, takes: 4, gap: .08, render: (sr, r, n) => {
    const o = new Float32Array(n), thud = filter(white(n, r), sr, 'lp', 160), mid = filter(white(n, r), sr, 'bp', 520, .7); for (let i = 0; i < n; i++) { const t = i / sr; o[i] = thud[i] * 5 * Math.exp(-t / .12) + mid[i] * 1.5 * Math.exp(-t / .2) * (1 + .8 * Math.sin(TAU * 19 * t)); } for (let c = 0; c < 7; c++) modes(o, sr, r() * .55, [[180 + r() * 260, .04, .8], [700 + r() * 900, .02, .5]], .5 + r() * .5); grains(o, sr, r, 90, .01, 1.1, 2100, 2.4); return o; } },
  /** hitting the river */
  splash: { dur: 2, level: 1.2, takes: 3, gap: .08, render: (sr, r, n) => {
    const o = new Float32Array(n), slap = filter(white(n, r), sr, 'lp', 420), spray = sweep(white(n, r), sr, t => 1300 + 1900 * Math.min(1, t / .3), .7); for (let i = 0; i < n; i++) { const t = i / sr; o[i] = slap[i] * 3.4 * Math.exp(-t / .07) + spray[i] * 1.1 * Math.min(1, t / .05) * Math.exp(-Math.max(0, t - .12) / .42); } return o; } },
};
export function renderFx(k: FxName, sr: number, seed = 1) { const f = FX[k], n = Math.ceil(f.dur * sr), o = f.render(sr, rng(seed * 389 + k.length * 53), n), e = Math.ceil(.02 * sr); for (let i = 0; i < e; i++) o[n - 1 - i] *= i / e; return toPeak(o, .92); }
