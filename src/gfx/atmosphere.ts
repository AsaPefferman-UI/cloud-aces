// Single-scattering atmosphere baked to a sun-relative sky lookup on the CPU.
import { clamp } from '../util';
type V3 = [number, number, number];
const RG = 6360e3, RT = 6460e3;
const BR: V3 = [5.802e-6, 13.558e-6, 33.1e-6], BO: V3 = [0.65e-6, 1.881e-6, 0.085e-6];
export interface Weather { mie: number; sunE: number; }

function hit(r: number, mu: number, R: number) { const d = r * r * (mu * mu - 1) + R * R; return d < 0 ? -1 : -r * mu + Math.sqrt(d); }
function depthTo(r: number, mu: number, mie: number, out: V3) {
  const L = hit(r, mu, RT), N = 14; let a = 0, m = 0, o = 0, prev = 0;
  for (let i = 0; i < N; i++) {
    const x = (i + 1) / N, t = L * x * x, dt = t - prev, tm = (t + prev) / 2; prev = t;
    const h = Math.max(0, Math.sqrt(r * r + tm * tm + 2 * r * mu * tm) - RG);
    a += Math.exp(-h / 8000) * dt; m += Math.exp(-h / 1200) * dt; o += Math.max(0, 1 - Math.abs(h - 25000) / 15000) * dt;
  }
  for (let k = 0; k < 3; k++) out[k] = BR[k] * a + mie * 1.11 * m + BO[k] * o;
}
export function sunTransmittance(elevSin: number, h: number, mie: number): V3 {
  const o: V3 = [0, 0, 0]; depthTo(RG + h, elevSin, mie, o); return o.map(v => Math.exp(-v)) as V3;
}
export class Atmosphere {
  readonly w = 128; readonly h = 96; readonly data = new Float32Array(128 * 96 * 4);
  sunCol: V3; ambTop: V3; ambBot: V3;
  constructor(sunY: number, public weather: Weather) {
    const { mie, sunE } = weather; const E0: V3 = [sunE, sunE * 0.985, sunE * 0.95];
    const sunH = Math.sqrt(1 - sunY * sunY);
    // sun transmittance table by height and angle, used in the inner loop
    const TH = 24, TM = 48, tab = new Float32Array(TH * TM * 3), tmp: V3 = [0, 0, 0];
    for (let i = 0; i < TH; i++) for (let j = 0; j < TM; j++) {
      const h = 60000 * (i / (TH - 1)) ** 2, mu = -0.25 + 1.25 * j / (TM - 1), r = RG + h;
      const horizon = -Math.sqrt(Math.max(0, 1 - (RG / r) ** 2));
      depthTo(r, mu, mie, tmp); const vis = clamp((mu - horizon) / 0.02 + 0.5, 0, 1);
      for (let k = 0; k < 3; k++) tab[(i * TM + j) * 3 + k] = Math.exp(-tmp[k]) * vis;
    }
    const look = (h: number, mu: number, k: number) => {
      const i = clamp(Math.sqrt(clamp(h, 0, 60000) / 60000) * (TH - 1), 0, TH - 1.001), j = clamp((mu + 0.25) / 1.25 * (TM - 1), 0, TM - 1.001);
      const a = i | 0, b = j | 0, u = i - a, v = j - b, s = (x: number, y: number) => tab[(x * TM + y) * 3 + k];
      return (s(a, b) * (1 - v) + s(a, b + 1) * v) * (1 - u) + (s(a + 1, b) * (1 - v) + s(a + 1, b + 1) * v) * u;
    };
    const r0 = RG + 1200, ms: V3 = [0.055, 0.06, 0.065];
    const sky = (az: number, el: number): V3 => {
      const dy = Math.sin(el), dh = Math.cos(el), c = dh * Math.cos(az) * sunH + dy * sunY;
      const ground = hitGround(r0, dy), L = ground > 0 ? ground : hit(r0, dy, RT);
      const pr = 3 / (16 * Math.PI) * (1 + c * c), g = 0.76, pm = 3 / (8 * Math.PI) * ((1 - g * g) * (1 + c * c)) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * c, 1.5));
      const N = 28, od: V3 = [0, 0, 0], out: V3 = [0, 0, 0]; let prev = 0;
      for (let i = 0; i < N; i++) {
        const x = (i + 1) / N, t = L * x * x, dt = t - prev, tm = (t + prev) / 2; prev = t;
        const r = Math.sqrt(r0 * r0 + tm * tm + 2 * r0 * dy * tm), h = Math.max(0, r - RG);
        const dr = Math.exp(-h / 8000), dm = Math.exp(-h / 1200) * mie, oz = Math.max(0, 1 - Math.abs(h - 25000) / 15000);
        const mu = (r0 * sunY + tm * c) / r;
        for (let k = 0; k < 3; k++) {
          const e = (BR[k] * dr + dm * 1.11 + BO[k] * oz) * dt; od[k] += e;
          out[k] += Math.exp(-od[k] + e / 2) * dt * E0[k] * (look(h, mu, k) * (BR[k] * dr * pr + dm * Math.min(pm, 3)) + ms[k] * (BR[k] * dr + dm) * clamp(0.25 + sunY * 1.6, 0.12, 1));
        }
      }
      if (ground > 0) { const tint: V3 = [0.075, 0.085, 0.05]; for (let k = 0; k < 3; k++) out[k] += Math.exp(-od[k]) * tint[k] * E0[k] * look(0, sunY, k) * sunY * 0.6; }
      return out;
    };
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const v = ((y + 0.5) / this.h) * 2 - 1, el = Math.sign(v) * v * v * Math.PI / 2, c = sky((x + 0.5) / this.w * Math.PI, el);
      this.data.set([c[0], c[1], c[2], 1], (y * this.w + x) * 4);
    }
    const avg = (els: number[]): V3 => { const s: V3 = [0, 0, 0]; let n = 0; for (const e of els) for (let a = 0; a < 8; a++) { const c = sky((a + .5) / 8 * Math.PI, e); for (let k = 0; k < 3; k++) s[k] += c[k]; n++; } return s.map(q => q / n) as V3; };
    this.ambTop = avg([0.15, 0.45, 0.8, 1.2]); this.ambBot = avg([-0.25, -0.7, -1.2]);
    this.sunCol = sunTransmittance(sunY, 1500, mie).map((t, k) => t * E0[k]) as V3;
  }
}
function hitGround(r: number, mu: number) { const d = r * r * (mu * mu - 1) + RG * RG; if (mu > 0 || d < 0) return -1; const t = -r * mu - Math.sqrt(d); return t > 0 ? t : -1; }
