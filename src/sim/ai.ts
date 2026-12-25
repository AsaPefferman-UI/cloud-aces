import * as THREE from 'three/webgpu';
import { clamp, damp, rng } from '../util';
import { ARENA, CENTER } from '../world/terrain';
import type { Game, Plane } from './game';
import { worst } from './damage';
const v = () => new THREE.Vector3(), a = v(), b = v(), want = v();
type Mode = 'patrol' | 'attack' | 'search' | 'evade' | 'heal' | 'escort';
/** Pilot brain. It can only fight what it can see: cloud, smoke and stealth all break its line of sight. */
export class Brain {
  mode: Mode = 'patrol'; target: Plane | null = null; lastSeen = v(); lostFor = 0; aim = v(); private think = Math.random() * .3; private t = 0; private dir = v(); private err = v(); private errT = 0; private way = v(); private cool = 4 + Math.random() * 8; private rnd: () => number; private breakT = 0; burst = 0; private prev = v(); private lead = v();
  constructor(public me: Plane, public skill: number, seed: number) { this.rnd = rng(seed); this.newWay(); }
  reset() { this.mode = 'patrol'; this.target = null; this.lostFor = 0; this.breakT = 0; this.newWay(); this.aim.copy(this.me.body.fwd); }
  private newWay() { const r = this.rnd, s = r() * 6.28, d = Math.sqrt(r()) * 2600; this.way.set(CENTER + Math.cos(s) * d, 380 + r() * 1150, CENTER + Math.sin(s) * d); }
  hitBy(p: Plane | null) { if (this.mode !== 'evade' && (this.rnd() < .25 + this.skill * .45)) this.evade(p); }
  private evade(p: Plane | null) {
    this.mode = 'evade'; this.t = 1.8 + this.rnd() * 2.4; const B = this.me.body; a.crossVectors(B.fwd, p ? b.subVectors(p.body.pos, B.pos).normalize() : b.set(0, 1, 0)); const s = this.rnd() < .5 ? 1 : -1;
    this.dir.copy(B.right).multiplyScalar(s).addScaledVector(B.fwd, .35).add(b.set(0, B.pos.y > 600 && this.rnd() < .5 ? -.55 : .3, 0)).normalize();
    // good pilots break for cloud when one is close
    if (this.rnd() < .3 + this.skill * .5) { let best = .25; for (let i = 0; i < 12; i++) { a.set(this.rnd() - .5, (this.rnd() - .5) * .5, this.rnd() - .5).normalize(); const f = a.dot(B.fwd); if (f < -.4) continue; for (const d of [250, 500, 800]) { const c = this.me.g.engine.densityAt(B.pos.x + a.x * d, B.pos.y + a.y * d, B.pos.z + a.z * d) * (1.2 - d / 1600) + f * .15; if (c > best) { best = c; this.dir.copy(a); this.t = 2 + d / 80; } } } }
  }
  private choose() {
    const m = this.me, g = m.g; let best: Plane | null = null, bs = 1e9;
    for (const e of g.planes) {
      if (!e.alive || e.side === m.side) continue; const d = e.body.pos.distanceTo(m.body.pos); if (d > 3200 || !g.canSee(m, e)) continue;
      a.subVectors(e.body.pos, m.body.pos).divideScalar(d); const chasers = g.planes.filter(p => p !== m && p.alive && p.brain?.target === e && p.side === m.side && !p.isPlayer).length;
      let s = d * (1.55 - a.dot(m.body.fwd) * .55) + chasers * 650 - (e === this.target ? 380 : 0);
      if (m.side === g.player.side && g.player.alive) { if (g.order === 'attack' && e === g.playerTarget) s -= 2600; if (g.order === 'cover' && e.brain?.target === g.player) s -= 1800; }
      if (e.isPlayer && g.planes.filter(p => p.alive && p.side === m.side && p.brain?.target === e && p !== m).length >= g.diff.focus) s += 2600;
      if (s < bs) { bs = s; best = e; }
    }
    return best;
  }
  step(dt: number) {
    const m = this.me, g = m.g, B = m.body, c = m.ctl; this.think -= dt; this.t -= dt; this.cool -= dt; this.breakT -= dt; c.boost = false; c.throttle = .92; m.trigger = false;
    if (this.think <= 0) {
      this.think = .22 + this.rnd() * .12; const seen = this.target && this.target.alive && g.canSee(m, this.target);
      if (seen) { this.lostFor = 0; this.lastSeen.copy(this.target!.body.pos); } else if (this.target) { this.lostFor += .28; if (!this.target.alive || this.lostFor > 7) { this.target = null; this.mode = 'patrol'; } }
      if (this.mode !== 'evade') {
        const n = this.choose(); if (n) { this.target = n; this.lostFor = 0; this.lastSeen.copy(n.body.pos); this.mode = 'attack'; } else if (this.target) this.mode = 'search';
        else this.mode = g.order === 'cover' && m.side === g.player.side && g.player.alive ? 'escort' : 'patrol';
        if ((m.armor < 25 && m.hull < 75 || worst(B.parts) < .3) && (!this.target || this.target.body.pos.distanceTo(B.pos) > 500)) { const p = g.pickups.nearestArmor(B.pos, 2600); if (p) { this.mode = 'heal'; this.lastSeen.copy(p); } }
        const tail = g.planes.find(e => e.alive && e.side !== m.side && e.body.pos.distanceTo(B.pos) < 330 && a.subVectors(B.pos, e.body.pos).normalize().dot(e.body.fwd) > .97 && a.dot(B.fwd) > .3 && g.canSee(m, e)); if (tail && this.rnd() < .05 + this.skill * .12) this.evade(tail);
      }
      // a side reduced to its last two aircraft can be hunted through cloud, but still has to be seen to be shot
      if (this.mode === 'patrol' || this.mode === 'search') { let bd = 1e9, q: Plane | null = null; for (const e of g.planes) if (e.side !== m.side && g.tracked(e)) { const d = e.body.pos.distanceTo(B.pos); if (d < bd) { bd = d; q = e; } } if (q) { this.target = q; this.mode = 'search'; this.lostFor = Math.max(.01, Math.min(this.lostFor, 3)); this.lastSeen.copy(q.body.pos).addScaledVector(q.body.vel, clamp(bd / 90, 0, 6)); } }
      this.powers();
    }
    if (this.mode === 'evade' && this.t <= 0) this.mode = this.target ? 'search' : 'patrol';
    if ((this.errT -= dt) <= 0) { this.errT = .5 + this.rnd() * .7; const e = (1 - this.skill) * .05 + .008; this.err.set(this.rnd() - .5, this.rnd() - .5, this.rnd() - .5).multiplyScalar(e * 2); }
    const T = this.target; want.copy(B.fwd);
    if (this.mode === 'attack' && T) {
      const d = T.body.pos.distanceTo(B.pos), gun = m.spec.gun, tof = d / gun.vel; a.copy(T.body.vel).sub(B.vel).multiplyScalar(tof).add(T.body.pos); want.subVectors(a, B.pos).normalize();
      const head = T.body.fwd.dot(B.fwd) < -.5;
      if ((d < 70 || (head && d < 210)) && this.breakT <= 0) { this.breakT = .9 + this.rnd() * .7; this.dir.copy(B.right).multiplyScalar(this.rnd() < .5 ? -1 : 1).addScaledVector(B.up, .7).addScaledVector(B.fwd, .5).normalize(); }
      if (this.breakT > 0) want.copy(this.dir); else {
        const off = want.dot(B.fwd); a.subVectors(want, this.prev).divideScalar(Math.max(dt, .001)).clampLength(0, 1.6); if (this.prev.lengthSq()) this.lead.lerp(a, damp(8, dt)); this.prev.copy(want); want.addScaledVector(this.lead, .05 + this.skill * .13).add(this.err).normalize(); this.burst -= dt; if (this.burst < -(.25 + (1 - this.skill) * .8)) this.burst = .5 + this.rnd() * (.5 + this.skill);
        m.trigger = off > Math.cos(.028 + 5 / Math.max(d, 60)) && d < Math.min(g.diff.range * (gun.kind === 'heavy' || gun.kind === 'cannon' ? 1.25 : 1), gun.reach) && (this.burst > 0 || gun.rof < 2) && this.lostFor === 0;
        if (gun.kind === 'rockets') m.trigger = m.rack > 0 && d > 110 && d < 620 && this.lostFor === 0 && T.body.pos.distanceTo(B.pos) > 0 && a.subVectors(T.body.pos, B.pos).normalize().dot(B.fwd) > .985 && Math.abs(T.body.gload) < 3.5;
        // hold the shot if a friend is in the way
        if (m.trigger && g.planes.some(p => p !== m && p.alive && p.side === m.side && a.subVectors(p.body.pos, B.pos).length() < d && a.normalize().dot(B.fwd) > .995)) m.trigger = false;
        c.boost = d > 450 && B.boost > .4; c.throttle = d < 130 && B.speed > T.body.speed + 6 ? .35 : 1;
      }
    } else if (this.mode === 'evade') { want.copy(this.dir); c.throttle = 1; c.boost = B.boost > .15; }
    else if (this.mode === 'search' || this.mode === 'heal') { want.subVectors(this.lastSeen, B.pos); if (want.length() < 140 && this.mode === 'search') { this.target = null; this.mode = 'patrol'; } want.normalize(); c.throttle = 1; }
    else if (this.mode === 'escort') { const P = g.player.body; a.copy(P.pos).addScaledVector(P.right, (m.slot % 2 ? 1 : -1) * (45 + m.slot * 14)).addScaledVector(P.fwd, -40).addScaledVector(P.up, 12); const d = a.distanceTo(B.pos); a.addScaledVector(P.vel, clamp(d / 90, .8, 4)); want.subVectors(a, B.pos).normalize(); c.throttle = clamp(.8 + (d - 60) / 200, .45, 1); c.boost = d > 350; }
    else { if (B.pos.distanceTo(this.way) < 350) this.newWay(); want.subVectors(this.way, B.pos).normalize(); }
    // keep clear of the ground, the ceiling, the arena edge and each other
    const look = 3.2 + B.speed / 60; const h = Math.min(B.pos.y - g.terrain.height(B.pos.x, B.pos.z), B.pos.y + B.vel.y * look * .7 - g.terrain.height(B.pos.x + B.vel.x * look * .7, B.pos.z + B.vel.z * look * .7)); if (h < 170) { const k = clamp((170 - h) / 110, 0, 1); want.y = Math.max(want.y, -.1) * (1 - k) + k * .85; m.trigger &&= k < .5; }
    if (B.pos.y > 2200) want.y = Math.min(want.y, -.15); if (B.speed < B.spec.vs * 1.45) { want.y = Math.min(want.y, -.12); c.throttle = 1; c.boost = true; }
    const dx = B.pos.x - CENTER, dz = B.pos.z - CENTER, R = Math.hypot(dx, dz); if (R > ARENA - 500) { const k = clamp((R - ARENA + 500) / 500, 0, 1); want.x = want.x * (1 - k) - dx / R * k; want.z = want.z * (1 - k) - dz / R * k; }
    for (const p of g.planes) if (p !== m && p.alive) { a.subVectors(B.pos, p.body.pos); const d = a.length(); if (d < 55 && d > .1) want.addScaledVector(a, (1 - d / 55) * 1.1 / d); }
    want.normalize(); this.aim.lerp(want, damp(9 + this.skill * 12, dt)).normalize(); c.aim.copy(this.aim); c.roll = c.yaw = 0;
  }
  private powers() {
    const m = this.me, g = m.g; if (this.cool > 0) return; const T = this.target, d = T ? T.body.pos.distanceTo(m.body.pos) : 9e9; let used = false;
    if (m.stock.missile && this.mode === 'attack' && T && d > 150 && d < 700 && a.subVectors(T.body.pos, m.body.pos).normalize().dot(m.body.fwd) > .97) used = g.use(m, 'missile');
    else if (this.mode === 'evade') { if (m.stock.mine) used = g.use(m, 'mine'); else if (m.stock.smoke) used = g.use(m, 'smoke'); else if (m.stock.stealth && m.hull < 60) used = g.use(m, 'stealth'); }
    else if (this.mode === 'search' && m.stock.xray) used = g.use(m, 'xray');
    if (used) this.cool = g.diff.cool + this.rnd() * 8;
  }
}
