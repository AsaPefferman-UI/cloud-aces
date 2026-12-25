// What the camera feels: recoil, hits, and things going past.
import { clamp, smooth } from '../util';
/** Damped springs that the camera hangs on. Axes: right, up, back (metres), pitch, roll (radians). */
export class Rattle {
  p = [0, 0, 0, 0, 0]; v = [0, 0, 0, 0, 0];
  /** k = 1 is a 37 mm cannon going off */
  recoil(k: number, r = Math.random) { const v = this.v; v[0] += (r() - .5) * 14 * k; v[1] += (r() - .3) * 12 * k; v[2] += 24 * k; v[3] += .95 * k; v[4] += (r() - .5) * 1.1 * k; }
  /** a shove from outside, along x (right) and y (up) */
  shove(x: number, y: number, k: number) { const v = this.v; v[0] += x * 16 * k; v[1] += y * 16 * k; v[3] += y * .5 * k; v[4] -= x * .9 * k; }
  update(dt: number) { const W = 40, Z = .32, n = Math.max(1, Math.ceil(dt * 240)), h = dt / n; for (let s = 0; s < n; s++) for (let i = 0; i < 5; i++) { this.v[i] += (-W * W * this.p[i] - 2 * Z * W * this.v[i]) * h; this.p[i] += this.v[i] * h; } for (let i = 0; i < 5; i++) { const m = i < 3 ? .7 : .035; this.p[i] = clamp(this.p[i], -m, m); } }
  clear() { this.p.fill(0); this.v.fill(0); }
}
export const NEAR_ROUND = 14, NEAR_PLANE = 45;
/** How hard a round is felt going past: 1 when it nearly touches, 0 at NEAR_ROUND metres. */
export const nearRound = (d: number) => clamp(1 - d / NEAR_ROUND, 0, 1);
/** How hard an aircraft is felt: needs to be close and going past quickly, so wingmen in formation do nothing. */
export const nearPlane = (d: number, closing: number) => smooth(NEAR_PLANE, 9, d) * clamp((closing - 35) / 90, 0, 1);
/** Seconds until two things are closest, and how close they get, from relative position and velocity. */
export function closest(rx: number, ry: number, rz: number, vx: number, vy: number, vz: number) { const v2 = vx * vx + vy * vy + vz * vz || 1e-9, t = -(rx * vx + ry * vy + rz * vz) / v2; return { t, d: Math.hypot(rx + vx * t, ry + vy * t, rz + vz * t) }; }
