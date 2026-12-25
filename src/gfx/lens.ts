// Liquid on the camera lens: cloud water that beads and streaks outward in the slipstream, and engine oil from battle damage.
// Positions are in screen heights from the centre, x right and y up.
import { clamp, damp } from '../util';
export const MAX_DROPS = 420, DROP_STRIDE = 8;
interface Drop { x: number; y: number; tx: number; ty: number; r: number; hold: number; v: number; age: number; life: number; oil: boolean; s: number; seed: number; lag: number }
export class Lens {
  data = new Float32Array(MAX_DROPS * DROP_STRIDE); count = 0; aspect = 1.6; private drops: Drop[] = []; private acc = 0; private wet = 0;
  clear() { this.drops.length = 0; this.count = 0; this.acc = this.wet = 0; }
  private add(d: Partial<Drop>) {
    if (this.drops.length >= MAX_DROPS) return; const x = d.x ?? 0, y = d.y ?? 0;
    this.drops.push({ x, y, tx: x, ty: y, r: .008, hold: 0, v: 0, age: 0, life: 9, oil: false, s: 1, seed: Math.random(), lag: 5, ...d });
  }
  /** Oil hits the glass. `amount` is hit points lost; splats keep clear of the gunsight. */
  splash(amount: number, hull: boolean) {
    const oil = this.drops.reduce((n, d) => n + (d.oil ? 1 : 0), 0); if (oil > 110) return;
    const blobs = hull ? clamp(Math.ceil(amount / 9), 1, 4) : Math.random() < .3 ? 1 : 0, a0 = Math.random() * 6.283;
    for (let i = 0; i < blobs; i++) {
      const a = a0 + (Math.random() - .5) * 1.6, q = .24 + Math.random() * .3, x = Math.cos(a) * q * this.aspect * .8, y = Math.sin(a) * q, r = (hull ? .022 : .009) + Math.random() * (hull ? .035 : .01), life = 9 + Math.random() * 7;
      this.add({ x, y, r, oil: true, life, hold: .15 + Math.random() * .7, lag: .55 });
      for (let k = 0; k < (hull ? 9 : 3); k++) { const b = Math.random() * 6.283, w = r * (1 + Math.random() * 3.2); this.add({ x: x + Math.cos(b) * w, y: y + Math.sin(b) * w, r: .002 + Math.random() ** 3 * .009, oil: true, life: life * (.5 + Math.random() * .5), hold: Math.random() * 2.5, lag: .8 }); }
    }
  }
  /** cloud 0..1 around the camera; speed m/s; flow 1 looking ahead, 0 looking behind (drops then just run down). */
  update(dt: number, cloud: number, speed: number, flow: number) {
    const wind = clamp(speed / 65, .3, 1.8), A = this.aspect / 2; this.wet += (clamp(cloud * 2.2, 0, 1) - this.wet) * damp(this.wet < cloud ? 3 : .8, dt);
    this.acc += clamp(cloud * 2.2, 0, 1) * 70 * wind * dt;
    while (this.acc > 1) { this.acc--; const big = Math.random() < .3; this.add({ x: (Math.random() * 2 - 1) * A, y: Math.random() - .5, r: big ? .007 + Math.random() * .010 : .0018 + Math.random() ** 2 * .005, lag: 2.6, hold: big ? .1 + Math.random() * .7 : .6 + Math.random() * 3, life: 3 + Math.random() * 4 }); }
    const trail: Partial<Drop>[] = [];
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]; d.age += dt;
      if (d.age > d.hold) {
        const l = Math.hypot(d.x, d.y + .06) + .02, ux = d.x / l * flow, uy = (d.y + .06) / l * flow - (1 - flow) - .12, max = d.oil ? (.03 + d.r * 2.6) * wind : (.25 + l * 1.5) * wind * clamp(d.r / .007, .35, 1.6) * (flow * .75 + .25);
        d.v += (max - d.v) * damp(d.oil ? 1 : 3.2, dt); d.x += ux * d.v * dt; d.y += uy * d.v * dt;
        if (!d.oil) { d.r -= d.v * dt * .0035; if (d.r > .004 && Math.random() < d.v * dt * 9) trail.push({ x: d.tx, y: d.ty, r: .0013 + Math.random() * .0016, hold: 1.2 + Math.random() * 2, life: 2.5 }); }
      }
      const k = damp(d.lag, dt); d.tx += (d.x - d.tx) * k; d.ty += (d.y - d.ty) * k;
      if (d.oil) d.age += dt * this.wet * .8; // rain rinses the oil off
      d.s = clamp(d.age * (d.oil ? 14 : 18), 0, 1) * clamp((d.life - d.age) / (d.oil ? 3.5 : .8), 0, 1);
      if (d.age > d.life || d.r < .0012 || (Math.abs(d.tx) > A + .1) || Math.abs(d.ty) > .6) this.drops.splice(i, 1);
    }
    for (const t of trail) this.add(t);
    this.count = this.drops.length; this.drops.forEach((d, i) => this.data.set([d.x, d.y, d.tx, d.ty, d.r, d.s, d.oil ? 1 : 0, d.seed], i * DROP_STRIDE));
  }
}
