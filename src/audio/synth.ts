// Pure sound synthesis: every function renders to plain arrays, so tests can measure the result without an AudioContext.
import { clamp, rng, smooth } from '../util';
import takes from './guns.json';
const TAU = Math.PI * 2;
export type GunSound = 'gun_light' | 'gun_quad' | 'gun_mixed' | 'gun_heavy' | 'gun_cannon' | 'gun_auto' | 'gun_turret';
/** Guns are real recordings (public/sounds, built by tools/guns.py). dur: seconds per take, level: loudness. */
export const GUNS: Record<GunSound, { takes: number; dur: number; level: number }> = {
  gun_light: { ...takes.gun_light, level: 0.52 }, gun_quad: { ...takes.gun_quad, level: 0.52 }, gun_mixed: { ...takes.gun_mixed, level: 0.7 }, gun_heavy: { ...takes.gun_heavy, level: 1.35 },
  gun_cannon: { ...takes.gun_cannon, level: 1.7 }, gun_auto: { ...takes.gun_auto, level: 1.6 }, gun_turret: { ...takes.gun_turret, level: 0.42 },
};
/** Biquad (RBJ). With `loop`, runs once round first so the end flows into the start. */
export function filter(x: Float32Array, sr: number, type: 'lp' | 'hp' | 'bp', f: number, q = .7, loop = false) {
  const w = TAU * Math.min(f, sr * .45) / sr, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al, b = type === 'lp' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : type === 'hp' ? [(1 + c) / 2, -1 - c, (1 + c) / 2] : [al, 0, -al], y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let pass = loop ? 0 : 1; pass < 2; pass++) for (let i = 0; i < x.length; i++) { const v = (b[0] * x[i] + b[1] * x1 + b[2] * x2 + 2 * c * y1 - (1 - al) * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}
export const white = (n: number, r: () => number) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = r() * 2 - 1; return o; };
export const toPeak = (o: Float32Array, peak: number) => { let m = 1e-9; for (const v of o) m = Math.max(m, Math.abs(v)); for (let i = 0; i < o.length; i++) o[i] *= peak / m; return o; };
export type EngineId = 'camel' | 'se5a' | 'spad' | 'dr1' | 'albatros' | 'd7' | 'bristol';
/** `rpm` is at full throttle. uneven: cylinder-to-cylinder timing and loudness scatter. body: exhaust note and its decay. rasp: noise in each pulse. mech: valve gear and gears. swirl: once-per-turn beat of a spinning rotary. pair: loud/soft bank difference of a V engine. */
interface Motor { cyl: number; rpm: number; uneven: number; body: [number, number]; rasp: [cutoff: number, gain: number]; mech: [freq: number, gain: number]; swirl: number; pair: number; tone: number }
export const MOTORS: Record<EngineId, Motor> = {
  camel: { cyl: 9, rpm: 1250, uneven: .22, body: [105, .0065], rasp: [1300, 1.4], mech: [1500, .10], swirl: .35, pair: 0, tone: 1700 },
  dr1: { cyl: 9, rpm: 1460, uneven: .12, body: [170, .0040], rasp: [2600, 1], mech: [2900, .17], swirl: .22, pair: 0, tone: 3600 },
  se5a: { cyl: 8, rpm: 2000, uneven: .08, body: [150, .0050], rasp: [1700, 1.0], mech: [2300, .12], swirl: 0, pair: .10, tone: 2100 },
  spad: { cyl: 8, rpm: 2280, uneven: .30, body: [140, .0050], rasp: [2200, 1.9], mech: [1800, .16], swirl: 0, pair: .28, tone: 2700 },
  albatros: { cyl: 6, rpm: 1400, uneven: .16, body: [78, .0100], rasp: [1000, 1.5], mech: [1250, .12], swirl: 0, pair: 0, tone: 1400 },
  d7: { cyl: 6, rpm: 1640, uneven: .05, body: [98, .0085], rasp: [1500, .7], mech: [2000, .05], swirl: 0, pair: 0, tone: 1900 },
  bristol: { cyl: 12, rpm: 2000, uneven: .06, body: [205, .0045], rasp: [1900, .8], mech: [3300, .10], swirl: 0, pair: .06, tone: 2600 },
};
/** exhaust pulses per second at full throttle (four-stroke: every cylinder fires once in two turns) */
export const firing = (id: EngineId) => MOTORS[id].cyl * MOTORS[id].rpm / 120;
/** A seamless loop of whole engine cycles, about a second long. */
export function renderEngine(id: EngineId, sr: number, seconds = 1) {
  const m = MOTORS[id], r = rng(id.length * 7919 + m.rpm), cyc = 120 / m.rpm, cycles = Math.max(2, Math.round(seconds / cyc)), n = Math.round(cycles * cyc * sr), per = n / cycles, step = per / m.cyl, o = new Float32Array(n), rasp = filter(white(n, r), sr, 'lp', m.rasp[0], .8, true);
  const amp: number[] = [], off: number[] = []; for (let c = 0; c < m.cyl; c++) { amp.push(1 + (r() - .5) * 2 * m.uneven + (c % 2 ? -m.pair : m.pair)); off.push((r() - .5) * m.uneven * .55 + (c % 2 ? m.pair * .3 : 0)); }
  const [bf, tau] = m.body, len = Math.min(n, Math.ceil(tau * 7 * sr)), rk = m.rasp[1] * Math.sqrt(9000 / m.rasp[0]) * .55;
  for (let k = 0; k < cycles; k++) for (let c = 0; c < m.cyl; c++) {
    const a = amp[c] * (1 + (r() - .5) * m.uneven * .7), s0 = Math.round((k * m.cyl + c + off[c] + (r() - .5) * m.uneven * .12) * step), f = bf * (1 + (r() - .5) * m.uneven * .3);
    for (let i = 0; i < len; i++) { const t = i / sr, j = ((s0 + i) % n + n) % n; o[j] += a * Math.min(1, t / .0004) * (Math.sin(TAU * f * t) * Math.exp(-t / tau) + rasp[j] * rk * Math.exp(-t / (tau * .55))); }
  }
  const mech = filter(white(n, r), sr, 'bp', m.mech[0], 1.6, true), ticks = m.cyl; // valve gear chatters once per cylinder
  for (let i = 0; i < n; i++) { const cy = i / per, tick = (cy * ticks) % 1, sw = 1 + m.swirl * Math.sin(TAU * cy * 2) + m.swirl * .4 * Math.sin(TAU * cy * 4 + 1); o[i] = (o[i] + mech[i] * m.mech[1] * 5 * (.45 + Math.exp(-tick * 7))) * sw; }
  let y = filter(filter(o, sr, 'lp', m.tone, .7, true), sr, 'hp', 32, .7, true); let e = 0; for (const v of y) e += v * v; const k = .30 / Math.sqrt(e / n); y = y.map(v => Math.tanh(v * k * 1.25) / 1.25); return y;
}
/** Playback rate for throttle and speed; a failing engine slows until it barely turns. */
export const engineRate = (throttle: number, speed: number, boost: boolean, health: number) => (.62 + .30 * throttle + clamp(speed, 0, 140) * .0009 + (boost ? .09 : 0)) * (.28 + .72 * smooth(0, .42, health));
/** Chance per second that an ailing engine drops a beat: none when healthy, constant coughing when nearly dead. */
export const misfires = (health: number) => 15 * clamp((.5 - health) / .5, 0, 1) ** 1.3;
interface V3 { x: number; y: number; z: number }
export function doppler(pos: V3, vel: V3, ear: V3, earVel: V3, c = 340) { const x = ear.x - pos.x, y = ear.y - pos.y, z = ear.z - pos.z, d = Math.hypot(x, y, z) || 1, src = (vel.x * x + vel.y * y + vel.z * z) / d, lis = (earVel.x * x + earVel.y * y + earVel.z * z) / d; return clamp((c - lis) / Math.max(60, c - src), .6, 1.7); }
/** Shared pool of one-shot voices. When full, the quietest one gives way to anything louder. */
export class VoicePool<T> {
  list: { level: number; end: number; v: T }[] = []; constructor(public max: number) {}
  /** null: too quiet to play. Otherwise the voice to cut off, if any. */
  admit(level: number, t: number, dur: number, v: T): { cut: T | null } | null {
    this.list = this.list.filter(q => q.end > t); let cut: T | null = null;
    if (this.list.length >= this.max) { let k = 0; this.list.forEach((q, i) => { if (q.level < this.list[k].level) k = i; }); if (this.list[k].level >= level) return null; cut = this.list[k].v; this.list.splice(k, 1); }
    this.list.push({ level, end: t + dur, v }); return { cut };
  }
}
/** Spaces out sounds that share a key. Guns queue for a few milliseconds instead of being dropped; everything else drops repeats. */
export class Pacer {
  private next = new Map<string, number>();
  at(key: string, t: number, gap: number, wait: number): number | null { const n = this.next.get(key) ?? -9, at = Math.max(t, n); if (at - t > wait) return null; this.next.set(key, at + gap); return at; }
}
