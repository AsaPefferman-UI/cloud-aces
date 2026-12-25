// Where a hit lands, and what it breaks. Local axes: x right, y up, z back.
import { clamp, smooth } from '../util';
export const PARTS = ['engine', 'wingL', 'wingR', 'tail', 'guns'] as const;
export type Part = typeof PARTS[number]; export type Parts = Record<Part, number>;
export const PART_NAME: Record<Part, string> = { engine: 'Engine', wingL: 'Left wing', wingR: 'Right wing', tail: 'Tail', guns: 'Guns' };
/** hull damage each part takes before it is wrecked */
const TOUGH: Parts = { engine: 30, wingL: 34, wingR: 34, tail: 27, guns: 26 };
export const whole = (): Parts => ({ engine: 1, wingL: 1, wingR: 1, tail: 1, guns: 1 });
/** Pick the part from the point of closest approach and the direction the shot travels (both local). `r` is a 0..1 random number. */
export function zone(x: number, z: number, dz: number, r: number): Part {
  if (Math.abs(x) > .95) return x < 0 ? 'wingL' : 'wingR';
  if (dz < -.6) return r < .4 ? 'tail' : r < .68 ? 'guns' : 'engine'; // from behind
  if (dz > .6) return r < .62 ? 'engine' : r < .88 ? 'guns' : 'tail'; // head on
  return z < -.7 ? 'engine' : z > 1.3 ? 'tail' : r < .4 ? 'engine' : r < .75 ? 'guns' : 'tail';
}
export function wear(p: Parts, k: Part, through: number, soaked: number) { const was = p[k]; p[k] = clamp(was - (through + soaked * .1) / TOUGH[k], 0, 1); return was; }
export function mend(p: Parts, n: number) { for (const k of PARTS) p[k] = Math.min(1, p[k] + n); }
export const worst = (p: Parts) => Math.min(...PARTS.map(k => p[k]));
/** Engine power left. A sick engine cuts in and out. */
export function power(h: number, t: number) { const base = .3 + .7 * smooth(0, .75, h); return h < .45 && Math.sin(t * 7.3) + Math.sin(t * 11.9 + 1) > .5 + h * 2 ? base * .4 : base; }
/** Blackout: how fast vision closes (positive) or comes back, per second. */
export const strainRate = (g: number) => g > 3.9 ? (g - 3.9) / 2.4 * .42 : g < -1.7 ? (-1.7 - g) * .3 : -.45;
