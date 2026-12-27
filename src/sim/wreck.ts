// What is left of a plane after it is shot down: real pieces that fall, burn, break up further and hit the ground.
import * as THREE from 'three/webgpu';
import type { Engine } from '../gfx/engine';
import type { Particles } from '../gfx/particles';
import type { Models } from '../planes/models';
import type { Chunk, Kit } from '../planes/breakup';
import type { Terrain } from '../world/terrain';
import { clamp, smooth } from '../util';
import type { Body } from './flight';
import type { Spec } from '../planes/roster';
import type { Fate, Plan } from './fate';
type Name = Chunk | 'prop'; type V3 = THREE.Vector3; type RGB = [number, number, number];
const v3 = () => new THREE.Vector3(), A = v3(), B = v3(), C = v3(), D = v3(), F = v3(), U = v3(), W = v3(), O = v3(), Q = new THREE.Quaternion(), dq = new THREE.Quaternion();
const FLAME: RGB = [.62, .25, .06], HOT: RGB = [.95, .5, .16], SOOT: RGB = [.085, .077, .07], SMOKE: RGB = [.14, .125, .115], EARTH: RGB = [.16, .115, .075], LINEN: RGB = [.5, .45, .35], SPRAY: RGB = [1, .98, .94];
/** Speed at which each kind of piece stops accelerating, m/s. Wings flutter down; a fuselage does not. */
export const FALL = { core: 92, bare: 78, tail: 27, wingL: 17, wingR: 17, tipL: 13, tipR: 13, prop: 36 } as const;
export const fallSpeed = (names: Name[]) => names.includes('core') ? names.some(n => n.startsWith('wing')) ? FALL.core : FALL.bare : FALL[names[0] as keyof typeof FALL];
/** Gravity against drag that balances at `vt`. */
export function fall(v: { x: number; y: number; z: number }, vt: number, dt: number) { const s = Math.hypot(v.x, v.y, v.z), k = 1 / (1 + 9.81 * s / (vt * vt) * dt); v.x *= k; v.y = (v.y - 9.81 * dt) * k; v.z *= k; }
interface Bit { names: Name[]; obj: THREE.Group; pos: V3; vel: V3; q: THREE.Quaternion; /** world angular velocity */ w: V3; vt: number; fire: number; emit: number; t: number; down: number; core: boolean; bounces: number; /** in the river, going under */ wet?: boolean; hooks: Partial<Record<Name, { obj: THREE.Group; hi: THREE.Object3D; lo: THREE.Object3D; pivot: THREE.Group; root: V3 }>>; r: number; /** which paint its pieces wear */ burnt: boolean }
interface Ember { p: V3; v: V3; life: number; max: number; size: number; smoke: boolean; e: number }
interface Timed { at: number; run: () => void }
export interface World { group: THREE.Group; fx: Particles; engine: Engine; terrain: Terrain; models: Models; sound(k: string, p?: V3, v?: number, vel?: V3): void; jolt(p: V3, k: number): void }
export class Wreck {
  bits: Bit[] = []; embers: Ember[] = []; core!: Bit; t = 0; done = false; private queue: Timed[] = []; private boomed = false; private fold = 0; private roll = 0; private lift = 1; private scream = false; private kit: Kit; private burnt: boolean; private lamp = 0; private carveT = 0;
  constructor(private g: World, readonly plan: Plan, private spec: Spec, body: Body, /** where the killing blow came from */ private from: V3 | null, readonly owner: object) {
    this.kit = g.models.kit(spec.id); this.burnt = plan.fate === 'burst' || plan.fate === 'ammo' || plan.fate === 'torch' || plan.fire > .5; this.core = this.make(['core', 'tail', 'wingL', 'wingR', 'tipL', 'tipR', 'prop'], body.pos, body.q, body.vel);
    this.core.w.copy(body.right).multiplyScalar(body.rate.x).addScaledVector(body.up, -body.rate.y).addScaledVector(body.fwd, body.rate.z); this.core.fire = plan.fire; this.start();
  }
  private make(names: Name[], pos: V3, q: THREE.Quaternion, vel: V3): Bit {
    const b: Bit = { names: [...names], obj: new THREE.Group(), pos: pos.clone(), vel: vel.clone(), q: q.clone(), w: v3(), vt: fallSpeed(names), fire: 0, emit: 0, t: 0, down: 0, core: names.includes('core'), bounces: 0, hooks: {}, r: names.includes('core') ? 1.1 : .35, burnt: this.burnt };
    for (const n of names) { const p = this.kit.piece(n, this.burnt), root = n === 'wingL' || n === 'tipL' ? v3().set(-this.kit.cuts.root, .3, 0) : n === 'wingR' || n === 'tipR' ? v3().set(this.kit.cuts.root, .3, 0) : v3(), pivot = new THREE.Group(); pivot.position.copy(root); p.obj.position.copy(root).negate(); pivot.add(p.obj); b.obj.add(pivot); b.hooks[n] = { ...p, pivot, root }; }
    b.obj.position.copy(b.pos); b.obj.quaternion.copy(b.q); this.g.group.add(b.obj); this.bits.push(b); return b;
  }
  /** Tear pieces off the fuselage. They keep their speed plus a push outward. */
  shed(names: Name[], push: number, fire = 0): Bit | null {
    const c = this.core; names = names.filter(n => c.names.includes(n)); if (!names.length) return null; const mid = this.kit.mid[names[0]], at = A.copy(mid).applyQuaternion(c.q), b = this.make(names, B.copy(c.pos).add(at), c.q, c.vel);
    for (const n of names) { const h = c.hooks[n]!; b.hooks[n]!.pivot.position.copy(h.root).sub(mid); b.hooks[n]!.pivot.quaternion.copy(h.pivot.quaternion); c.obj.remove(h.pivot); this.kit.free(n, c.burnt, h); delete c.hooks[n]; c.names.splice(c.names.indexOf(n), 1); } c.vt = fallSpeed(c.names);
    b.vel.addScaledVector(D.copy(at).normalize(), push).add(C.crossVectors(c.w, at)); b.w.copy(c.w).multiplyScalar(.4).add(D.randomDirection().multiplyScalar(3 + push * .22)); b.fire = fire; this.splinters(b.pos, c.vel, names[0] === 'prop' ? 4 : 14); return b;
  }
  get pos() { return this.core.pos; } get vel() { return this.core.vel; }
  private agl(p: V3) { return p.y - this.g.terrain.height(p.x, p.z); }
  private later(s: number, run: () => void) { this.queue.push({ at: this.t + s, run }); }
  private start() {
    const { fate, off } = this.plan, c = this.core, G = this.g;
    if (fate === 'crash') { this.touch(c); return; }
    if (fate === 'burst') { this.boom(1.35, true); return; }
    // the hit that finished it: a hard knock, not yet the end
    this.fireball(c.pos, fate === 'pilot' ? .22 : .5, c.vel, fate === 'pilot' ? 4 : 10); G.sound(fate === 'pilot' ? 'burst' : 'boom', c.pos, .5); G.jolt(c.pos, .4);
    if (fate === 'torch' || this.plan.fire > .5) { G.sound('ignite', c.pos, 1); this.embersOut(c.pos, c.vel, 5, 14); }
    if (fate === 'pilot') { this.splinters(c.pos, c.vel, 6); c.hooks.core?.hi.traverse(o => { if (o.name === 'torso') o.rotateX(-.5); if (o.name === 'head') { o.position.z -= .24; o.position.y -= .1; o.rotateX(-.9); } }); }
    if (fate === 'tail') { G.sound('crack', c.pos, 1.1); const b = this.shed(['tail'], 9); b?.w.addScaledVector(this.axis(c, 0), 7); }
    if (off[0] || off[1]) { G.sound('crack', c.pos, 1); this.fold = .001; this.later(.34, () => { if (off[0]) this.wing(-1); if (off[1]) this.wing(1); }); }
    if (fate === 'ammo') for (let i = 0; i < 9; i++) this.later(.05 + i * .13 + Math.random() * .09, () => this.cookOff());
    if (this.plan.boomAt < Infinity) this.later(this.plan.boomAt, () => { this.boom(1.15, fate !== 'pilot'); });
  }
  private axis(b: Bit, k: 0 | 1 | 2) { return O.set(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? -1 : 0).applyQuaternion(b.q); }
  private wing(s: -1 | 1) {
    const L = s < 0, inner: Name = L ? 'wingL' : 'wingR', tip: Name = L ? 'tipL' : 'tipR', c = this.core; if (!c.names.includes(inner)) return; this.g.sound('crack', c.pos, 1.2);
    if (Math.random() < .5) this.shed([tip], 9, 0); this.shed(c.names.includes(tip) ? [inner, tip] : [inner], 11, this.plan.fire > .4 ? .4 : 0); this.fuel(s);
  }
  /** Petrol streaming out of the torn root for a moment. */
  private fuel(s: number) { for (let i = 0; i < 26; i++) this.later(i * .06, () => { A.set(s * .8, .3, 0).applyQuaternion(this.core.q).add(this.core.pos); this.g.fx.emit({ p: A, v: B.copy(this.core.vel).multiplyScalar(.35).add(C.randomDirection().multiplyScalar(3)), life: 1.3, size: .3, grow: 2.6, color: [.62, .64, .66], a: .34, drag: 1.8, fall: 2 }); }); }
  private cookOff() {
    const c = this.core, p = A.set((Math.random() - .5) * .8, .5, -1 + Math.random()).applyQuaternion(c.q).add(c.pos).clone(); this.g.fx.emit({ p, v: c.vel, life: .09, size: 2.2, grow: 4, color: [1, .75, .4], kind: 1, em: 16 }); this.g.sound('pops', c.pos, 1);
    for (let i = 0; i < 7; i++) this.g.fx.emit({ p, v: B.randomDirection().multiplyScalar(90 + Math.random() * 120).add(c.vel), life: .35 + Math.random() * .4, size: .09, color: [1, .72, .32], kind: 2, em: 26, len: 3.6, drag: .6, fall: 9 }); c.w.add(B.randomDirection().multiplyScalar(1.1)); this.splinters(p, c.vel, 2);
  }
  /** The tank goes up: everything still attached comes apart. */
  boom(s: number, all: boolean) {
    if (this.boomed) return; this.boomed = true; const c = this.core, G = this.g, p = c.pos.clone(), vel = c.vel.clone(); this.burnt = true; this.plan.fire = c.fire = 1; this.fold = 0;
    this.fireball(p, s, vel, 26); G.sound('boom', p, s); G.jolt(p, 1); G.engine.carve(p, 62 * s, 9); for (const k of [.09, .24, .42]) this.later(k + Math.random() * .05, () => { D.randomDirection().multiplyScalar(5 * s); this.fireball(A.copy(this.core.pos).add(D).clone(), s * (.62 - k * .5), this.core.vel, 6); if (k > .2) G.sound('burst', this.core.pos, .9); });
    this.embersOut(p, vel, Math.round(11 * s), 34); const kick = 15 * s;
    if (all) { this.shed(['prop'], kick * 1.3); if (Math.random() < .8) this.shed(['tail'], kick, .6); for (const S of [['wingL', 'tipL'], ['wingR', 'tipR']] as Name[][]) { if (Math.random() < .55) this.shed([S[1]], kick * 1.2, .5); this.shed(S, kick, .7); } }
    else { this.shed(['prop'], kick); this.shed(Math.random() < .5 ? ['wingL', 'tipL'] : ['wingR', 'tipR'], kick, .6); }
    c.vel.multiplyScalar(.72).add(D.randomDirection().multiplyScalar(7)); c.w.add(D.randomDirection().multiplyScalar(5.5)); if (this.from) { D.subVectors(p, this.from).normalize(); for (const b of this.bits) b.vel.addScaledVector(D, 9); }
  }
  /** One rolling burst of flame that travels with the wreck and turns to soot. */
  fireball(p: V3, s: number, vel: V3, sparks: number) {
    const fx = this.g.fx; if (s > .3) this.g.engine.flash(p, 150 * s, new THREE.Color(26, 12, 3.6), .5 + .25 * s); fx.emit({ p, v: vel, life: .15 + .09 * s, size: 20 * s, grow: 38 * s, color: [1, .74, .42], kind: 1, em: 26, soft: 16 * s });
    for (let i = 0, n = Math.round(6 + 17 * s); i < n; i++) { A.randomDirection().multiplyScalar(3 + Math.random() * 21 * s); fx.emit({ p: B.copy(p).addScaledVector(A, .09), v: C.copy(A).addScaledVector(vel, .5), life: .55 + Math.random() * .75, size: 2.2 * s, grow: (7 + Math.random() * 6) * s, color: i % 3 ? FLAME : HOT, cool: .9, a: .95, em: 15, drag: 2.3, fall: -3 }); }
    for (let i = 0, n = Math.round(4 + 13 * s); i < n; i++) { A.randomDirection().multiplyScalar(4 + Math.random() * 15 * s); fx.emit({ p: B.copy(p).addScaledVector(A, .12), v: C.copy(A).addScaledVector(vel, .38), life: 2.6 + Math.random() * 3.4, size: 2.6 * s, grow: (12 + Math.random() * 9) * s, color: i % 2 ? SMOKE : SOOT, a: .8, em: 5, drag: 1.7, fall: -1.2 }); }
    for (let i = 0; i < sparks; i++) fx.emit({ p, v: A.randomDirection().multiplyScalar(30 + Math.random() * 85).addScaledVector(vel, .8), life: .4 + Math.random() * .9, size: .13, color: [1, .6, .22], kind: 2, em: 28, drag: 1.3, len: 2.2, fall: 9 });
  }
  /** Burning scraps that arc away and draw their own smoke. */
  private embersOut(p: V3, vel: V3, n: number, v: number) { for (let i = 0; i < n; i++) { const life = 1.4 + Math.random() * 2.4; this.embers.push({ p: p.clone(), v: v3().randomDirection().multiplyScalar(v * (.5 + Math.random())).addScaledVector(vel, .6), life, max: life, size: .5 + Math.random() * .8, smoke: Math.random() < .75, e: 0 }); } }
  /** Torn fabric and wood. */
  private splinters(p: V3, vel: V3, n: number) { for (let i = 0; i < n; i++) this.g.fx.emit({ p: A.copy(p).add(B.randomDirection()), v: B.randomDirection().multiplyScalar(5 + Math.random() * 14).addScaledVector(vel, .7), life: 1.2 + Math.random() * 2.2, size: .16 + Math.random() * .22, grow: .2, color: i % 3 ? LINEN : [.2, .13, .07], a: 1, drag: 1.5, fall: 4.5, soft: .1 }); }
  update(dt: number, cam: V3) {
    this.t += dt; for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].at <= this.t) { const q = this.queue.splice(i, 1)[0]; if (!this.core.down) q.run(); }
    if (this.fold > 0) { this.fold += dt; const a = Math.min(1.25, (this.fold / .34) ** 2 * 1.1); for (const [n, s, on] of [['wingL', -1, 0], ['tipL', -1, 0], ['wingR', 1, 1], ['tipR', 1, 1]] as [Name, number, number][]) { const h = this.core.hooks[n]; if (h && this.plan.off[on]) h.pivot.rotation.z = s * a; } }
    for (const b of [...this.bits]) { b.t += dt; if (b.down) this.rest(b, dt); else { this.move(b, dt); if (this.agl(b.pos) < b.r) this.touch(b); } this.burn(b, dt, cam); b.obj.position.copy(b.pos); b.obj.quaternion.copy(b.q); const far = b.pos.distanceToSquared(cam) > 220 * 220; for (const n of b.names) { const h = b.hooks[n]!; h.hi.visible = !far; h.lo.visible = far; } const pr = b.core && !this.boomed && !b.down ? b.hooks.prop : null; if (pr) pr.hi.children[0] && (pr.hi.children[0].rotation.z += dt * (this.plan.fate === 'pilot' ? 30 : 11)); }
    for (let i = this.embers.length - 1; i >= 0; i--) { const e = this.embers[i]; e.life -= dt; fall(e.v, 46, dt); e.p.addScaledVector(e.v, dt); if (e.life <= 0 || e.p.y < this.g.terrain.height(e.p.x, e.p.z)) { this.embers.splice(i, 1); continue; } if ((e.e -= dt) <= 0) { e.e = .035; const k = e.life / e.max; this.g.fx.emit({ p: e.p, v: A.copy(e.v).multiplyScalar(.12), life: e.smoke ? .9 + k * 1.6 : .35, size: e.size * k, grow: e.size * (e.smoke ? 3.4 : 1.2), color: e.smoke && k < .7 ? SMOKE : FLAME, cool: e.smoke ? 1 : .5, a: .75 * k + .1, em: 13 * k, drag: 1.5 }); } }
    if (this.t > 120 || !this.bits.length) this.clear();
  }
  private move(b: Bit, dt: number) {
    const { fate, dir } = this.plan, sp = b.vel.length(); F.set(0, 0, -1).applyQuaternion(b.q); U.set(0, 1, 0).applyQuaternion(b.q);
    if (b.core && !this.boomed) {
      const wings = +b.names.includes('wingL') + +b.names.includes('wingR'), hat = A.copy(b.vel).divideScalar(sp || 1); W.set(0, 0, 0);
      if (fate === 'tail' && !b.names.includes('tail')) { W.copy(this.axis(b, 0)).multiplyScalar(-5.2 * smooth(0, .6, b.t)).addScaledVector(F, dir * 1.3); this.lift = .1; b.vt = 66; } // nothing holds the nose up: end over end
      else {
        W.crossVectors(F, hat).multiplyScalar(wings === 2 ? 1.5 : 2.2); // the fin still points it along its path
        if (wings === 1) { const s = b.names.includes('wingL') ? 1 : -1; this.roll += (s * 8.2 - this.roll) * Math.min(1, dt * 2.1); W.addScaledVector(U, Math.sin(b.t * 6.3) * 1.5 - s * 1.1); this.lift = .3; }
        else if (wings === 0) { this.roll += (dir * 3.4 - this.roll) * dt; this.lift = 0; }
        else if (fate === 'pilot') { this.roll += (dir * (.34 + b.t * .1) - this.roll) * Math.min(1, dt * 1.6); this.lift = Math.max(.55, .85 - b.t * .06); }
        else { this.roll += (dir * (.5 + .16 * b.t) - this.roll) * Math.min(1, dt); this.lift = Math.max(.05, .75 - b.t * .5); }
        W.addScaledVector(F, this.roll);
      }
      b.w.lerp(W, Math.min(1, dt * 4)); b.vel.addScaledVector(U, 9.81 * this.lift * clamp((sp / 48) ** 2, 0, 1.05) * dt); if (fate === 'pilot' || fate === 'torch') b.vel.addScaledVector(F, (fate === 'pilot' ? 4.5 : 1.5) * dt);
      if (!this.scream && b.vel.y < -24 && this.agl(b.pos) > Math.max(60, -b.vel.y * 4.5) && fate !== 'tail') { this.scream = true; this.g.sound('howl', b.pos, 1, b.vel); }
      // too fast for a crippled airframe: a long dive pulls the wings off
      if (wings === 2 && !this.fold && sp > 82 && b.t > 3.2 && Math.random() < dt * .35) { this.plan.off[dir < 0 ? 0 : 1] = true; this.fold = .001; this.g.sound('crack', b.pos, 1); this.later(.34, () => this.wing(dir)); }
    } else if (!b.core) { const n = b.names[0]; if (n !== 'prop') { // a flat piece planes and flutters
      b.vel.addScaledVector(U, clamp(-b.vel.dot(U), -14, 14) * .9 * dt); b.w.addScaledVector(D.randomDirection(), dt * 9); b.w.multiplyScalar(1 - Math.min(.9, dt * .45)); } }
    else b.w.multiplyScalar(1 - dt * .15);
    fall(b.vel, b.vt, dt); b.pos.addScaledVector(b.vel, dt); const w = b.w.length(); if (w > 1e-4) b.q.premultiply(dq.setFromAxisAngle(A.copy(b.w).divideScalar(w), w * dt)).normalize();
  }
  /** A piece meets the ground or the river. */
  private touch(b: Bit) {
    const T = this.g.terrain, gy = T.height(b.pos.x, b.pos.z), wet = T.water(b.pos.x, b.pos.z), sp = b.vel.length(), steep = -b.vel.y / (sp || 1); b.pos.y = gy + b.r; O.set(b.pos.x, gy, b.pos.z); const p = O.clone();
    if (wet) { this.splash(p, b.core ? 1 : .3, sp); this.g.sound('splash', p, b.core ? 1.2 : .5); if (b.core) { this.g.jolt(p, .5); if (b.fire > .3) for (let i = 0; i < 14; i++) this.g.fx.emit({ p: A.copy(p).add(B.randomDirection().multiplyScalar(3)), v: B.set(0, 4 + Math.random() * 5, 0), life: 4, size: 2, grow: 11, color: [.85, .86, .87], a: .5, drag: .8, fall: -.6, soft: 4 }); } b.down = this.t || 1e-3; b.wet = true; b.fire = 0; b.vel.set(0, 0, 0); b.w.set(0, 0, 0); b.pos.y = gy + b.r * .4; return; }
    if (!b.core) { b.down = this.t || 1e-3; this.dirt(p, .22, b.vel); if (sp > 14) this.g.sound('crunch', p, .35); b.w.set(0, 0, 0); b.vel.set(0, 0, 0); // lies flat
      U.set(0, 1, 0).applyQuaternion(b.q); D.set(0, U.y < 0 ? -1 : 1, 0); b.q.premultiply(Q.setFromUnitVectors(U, D)); b.pos.y = gy + .25; return; }
    const flat = steep < .42 && b.bounces < 4 && Math.hypot(b.vel.x, b.vel.z) > 13; b.bounces++;
    if (flat) { // a low, shallow arrival: it bounces and tears itself apart along the ground
      this.dirt(p, .65, b.vel); this.g.sound('crunch', p, 1.1); this.g.jolt(p, .45); b.vel.y = Math.abs(b.vel.y) * .22 + 1.4; b.vel.x *= .8; b.vel.z *= .8; b.w.multiplyScalar(.35).add(D.randomDirection().multiplyScalar(2.6)).addScaledVector(F.set(0, 0, -1).applyQuaternion(b.q), this.plan.dir * 2.4); b.pos.y += .3;
      if (b.bounces === 1) { this.shed(['prop'], 12); this.shed(this.plan.dir < 0 ? ['wingL', 'tipL'] : ['wingR', 'tipR'], 8, .2); this.splinters(b.pos, b.vel, 14); } else if (b.bounces === 2) { this.boomed = true; b.fire = this.plan.fire = 1; this.fireball(b.pos, 1, b.vel, 22); this.g.sound('boom', b.pos, .8); this.g.jolt(p, .7); this.embersOut(b.pos, b.vel, 6, 16); this.shed(['tail'], 7, .3); } else { this.shed(this.plan.dir < 0 ? ['wingR', 'tipR'] : ['wingL', 'tipL'], 8, .5); this.fireball(b.pos, .4, b.vel, 6); } return;
    }
    // straight in
    const k = clamp(.75 + sp / 110, .8, 1.5) * (b.bounces > 1 ? .6 : 1); this.boomed = true; this.burnt = true; this.dirt(p, k, b.vel, true); this.fireball(A.copy(p).add(B.set(0, 2.5, 0)).clone(), k * (this.plan.fire > .3 || b.bounces > 1 ? 1 : .8), B.set(0, 7, 0).clone(), 18); this.embersOut(A.copy(p).add(B.set(0, 2, 0)), B.set(0, 14, 0).clone(), 10, 22);
    this.g.sound('boom', p, k); this.g.sound('crunch', p, 1.2); this.g.jolt(p, 1); b.vel.multiplyScalar(-.12); b.vel.y = Math.abs(b.vel.y) + 9; for (const s of [['prop'], ['tail'], ['tipL'], ['tipR'], ['wingL', 'tipL'], ['wingR', 'tipR']] as Name[][]) { const x = this.shed(s, 9 + Math.random() * 9, .45); if (x) x.vel.y = Math.abs(x.vel.y) * .4 + 8 + Math.random() * 9; }
    b.down = this.t || 1e-3; b.fire = 1; b.vel.set(0, 0, 0); b.w.set(0, 0, 0); b.pos.y = gy + .15;
  }
  private rest(b: Bit, dt: number) { if (b.wet) { const s = this.t - b.down; b.pos.y -= dt * (b.core ? .25 + s * .16 : .12); b.q.premultiply(dq.setFromAxisAngle(A.set(1, 0, .4).normalize(), dt * .05)).normalize(); if (s > 7) this.drop(b); return; } if (!b.core) { if (this.t - b.down > 14) { b.pos.y -= dt * .25; if (this.t - b.down > 18) this.drop(b); } b.fire = Math.max(0, b.fire - dt * .06); } else { b.fire = Math.max(0, 1 - (this.t - b.down) / 20); if (this.t - b.down > 23) b.pos.y -= dt * .5; if (this.t - b.down > 28) this.drop(b); } }
  /** Earth thrown up in the direction of travel. */
  private dirt(p: V3, k: number, vel: V3, column = false) {
    const n = Math.round(14 * k + 5), mud = this.g.terrain.mud(p.x, p.z) > .3; for (let i = 0; i < n; i++) { A.randomDirection(); A.y = Math.abs(A.y) * (column ? 2.4 : 1.1) + .3; this.g.fx.emit({ p: B.copy(p).addScaledVector(A, 1.2 * k), v: C.copy(A).multiplyScalar((7 + Math.random() * 15) * k).addScaledVector(D.set(vel.x, 0, vel.z), column ? .12 : .4), life: 1.5 + Math.random() * 2 * k, size: 1.3 * k, grow: (4.5 + Math.random() * 5) * k, color: mud ? [.11, .085, .06] : EARTH, a: .85, drag: 1.5, fall: 6, soft: 1 }); }
    for (let i = 0; i < 18 * k; i++) { A.randomDirection(); A.y = Math.abs(A.y) + .5; this.g.fx.emit({ p, v: A.multiplyScalar(10 + Math.random() * 20 * k).addScaledVector(D.set(vel.x, 0, vel.z), .25), life: 1.3 + Math.random() * 1.4, size: .22 + Math.random() * .3, color: [.07, .05, .032], a: 1, drag: .35, fall: 14, soft: .1 }); }
  }
  private splash(p: V3, k: number, sp: number) {
    for (let i = 0; i < (k < 1 ? 80 * k : 150); i++) { A.randomDirection(); A.y = Math.abs(A.y) * 3 + .8; this.g.fx.emit({ p: B.copy(p).addScaledVector(A, .8 * k), v: A.multiplyScalar((3.5 + Math.random() * 7) * (.6 + sp / 90)), life: 1.6 + Math.random() * 1.7 * k, size: 1.1 * k + .2, grow: (3 + Math.random() * 4) * k + .4, color: SPRAY, a: .9, drag: .7, fall: 9.8, soft: .8 }); }
    for (let i = 0; i < 16 * k; i++) { const a = i / (16 * k) * 6.283; this.g.fx.emit({ p, v: A.set(Math.cos(a) * 11, .6, Math.sin(a) * 11), life: 1.8, size: 1 * k, grow: 5 * k, color: SPRAY, a: .5, drag: 1.4, soft: .6 }); }
  }
  /** Flames, smoke trail and the light they cast. */
  private burn(b: Bit, dt: number, cam: V3) {
    const fx = this.g.fx, E = this.g.engine, d = b.pos.distanceTo(cam), lod = d < 700 ? 1 : d < 1700 ? .55 : .28; if (b.core && b.fire > .3) { this.lamp -= dt; const cloud = E.densityAt(b.pos.x, b.pos.y, b.pos.z) > .05; if (cloud && this.lamp <= 0 && E.flashes.length < 3) { this.lamp = .16; E.flash(b.pos, 62, new THREE.Color(6.5, 2.7, .7), .34); } if (!b.down && d < 900) fx.once(b.pos, 9 + Math.random() * 2, b.pos, [1, .46, .15, 1], 1, .5 * b.fire, 0, 9); }
    if (b.core && !b.down && (this.carveT -= dt) <= 0 && d < 1100) { this.carveT = .28; if (E.densityAt(b.pos.x, b.pos.y, b.pos.z) > .06) E.carve(b.pos, 17, 3.2); }
    const hurt = b.core ? (b.fire > .02 || this.plan.fate === 'pilot' || !b.down ? Math.max(b.fire, b.down ? 0 : .3) : 0) : b.fire; if (hurt <= .02) return;
    b.emit += dt * (b.core ? 34 : 13) * lod; const len = b.core ? 2.2 : .9;
    while (b.emit >= 1) {
      b.emit--; A.set((Math.random() - .5) * .9, (Math.random() - .2) * .7, (Math.random() - .55) * len).applyQuaternion(b.q).add(b.pos).addScaledVector(b.vel, -Math.random() * dt); const f = b.fire, up = b.down ? 7 + Math.random() * 5 : 0;
      if (f > .15) { const s = (b.core ? 1 : .5) * (.55 + .6 * f) * (b.down ? 1.5 : 1); fx.emit({ p: A, v: B.copy(b.vel).multiplyScalar(.62).add(C.randomDirection().multiplyScalar(2.2)).add(D.set(0, up, 0)), life: .32 + Math.random() * .42 * (b.down ? 1.7 : 1), size: .75 * s, grow: 2.7 * s, color: Math.random() < .3 ? HOT : FLAME, cool: 1, a: .95, em: 17, drag: 1.3 }); }
      if (Math.random() < .62) { const s = b.core ? 1 : .42, dark = f > .15; fx.emit({ p: A, v: B.copy(b.vel).multiplyScalar(.2).add(C.randomDirection().multiplyScalar(1.4)).add(D.set(0, up * .9, 0)), life: (b.down ? 8 : dark ? 4.2 : 1.8) * (.7 + Math.random() * .6) * (b.core ? 1 : .6), size: 1.1 * s, grow: (b.down ? 13 : dark ? 7.5 : 3.6) * s, color: dark ? SOOT : [.42, .41, .4], a: dark ? .78 : .34, em: dark ? 4 : 0, drag: b.down ? .25 : 1.2, fall: b.down ? -.35 : -.5 }); }
    }
    if (b.core && b.fire > .5 && !b.down && Math.random() < dt * 7 * lod) this.embers.push({ p: b.pos.clone(), v: b.vel.clone().multiplyScalar(.7).add(A.randomDirection().multiplyScalar(6)), life: .9, max: .9, size: .3, smoke: false, e: 0 });
  }
  private drop(b: Bit) { const i = this.bits.indexOf(b); if (i < 0) return; this.bits.splice(i, 1); this.g.group.remove(b.obj); for (const n of b.names) this.kit.free(n, b.burnt, b.hooks[n]!); }
  clear() { for (const b of [...this.bits]) this.drop(b); this.embers.length = 0; this.queue.length = 0; this.done = true; }
}
export type { Fate };
