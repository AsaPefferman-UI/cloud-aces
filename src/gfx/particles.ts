import * as THREE from 'three/webgpu';
import { MAX_PARTICLES, PSTRIDE, type Engine } from './engine';
interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; s0: number; s1: number; r: number; g: number; b: number; a: number; kind: number; em: number; rot: number; spin: number; seed: number; soft: number; drag: number; fall: number; cool: number; d: number; len: number; ax?: [number, number, number] }
export interface Emit { p: THREE.Vector3; v?: THREE.Vector3; life: number; size: number; grow?: number; color: [number, number, number]; a?: number; kind?: 0 | 1 | 2; em?: number; soft?: number; drag?: number; len?: number; /** downward pull in m/s², negative rises */ fall?: number; /** flame: burns down to soot, 1 = fully */ cool?: number }
export class Particles {
  list: P[] = []; private extra: number[][] = [];
  emit(e: Emit) { if (this.list.length > MAX_PARTICLES - 700) this.list.splice(0, 60); const v = e.v; this.list.push({ x: e.p.x, y: e.p.y, z: e.p.z, vx: v?.x ?? 0, vy: v?.y ?? 0, vz: v?.z ?? 0, life: e.life, max: e.life, s0: e.size, s1: e.grow ?? e.size, r: e.color[0], g: e.color[1], b: e.color[2], a: e.a ?? 1, kind: e.kind ?? 0, em: e.em ?? 0, rot: Math.random() * 6.28, spin: (Math.random() - .5) * .8, seed: Math.random() * 10, soft: e.soft ?? 2, drag: e.drag ?? 0, fall: e.fall ?? 0, cool: e.cool ?? 0, d: 0, len: e.len ?? 0 }); }
  /** one-frame streaks and discs: kind 2 tracer, kind 3 propeller blur, kind 1 glow */
  once(p: THREE.Vector3, size: number, v: THREE.Vector3, c: [number, number, number, number], kind: number, em: number, seed = 0, soft = .3) { this.extra.push([p.x, p.y, p.z, size, v.x, v.y, v.z, 0, ...c, kind, seed, em, soft]); }
  /** lit vapor ribbon segment from a to b */
  ribbon(a: THREE.Vector3, b: THREE.Vector3, size: number, grow: number, life: number, al: number) { if (this.list.length > MAX_PARTICLES - 1500) return; this.list.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, vx: 0, vy: 0, vz: 0, life, max: life, s0: size, s1: grow, r: .95, g: .97, b: 1, a: al, kind: 2.25, em: 0, rot: 0, spin: 0, seed: 0, soft: .3, drag: 0, fall: 0, cool: 0, d: 0, len: 0, ax: [(b.x - a.x) / 2, (b.y - a.y) / 2, (b.z - a.z) / 2] }); }
  update(dt: number, wind: THREE.Vector3) {
    const L = this.list; let n = 0;
    for (let i = 0; i < L.length; i++) { const p = L[i]; if ((p.life -= dt) <= 0) continue; const k = Math.exp(-p.drag * dt); p.vx = wind.x + (p.vx - wind.x) * k; p.vy = p.vy * k - p.fall * dt; p.vz = wind.z + (p.vz - wind.z) * k; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt; L[n++] = p; } L.length = n;
  }
  write(e: Engine) {
    const c = e.camera.position, all: { d: number; p?: P; x?: number[] }[] = [];
    for (const p of this.list) all.push({ d: (p.x - c.x) ** 2 + (p.y - c.y) ** 2 + (p.z - c.z) ** 2, p }); for (const x of this.extra) all.push({ d: (x[0] - c.x) ** 2 + (x[1] - c.y) ** 2 + (x[2] - c.z) ** 2, x });
    all.sort((a, b) => b.d - a.d); const o = e.particles, n = Math.min(all.length, MAX_PARTICLES);
    for (let i = 0; i < n; i++) { const { p, x } = all[i], k = i * PSTRIDE; if (x) { o.set(x, k); continue; } const q = p!, t = 1 - q.life / q.max, sz = q.s0 + (q.s1 - q.s0) * Math.sqrt(t), fade = (q.ax ? 1 : Math.min(1, t * 12)) * Math.pow(1 - t, q.kind ? 1 : 1.3), l = Math.hypot(q.vx, q.vy, q.vz) || 1, st = q.kind === 2 ? q.len / l : 0;
      o[k] = q.x; o[k + 1] = q.y; o[k + 2] = q.z; o[k + 3] = sz; o[k + 4] = q.vx * st; o[k + 5] = q.vy * st; o[k + 6] = q.vz * st; o[k + 7] = q.rot; if (q.ax) o.set(q.ax, k + 4); const s = q.cool * Math.min(1, Math.max(0, t * 3.4 - .25)); o[k + 8] = q.r + (.1 - q.r) * s; o[k + 9] = q.g + (.09 - q.g) * s; o[k + 10] = q.b + (.082 - q.b) * s; o[k + 11] = q.a * fade; o[k + 12] = q.kind; o[k + 13] = q.seed; o[k + 14] = q.em * (q.kind ? 1 : Math.max(0, 1 - t * 3.2)); o[k + 15] = q.soft; }
    e.particleCount = n; this.extra.length = 0;
  }
}
