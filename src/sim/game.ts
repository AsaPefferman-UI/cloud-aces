import * as THREE from 'three/webgpu';
import type { Engine } from '../gfx/engine';
import { Particles } from '../gfx/particles';
import type { Models, PlaneVisual } from '../planes/models';
import { PILOTS, ROSTER, type PlaneId, type Side, type Spec } from '../planes/roster';
import { ARENA, CENTER, type Terrain } from '../world/terrain';
import { clamp, damp } from '../util';
import { Body, type Controls } from './flight';
import { Brain } from './ai';
import { Pickups } from './pickups';
import { POWERS, type Power } from './types';
import { PART_NAME, strainRate, wear, whole, zone, type Part } from './damage';
import type { Gun } from '../planes/guns';
import { NEAR_ROUND, Rattle, closest, nearPlane, nearRound } from './feel';
import { Scarf } from '../planes/scarf';
import { smooth } from '../util';
import { FATE_TEXT, decide, type Fate } from './fate';
import { Wreck } from './wreck';
const v3 = () => new THREE.Vector3(), A = v3(), B = v3(), C = v3(), D = v3(), GUN = v3(), HIT = v3(), OFF = v3(), REL = v3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
/** turn a hinged part about its own axis, from the pose it was modelled in */
const hinge = (o: THREE.Object3D | undefined, axis: THREE.Vector3, a: number) => { if (o) o.quaternion.copy(o.userData.rest).multiply(Q.setFromAxisAngle(axis, a)); };
/** Rockets: turn limit in rad/s, how far off its nose the seeker sees (cosine), seconds of guidance, top speed, metres from a plane at which it bursts. */
export const ROCKET = { turn: .16, cone: Math.cos(.35), guide: 4.5, speed: 165, fuse: 6 };
export type Order = 'free' | 'attack' | 'cover';
export const DIFF = { cadet: { name: 'Cadet', skill: [.15, .4], focus: 1, range: 330, cool: 16, dmg: .55 }, veteran: { name: 'Veteran', skill: [.4, .7], focus: 2, range: 430, cool: 11, dmg: .8 }, ace: { name: 'Ace', skill: [.68, .97], focus: 3, range: 520, cool: 7, dmg: 1.05 } };
export type Difficulty = keyof typeof DIFF;
export class Plane {
  body: Body; vis: PlaneVisual; brain: Brain | null = null; hull: number; armor: number; alive = true; respawn = 0; heat = 0; jam = false; trigger = false; gunT = 0; gunI = 0; /** rockets on the rails */ rack = 0; rackT = 0; /** rear gunner: yaw from dead aft, pitch, target */ tyaw = 0; tpitch = 0; tT = 0; tI = 0; tthink = 0; tfoe: Plane | null = null; twait = 0; /** high-G strain, 1 = blacked out */ strain = 0; look = [0, 0]; scarf: Scarf | null = null; stealth = 0; xray = 0; smoke = 0; smokeT = 0; minesLeft = 0; mineT = 0; reveal = 0; kills = 0; deaths = 0; hitFlash = 0; safe = 0; lastHit: Plane | null = null; lastHitT = 0; /** the latest blow: what it struck, with what, and from where */ blow: { part?: Part; gun?: Gun['kind']; from: THREE.Vector3 | null } = { from: null }; dying = 0; propA = 0; fxT = 0; carveT = 0; inCloud = false; tips = [new THREE.Vector3(), new THREE.Vector3()]; tipOn = false; seen = new Map<Plane, { t: number; v: boolean }>();
  stock: Record<Power, number> = { missile: 0, smoke: 0, mine: 0, stealth: 0, xray: 0 };
  ctl: Controls = { aim: new THREE.Vector3(0, 0, -1), throttle: .9, boost: false, roll: 0, yaw: 0 };
  constructor(public g: Game, public spec: Spec, public side: Side, public name: string, public slot: number, public isPlayer: boolean) { this.body = new Body(spec); this.vis = g.models.plane(spec.id); this.hull = spec.hull; this.armor = spec.armor; this.rack = spec.gun.mag ?? 0; const h = this.vis.parts.head; if (h) { this.scarf = new Scarf(h.position.clone().add(new THREE.Vector3(.03, .02, .08)), isPlayer ? 0 : slot + side * 3); this.vis.root.add(this.scarf.mesh); } g.group.add(this.vis.root); }
}
interface Bullet { p: THREE.Vector3; v: THREE.Vector3; life: number; by: Plane; g: Gun; tracer: boolean }
interface Missile { p: THREE.Vector3; v: THREE.Vector3; t: number; by: Plane; target: Plane | null; obj: THREE.Object3D }
interface Mine { p: THREE.Vector3; t: number; by: Plane; obj: THREE.Object3D }
export interface Opts { plane: PlaneId; diff: Difficulty; perSide: number; tickets: number; seed: number }
export class Game {
  group = new THREE.Group(); fx = new Particles(); planes: Plane[] = []; player!: Plane; pickups!: Pickups; diff = DIFF.veteran; order: Order = 'free'; playerTarget: Plane | null = null; tickets = [20, 20]; time = 0; over: null | 'victory' | 'defeat' = null;
  wrecks: Wreck[] = []; lastFate?: Fate; bullets: Bullet[] = []; missiles: Missile[] = []; mines: Mine[] = []; smokeBalls: { p: THREE.Vector3; r: number; life: number }[] = []; feed: { t: number; a: string; as: Side; b: string; bs: Side; how: string }[] = []; msgs: { t: number; text: string; color: string }[] = [];
  stats = { shots: 0, hits: 0, armor: 0 }; hitMark = 0; killMark = 0; shake = 0; rattle = new Rattle(); autopilot = false; onSound: (k: string, p?: THREE.Vector3, v?: number, vel?: THREE.Vector3) => void = () => {}; maxSide = 5; hunted: [boolean, boolean] = [false, false];
  constructor(public engine: Engine, public models: Models, public terrain: Terrain) { engine.scene.add(this.group); }
  sound(k: string, p?: THREE.Vector3, v = 1, vel?: THREE.Vector3) { this.onSound(k, p, v, vel); }
  private specks = new THREE.Group(); private warm = 0;
  private passed = new WeakMap<object, number>();
  say(text: string, color = '#f3ead6') { this.msgs.push({ t: this.time, text, color }); if (this.msgs.length > 4) this.msgs.shift(); }
  start(o: Opts) {
    this.engine.scene.remove(this.group); this.group = new THREE.Group(); this.engine.scene.add(this.group); this.planes = []; for (const w of this.wrecks) w.clear(); this.wrecks = []; this.lastFate = undefined; this.bullets = []; this.missiles = []; this.mines = []; this.smokeBalls = []; this.feed = []; this.msgs = []; this.fx.list = []; this.time = 0; this.over = null; this.order = 'free'; this.playerTarget = null; this.stats = { shots: 0, hits: 0, armor: 0 }; this.rattle.clear(); this.engine.smear.set(0, 0); this.engine.xray = 0; this.engine.rush = this.engine.black = this.engine.red = 0; this.hunted = [false, false];
    this.diff = DIFF[o.diff]; this.tickets = [o.tickets, o.tickets]; const ps = ROSTER[o.plane].side, ids: PlaneId[][] = [['camel', 'se5a', 'spad', 'bristol'], ['dr1', 'albatros', 'd7']]; let seed = o.seed * 131;
    for (const side of [0, 1] as Side[]) for (let i = 0; i < o.perSide; i++) {
      const me = side === ps && i === 0, id = me ? o.plane : ids[side][i % ids[side].length], p = new Plane(this, ROSTER[id], side, me ? 'You' : PILOTS[side][i % 10], i, me); const s = this.diff.skill, t = side === ps ? .55 : Math.random(); p.brain = new Brain(p, s[0] + (s[1] - s[0]) * t, seed++); if (me) this.player = p; this.planes.push(p); this.spawn(p, true);
      if (!me) for (const k of POWERS) if (Math.random() < .28) p.stock[k] = 1;
    }
    this.player.stock.missile = 2; this.player.stock.smoke = 1; this.pickups = new Pickups(this, o.seed); this.group.add(this.pickups.group);
    this.warm = 4; this.specks.clear(); for (const id of new Set(this.planes.map(p => p.spec.id))) this.specks.add(this.models.kit(id).warm()); this.group.add(this.specks);
  }
  spawn(p: Plane, first = false) {
    const s = p.side === 0 ? -1 : 1, z = CENTER + (p.slot - 2.5) * 75 + (first ? 0 : (Math.random() - .5) * 3000), x = CENTER + s * (first ? 1500 : 3000 + Math.random() * 500) - s * (p.slot % 2) * 40; A.set(x, first ? 820 + p.slot * 14 : 750 + Math.random() * 500, z); B.set(-s, 0, 0);
    for (let i = 0; i < 20 && this.engine.densityAt(A.x, A.y, A.z) > .1; i++) A.y += 80; A.y = Math.min(A.y, 2300);
    p.body.place(A, B, 62); p.hull = p.spec.hull; p.armor = p.spec.armor; p.alive = true; p.dying = 0; p.heat = 0; p.jam = false; Object.assign(p.body.parts, whole()); p.strain = 0; p.rack = p.spec.gun.mag ?? 0; p.tfoe = null; p.tyaw = p.tpitch = 0; p.stealth = p.xray = p.smoke = p.minesLeft = 0; p.safe = first ? 0 : 3; p.lastHit = null; p.vis.root.visible = true; p.vis.setGhost(1); p.tipOn = false; p.ctl.aim.copy(B); p.seen.clear(); p.brain?.reset();
  }
  /** The last two aircraft of a side are reported to the other side, cloud or not. Stealth still hides them. */
  tracked(p: Plane) { return this.hunted[p.side] && p.alive && p.stealth <= 0; }
  /** Can `a` see `b`? Cached briefly because it marches the cloud field. */
  canSee(a: Plane, b: Plane) {
    let c = a.seen.get(b); if (c && this.time - c.t < .2) return c.v; if (!c) a.seen.set(b, c = { t: 0, v: false }); c.t = this.time + Math.random() * .06;
    const d = a.body.pos.distanceTo(b.body.pos); if (b.stealth > 0 && b.reveal <= 0) return c.v = d < 45; if (a.xray > 0) return c.v = true;
    for (const s of this.smokeBalls) { A.subVectors(b.body.pos, a.body.pos); const t = clamp(B.subVectors(s.p, a.body.pos).dot(A) / A.lengthSq(), 0, 1); if (B.copy(a.body.pos).addScaledVector(A, t).distanceToSquared(s.p) < s.r * s.r) return c.v = false; }
    return c.v = this.engine.lineOfSight(a.body.pos, b.body.pos) > .22;
  }
  use(p: Plane, k: Power): boolean {
    if (!p.alive || p.stock[k] <= 0) { if (p.isPlayer) this.sound('empty'); return false; }
    if (k === 'missile') {
      this.launch(p); } else if (k === 'smoke') { p.smoke = 7; this.sound('smoke', p.body.pos); } else if (k === 'mine') { p.minesLeft = 4; p.mineT = 0; } else if (k === 'stealth') { p.stealth = 11; p.reveal = 0; this.sound('stealth', p.body.pos); } else { p.xray = 15; if (p.isPlayer) this.sound('xray'); }
    p.stock[k]--; return true;
  }
  private launch(p: Plane) {
      const t = this.lock(p); const obj = this.models.prop('rocket').clone(); obj.scale.setScalar(1.6); this.group.add(obj); const b = p.body; A.copy(b.pos).addScaledVector(b.up, p.spec.gun.mag ? -.62 : -1.1).addScaledVector(b.right, (p.gunI++ % 2 ? 1 : -1) * (p.spec.gun.mag ? 2 : 1.6));
      this.missiles.push({ p: A.clone(), v: b.vel.clone().addScaledVector(b.fwd, 35), t: 0, by: p, target: t, obj }); this.sound('launch', b.pos); if (t?.isPlayer) this.say('Rocket incoming! Break for cloud', '#ff7a4d');
  }
  lock(p: Plane) { let best: Plane | null = null, bs = .9; for (const e of this.planes) if (e.alive && e.side !== p.side && this.canSee(p, e)) { A.subVectors(e.body.pos, p.body.pos); const d = A.length(); if (d > 1100) continue; const c = A.divideScalar(d).dot(p.body.fwd) - d / 9000; if (c > bs) { bs = c; best = e; } } return best; }
  damage(p: Plane, n: number, by: Plane | null, how: string, at?: THREE.Vector3, part?: Part, gun?: Gun['kind']) {
    if (!p.alive || p.dying > 0 || p.safe > 0) return; if (by && !by.isPlayer && p.isPlayer) n *= this.diff.dmg; if (by && !by.isPlayer && !p.isPlayer) n *= .95; const soak = Math.min(p.armor, n * .88); p.armor -= soak; p.hull -= n - soak; p.hitFlash = 1; if (!part && at) { D.subVectors(at, p.body.pos).applyQuaternion(Q2.copy(p.body.q).invert()); part = zone(D.x * .5, D.z, 0, Math.random()); } p.blow.part = part; p.blow.gun = gun; p.blow.from = at ? (p.blow.from ?? new THREE.Vector3()).copy(at) : null; if (part) this.hurtPart(p, part, n - soak, soak); if (by) { p.lastHit = by; p.lastHitT = this.time; p.brain?.hitBy(by); }
    if (by?.isPlayer) { this.hitMark = 1; if (how === 'guns') this.stats.hits++; } if (p.isPlayer) { this.engine.hurt = Math.min(1, this.engine.hurt + n / 40); this.shake = Math.min(1, this.shake + n / 45); if (how !== 'guns' && how !== 'turret') this.sound('hurt'); if (how !== 'lost' && !this.autopilot) this.engine.lens.splash(n, n > soak + 1.5); } else if (at) this.sound('hit', at, .7);
    if (p.hull <= 0) this.kill(p, by ?? (this.time - p.lastHitT < 9 ? p.lastHit : null), how);
  }
  private hurtPart(p: Plane, k: Part, through: number, soaked: number) {
    const was = wear(p.body.parts, k, through, soaked), now = p.body.parts[k]; if (!p.isPlayer) return; const s = k === 'guns' ? 's' : '';
    if (was > .12 && now <= .12) { this.say(k === 'engine' ? 'Engine is dying' : `${PART_NAME[k]} wrecked`, '#ff5b3d'); this.sound('part'); } else if (was > .55 && now <= .55) { this.say(`${PART_NAME[k]} damaged${k === 'engine' ? ': losing power' : k === 'tail' ? ': sluggish controls' : k === 'guns' ? ': firing slower' : ': pulling to that side'}`, '#ffb35c'); this.sound('part'); } void s;
  }
  kill(p: Plane, by: Plane | null, how: string) {
    const at = p.body.pos, plan = decide({ how, gun: p.blow.gun, part: p.blow.part, parts: p.body.parts, agl: at.y - this.terrain.height(at.x, at.z), last: this.lastFate }, Math.random); this.lastFate = plan.fate;
    p.hull = 0; p.deaths++; this.tickets[p.side] = Math.max(0, this.tickets[p.side] - 1); if (by && by !== p) by.kills++; this.feed.push({ t: this.time, a: by ? by.name : '', as: by ? by.side : p.side, b: p.name, bs: p.side, how }); if (this.feed.length > 5) this.feed.shift();
    if (by?.isPlayer) { this.killMark = 1; this.say(`${p.name} ${FATE_TEXT[plan.fate]}${how === 'ground' ? '' : '. Grab the armor!'}`, '#ffcf6b'); this.sound('kill'); }
    this.wrecks.push(new Wreck(this, plan, p.spec, p.body, plan.fate === 'burst' ? p.blow.from : null, p)); if (this.wrecks.length > 9) this.wrecks.shift()!.clear(); if (how !== 'ground') this.pickups.drop(p.body.pos); p.alive = false; p.vis.root.visible = false; p.respawn = p.isPlayer ? 5 : 7 + Math.random() * 5; p.smoke = p.stealth = p.xray = 0; if (p.isPlayer) this.engine.xray = 0;
    if (!this.hunted[p.side] && this.tickets[p.side] <= 2 && this.tickets[p.side] > 0) { this.hunted[p.side] = true; if (p.side === this.player.side) this.say('Down to our last two: the enemy knows where we are', '#ff7a4d'); else this.say('Last two enemies are marked on your map', '#8fc7ff'); }
    if (!this.over && this.tickets[p.side] === 0 && !this.planes.some(q => q.side === p.side && q.alive)) { this.over = p.side === this.player.side ? 'defeat' : 'victory'; this.sound(this.over); }
  }
  explode(p: THREE.Vector3, s: number, key = 'boom') {
    this.engine.flash(p, 150 * s, new THREE.Color(26, 13, 4.5), .55); this.fx.emit({ p, life: .22, size: 26 * s, grow: 40 * s, color: [1, .7, .35], kind: 1, em: 26 }); const n = Math.round(16 * s);
    for (let i = 0; i < n; i++) { A.randomDirection().multiplyScalar(8 + Math.random() * 20 * s); this.fx.emit({ p: B.copy(p).addScaledVector(A, .1), v: A, life: 1.3 + Math.random() * 1.8, size: 3 * s, grow: (10 + Math.random() * 7) * s, color: [.17, .145, .125], a: .82, em: 16, drag: 1.9 }); }
    for (let i = 0; i < 22 * s; i++) { A.randomDirection().multiplyScalar(40 + Math.random() * 80); this.fx.emit({ p, v: A, life: .4 + Math.random() * .7, size: .16, color: [1, .62, .25], kind: 2, em: 30, drag: 1.6, len: 2.4 }); }
    this.sound(key, p, key === 'boom' ? s : 1); this.jolt(p, Math.min(1, s * 1.2));
  }
  /** shake the view for something violent at p */
  jolt(p: THREE.Vector3, k: number) { this.shake = Math.min(1, this.shake + clamp(1 - p.distanceTo(this.engine.camera.position) / 260, 0, 1) * .8 * k); }
  /** the falling remains of a plane, while there are any */
  wreckOf(p: Plane) { return this.wrecks.findLast(w => w.owner === p && !w.done); }
  private splash(p: THREE.Vector3, r: number, dmg: number, by: Plane, how: string) { for (const q of this.planes) if (q.alive && (q.side !== by.side)) { const d = q.body.pos.distanceTo(p); if (d < r) this.damage(q, dmg * (1 - .6 * d / r), by, how, p); } }
  update(dt: number) {
    const n = Math.max(1, Math.ceil(dt / (1 / 80))), h = dt / n; for (let i = 0; i < n; i++) this.step(h); for (let i = this.wrecks.length - 1; i >= 0; i--) { this.wrecks[i].update(dt, this.engine.camera.position); if (this.wrecks[i].done) this.wrecks.splice(i, 1); }
    this.passes(dt); this.rattle.update(dt); this.engine.smear.multiplyScalar(Math.exp(-dt * 8));
    this.fx.update(dt, this.engine.windVel); this.pickups.update(dt, this.time); this.visuals(dt);
    { const P = this.player, q = P.body.pos, d = P.alive ? this.engine.densityAt(q.x, q.y, q.z) : 0; P.inCloud = d > (P.inCloud ? .1 : .22); { const s = P.alive ? P.strain : 0, neg = P.alive && P.body.gload < -1.7 ? 1 : 0; this.engine.black += ((neg ? 0 : s) - this.engine.black) * damp(9, dt); this.engine.red += (neg * Math.max(.25, s) - this.engine.red) * damp(4, dt); } this.engine.rush += ((P.alive && !P.body.spinning ? P.body.dive : 0) - this.engine.rush) * damp(3, dt); }
    this.hitMark = Math.max(0, this.hitMark - dt * 5); this.killMark = Math.max(0, this.killMark - dt * 1.2); this.shake = Math.max(0, this.shake - dt * 1.9); this.engine.hurt = Math.max(0, this.engine.hurt - dt * 1.3); const x = this.player.alive && this.player.xray > 0 ? clamp(this.player.xray, 0, 1) : 0; this.engine.xray += (x - this.engine.xray) * damp(5, dt);
  }
  private step(dt: number) {
    this.time += dt; for (let i = this.smokeBalls.length - 1; i >= 0; i--) if ((this.smokeBalls[i].life -= dt) <= 0) this.smokeBalls.splice(i, 1);
    for (const p of this.planes) {
      if (!p.alive) { if (this.over) continue; const reserve = this.tickets[p.side] - this.planes.filter(q => q.side === p.side && q.alive).length; if ((p.respawn -= dt) <= 0 && (reserve > 0)) this.spawn(p); continue; }
      const b = p.body; if (!p.isPlayer || this.autopilot) p.brain!.step(dt); b.limp = smooth(.82, 1, p.strain); b.step(p.ctl, dt); p.strain = clamp(p.strain + (b.spinning ? -.45 : strainRate(b.gload)) * dt, 0, 1);
      p.safe -= dt; p.hitFlash = Math.max(0, p.hitFlash - dt * 6); p.stealth = Math.max(0, p.stealth - dt); p.xray = Math.max(0, p.xray - dt); p.reveal = Math.max(0, p.reveal - dt); this.guns(p, dt); if (p.spec.turret) this.turret(p, dt);
      if (p.smoke > 0) { p.smoke -= dt; if ((p.smokeT -= dt) <= 0) { p.smokeT = .055; A.copy(b.pos).addScaledVector(b.fwd, -4); if (Math.random() < .3) this.smokeBalls.push({ p: A.clone(), r: 20, life: 13 }); this.fx.emit({ p: A, v: B.copy(b.vel).multiplyScalar(.12).add(C.randomDirection().multiplyScalar(2.2)), life: 12 + Math.random() * 3, size: 2.5, grow: 21, color: [.82, .81, .78], a: .62, drag: .9, soft: 5 }); } }
      if (p.minesLeft > 0 && (p.mineT -= dt) <= 0) { p.mineT = .5; p.minesLeft--; const obj = this.models.prop('mine').clone(); obj.scale.setScalar(2.4); obj.position.copy(b.pos); this.group.add(obj); this.mines.push({ p: A.copy(b.pos).addScaledVector(b.fwd, -9).clone(), t: 0, by: p, obj }); this.sound('mine', b.pos); }
      const gh = this.terrain.height(b.pos.x, b.pos.z); if (b.pos.y < gh + 1.6) { this.kill(p, this.time - p.lastHitT < 9 ? p.lastHit : null, 'ground'); continue; }
      const R = Math.hypot(b.pos.x - CENTER, b.pos.z - CENTER); if (p.isPlayer && (R > ARENA + 900 || b.pos.y > 3300)) this.damage(p, dt * 9, null, 'lost');
      for (const q of this.planes) if (q !== p && q.alive && p.alive && p.slot + p.side * 100 < q.slot + q.side * 100 && b.pos.distanceToSquared(q.body.pos) < 36 && p.safe <= 0 && q.safe <= 0) { const side = A.subVectors(q.body.pos, b.pos).dot(b.right) > 0 ? 1 : 0; this.damage(p, 65, q, 'ram', undefined, side ? 'wingR' : 'wingL'); this.damage(q, 65, p, 'ram', undefined, A.dot(q.body.right) < 0 ? 'wingR' : 'wingL'); A.subVectors(b.pos, q.body.pos).normalize(); b.pos.addScaledVector(A, 4); q.body.pos.addScaledVector(A, -4); }
    }
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const s = this.bullets[i], me = this.player; s.life -= dt; A.copy(s.v).multiplyScalar(dt); let dead = s.life <= 0;
      for (const q of this.planes) { if (dead || !q.alive || q === s.by || q.side === s.by.side) continue; B.subVectors(q.body.pos, s.p); const near = B.lengthSq(); if (near > 2500) continue; C.copy(q.body.vel).multiplyScalar(-dt).add(A); const t = clamp(B.dot(C) / C.lengthSq(), 0, 1), r = (s.by.isPlayer && s.g.kind !== 'turret' ? 3.7 : 3) + s.g.wide; if (B.addScaledVector(C, -t).lengthSq() < r * r) { Q2.copy(q.body.q).invert(); D.copy(B).negate().applyQuaternion(Q2); const dz = C.applyQuaternion(Q2).normalize().z, part = zone(D.x, D.z, dz, Math.random()); HIT.copy(s.p).addScaledVector(A, t); if (q === me && q.safe <= 0 && q.dying <= 0) this.struck(q, part, s.g, B); this.damage(q, s.g.dmg, s.by, s.g.kind === 'turret' ? 'turret' : 'guns', HIT, part, s.g.kind); if (s.g.burst) this.explode(HIT, s.g.burst, 'burst'); this.sparks(HIT, q); dead = true; } }
      if (!dead && me.alive && s.by !== me) { REL.copy(A).addScaledVector(me.body.vel, -dt); OFF.subVectors(s.p, me.body.pos); const w = closest(OFF.x, OFF.y, OFF.z, REL.x, REL.y, REL.z); if (w.t >= 0 && w.t < 1 && w.d < NEAR_ROUND) { OFF.addScaledVector(REL, w.t); this.whizz(OFF, REL.divideScalar(dt), w.d, s.g); } }
      s.p.add(A); s.v.y -= 6 * dt; if (dead && s.life <= 0 && s.g.kind === 'cannon') this.fx.emit({ p: s.p, v: B.set(0, 1, 0), life: 1.6, size: 1.2, grow: 5, color: [.2, .18, .17], a: .7, em: 5, drag: 2 }); if (!dead && s.p.y < 260 && s.p.y < this.terrain.height(s.p.x, s.p.z)) { dead = true; if (Math.random() < .5) this.fx.emit({ p: s.p, v: B.set(0, 5, 0), life: .8, size: .6, grow: 3, color: [.25, .19, .13], a: .6, drag: 2 }); } if (dead) this.bullets.splice(i, 1);
    }
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i]; m.t += dt; if (m.target && (!m.target.alive || (Math.floor(m.t * 5) !== Math.floor((m.t - dt) * 5) && !this.canSee({ ...m.by, body: { pos: m.p } as any, seen: new Map(), xray: 0 } as any, m.target)))) m.target = null;
      const sp = Math.min(ROCKET.speed, m.v.length() + 95 * dt); A.copy(m.v).normalize(); if (m.target && (m.t > ROCKET.guide || (m.t > .3 && B.subVectors(m.target.body.pos, m.p).normalize().dot(A) < ROCKET.cone))) m.target = null; if (m.target && m.t > .22) { const d = m.target.body.pos.distanceTo(m.p); B.copy(m.target.body.pos).addScaledVector(m.target.body.vel, d / 190).sub(m.p).normalize(); const an = A.angleTo(B); if (an > .001) A.lerp(B, Math.min(1, ROCKET.turn * dt / an)).normalize(); } m.v.copy(A).multiplyScalar(sp); m.p.addScaledVector(m.v, dt);
      this.fx.emit({ p: B.copy(m.p).addScaledVector(A, -2), v: C.copy(m.v).multiplyScalar(.1), life: 1.7, size: .8, grow: 4.2, color: [.7, .68, .66], a: .5, em: 6, drag: 2 }); m.obj.position.copy(m.p); m.obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), A);
      let hit = m.t > 7 || m.p.y < this.terrain.height(m.p.x, m.p.z); for (const q of this.planes) if (q.alive && q.side !== m.by.side && q.body.pos.distanceToSquared(m.p) < ROCKET.fuse ** 2) hit = true; if (hit) { this.explode(m.p, .8); this.engine.carve(m.p, 45, 5); this.splash(m.p, 24, 92, m.by, 'rocket'); this.group.remove(m.obj); this.missiles.splice(i, 1); }
    }
    for (let i = this.mines.length - 1; i >= 0; i--) { const m = this.mines[i]; m.t += dt; m.p.y -= 1.4 * dt; m.obj.position.copy(m.p); m.obj.rotation.y += dt * .4; let go = m.t > 55; if (m.t > .9) for (const q of this.planes) if (q.alive && q.side !== m.by.side && q.body.pos.distanceToSquared(m.p) < 27 * 27) go = true; if (go) { this.explode(m.p, 1.1); this.engine.carve(m.p, 60, 6); this.splash(m.p, 48, 95, m.by, 'mine'); this.group.remove(m.obj); this.mines.splice(i, 1); } }
  }
  private sparks(p: THREE.Vector3, q: Plane) { for (let i = 0; i < 5; i++) this.fx.emit({ p, v: A.randomDirection().multiplyScalar(20).add(q.body.vel), life: .22, size: .07, color: [1, .75, .4], kind: 2, em: 16, len: .9 }); this.fx.emit({ p, v: q.body.vel, life: .35, size: .35, grow: 1.6, color: q.armor > 0 ? [.6, .58, .52] : [.2, .16, .12], a: .6, drag: 3 }); A.copy(this.engine.camera.position); }
  private shoot(p: Plane, G: Gun, from: THREE.Vector3, dir: THREE.Vector3, spread: number, n: number) {
    this.bullets.push({ p: from.clone(), v: B.randomDirection().multiplyScalar(spread).add(dir).normalize().multiplyScalar(G.vel).add(p.body.vel).clone(), life: G.reach / G.vel, by: p, g: G, tracer: n % G.every === 0 });
    this.puff(p, G, from, dir); if (p.isPlayer && G.kind !== 'turret') this.rattle.recoil(G.kick);
    const big = G.burst ? 1.7 : G.kind === 'heavy' ? 1.35 : 1; this.fx.once(C.copy(from).addScaledVector(dir, .5), .9 * big, C, [1, .72, .35, 1], 1, 14 * big); this.sound('gun_' + G.kind, p.body.pos, p.isPlayer ? 1 : .6);
  }
  /** Powder smoke at the muzzle: a wisp for a machine gun, a rolling cloud for a cannon. */
  private puff(p: Plane, G: Gun, from: THREE.Vector3, dir: THREE.Vector3) {
    if (from.distanceToSquared(this.engine.camera.position) > 1.2e6) return; const k = G.puff, n = k > .5 ? Math.round(12 * k) : k > .3 ? 3 : 1;
    for (let i = 0; i < n; i++) { const u = n > 1 ? i / (n - 1) : Math.random() * .5; this.fx.emit({ p: OFF.copy(from).addScaledVector(dir, .2 + u * k), v: REL.randomDirection().multiplyScalar(1 + 3.5 * k).addScaledVector(dir, (5 + 24 * u) * (.4 + k)).addScaledVector(p.body.vel, .92), life: (.5 + 1.5 * k) * (.75 + Math.random() * .5), size: .22 + .75 * k, grow: .9 + 4.4 * k * (.8 + Math.random() * .4), color: [.56, .54, .51], a: .5 + .42 * k, em: 2 + 5 * k, drag: 2.2, soft: .4 }); }
  }
  /** A round has struck the player: what it hit decides the sound. `off` points from the round to the plane. */
  private struck(q: Plane, part: Part | null | undefined, G: Gun, off: THREE.Vector3) {
    const b = q.body, shell = G.kick >= .25, v = clamp(.6 + G.dmg / 25, .6, 1.1), metal = part === 'engine' || part === 'guns' || (q.armor > 0 && Math.random() < .3);
    this.sound(metal ? 'hit_metal' : part === 'wingL' || part === 'wingR' || part === 'tail' ? 'hit_canvas' : 'hit_wood', HIT, v); if (metal && Math.random() < .3) this.sound('ricochet', HIT, .8, b.right); if (shell) this.sound('hit_shell', HIT, clamp(.5 + G.dmg / 120, .5, 1.2));
    const l = off.length() || 1; this.rattle.shove(off.dot(b.right) / l, off.dot(b.up) / l, clamp(.1 + G.dmg / 110, .1, .9));
  }
  /** Streak the picture along the way something moved across the view. */
  private smear(off: THREE.Vector3, vel: THREE.Vector3, k: number) {
    const e = this.engine.camera.matrixWorld.elements, x = vel.x * e[0] + vel.y * e[1] + vel.z * e[2], y = -(vel.x * e[4] + vel.y * e[5] + vel.z * e[6]), z = Math.abs(vel.x * e[8] + vel.y * e[9] + vel.z * e[10]), ox = off.x * e[0] + off.y * e[1] + off.z * e[2], oy = -(off.x * e[4] + off.y * e[5] + off.z * e[6]), o = Math.hypot(ox, oy) || 1, sx = x + ox / o * z, sy = y + oy / o * z, l = Math.hypot(sx, sy) || 1;
    if (k > this.engine.smear.length()) this.engine.smear.set(sx / l * k, sy / l * k);
  }
  /** A round goes past the player without hitting. off: where it was at its closest, vel: relative to the player. */
  private whizz(off: THREE.Vector3, vel: THREE.Vector3, d: number, G: Gun) {
    const k = nearRound(d), shell = G.kick >= .25, b = this.player.body; this.sound(shell ? 'whizz_shell' : 'whizz', D.copy(b.pos).add(off), .3 + .7 * k, vel);
    this.rattle.shove(-off.dot(b.right) / (d || 1), -off.dot(b.up) / (d || 1), k * (shell ? .3 : .09)); this.smear(off, vel, k * (shell ? .05 : .02));
  }
  /** Aircraft and rockets tearing past the player: buffeting, blur and a rush of air. */
  private passes(dt: number) {
    const P = this.player, b = P.body; if (!P.alive) return; const near = (key: object, pos: THREE.Vector3, v: THREE.Vector3, size: number) => {
      OFF.subVectors(pos, b.pos); if (OFF.lengthSq() > 250 * 250) return; REL.subVectors(v, b.vel); const sp = REL.length(), w = closest(OFF.x, OFF.y, OFF.z, REL.x, REL.y, REL.z), now = nearPlane(OFF.length(), sp) * size;
      if (now > .01) { const s = now * Math.sqrt(dt * 60) * .5; this.rattle.shove((Math.random() - .5) * 2, (Math.random() - .5) * 2, s); this.smear(OFF, REL, now * .06); }
      if (w.t > 0 && w.t < .16 && this.time - (this.passed.get(key) ?? -9) > 1.2) { const k = nearPlane(w.d, sp) * size; if (k > .05) { this.passed.set(key, this.time); OFF.addScaledVector(REL, w.t).divideScalar(w.d || 1); this.rattle.shove(-OFF.dot(b.right), -OFF.dot(b.up), k * .5); this.sound('pass', D.copy(pos).addScaledVector(REL, w.t), .35 + .75 * k, REL); } }
    };
    for (const q of this.planes) if (q !== P && q.alive) near(q, q.body.pos, q.body.vel, 1); for (const m of this.missiles) if (m.by !== P) near(m, m.p, m.v, .7);
  }
  private guns(p: Plane, dt: number) {
    const G = p.spec.gun, ok = p.body.parts.guns, b = p.body; p.gunT -= dt;
    if (G.mag) { // rockets: one at a time, and a slow reload
      if (p.rack < G.mag && (p.rackT -= dt * (.5 + .5 * ok) * (p.isPlayer && !this.autopilot ? 1 : .45)) <= 0) { p.rack++; p.rackT = G.reload!; if (p.isPlayer) this.sound('reload'); }
      if (p.trigger && p.gunT <= 0) { if (p.rack > 0) { if (p.rack === G.mag) p.rackT = G.reload!; p.rack--; p.gunT = p.isPlayer ? 1 / G.rof : 3; p.reveal = .9; this.launch(p); this.puff(p, G, A.copy(b.pos).addScaledVector(b.up, -.62).addScaledVector(b.right, p.gunI % 2 ? 2 : -2), D.copy(b.fwd).negate()); if (p.isPlayer) this.rattle.recoil(G.kick); } else { p.gunT = .5; if (p.isPlayer) this.sound('empty'); } } return;
    }
    if (!p.trigger || p.jam) { p.heat = Math.max(0, p.heat - dt * G.cool * (p.jam ? 1.2 : 1)); if (p.jam && p.heat <= .12) p.jam = false; return; }
    while (p.gunT <= 0) {
      p.gunT = Math.max(p.gunT, -.05) + 1 / (G.rof * (.45 + .55 * ok)); p.heat += G.heat * (1.5 - .5 * ok); if (p.heat >= 1) { p.jam = true; if (p.isPlayer) this.sound('jam'); } const m = G.muzzle[p.gunI++ % G.muzzle.length]; A.set(m[0], m[1], m[2]).applyQuaternion(b.q).add(b.pos);
      D.copy(b.pos).addScaledVector(b.fwd, 330).sub(A).normalize(); p.reveal = .9; if (p.isPlayer) this.stats.shots++; this.shoot(p, G, A, D, G.spread * (1.8 - .8 * ok), p.gunI);
      if (p.jam) break;
    }
  }
  /** The rear gunner picks the nearest enemy in reach and swings round to it. The wings, tail and pilot limit where the guns can point. */
  private turret(p: Plane, dt: number) {
    const G = p.spec.turret!, b = p.body, skill = p.isPlayer ? .6 : p.brain!.skill, at = p.vis.parts.tguns?.position; p.tT -= dt; p.twait -= dt; const o = at ? GUN.copy(at) : GUN.set(0, .95, 1.4); o.applyQuaternion(b.q).add(b.pos); Q2.copy(b.q).invert();
    if ((p.tthink -= dt) <= 0) { p.tthink = .25; let bd = G.reach; const was = p.tfoe; p.tfoe = null; if (p.stealth <= 0) for (const e of this.planes) if (e.alive && e.side !== p.side) { const d = e.body.pos.distanceTo(b.pos); if (d < bd && this.canSee(p, e)) { D.subVectors(e.body.pos, o).applyQuaternion(Q2).normalize(); if (this.arc(D)) { bd = d; p.tfoe = e; } } } if (p.tfoe && p.tfoe !== was) p.twait = .35 + (1 - skill) * .5; }
    const T = p.tfoe; let y = 0, x = .12, hot = false; if (T?.alive) { const tof = T.body.pos.distanceTo(o) / G.vel; D.copy(T.body.vel).sub(b.vel).multiplyScalar(tof).add(T.body.pos).sub(o).applyQuaternion(Q2).normalize(); y = Math.atan2(D.x, D.z); x = Math.asin(clamp(D.y, -1, 1)); hot = this.arc(D); }
    const turn = (T ? 2.6 : 1.2) * dt; let e = y - p.tyaw; e -= Math.round(e / 6.28318) * 6.28318; p.tyaw += clamp(e, -turn, turn); p.tyaw -= Math.round(p.tyaw / 6.28318) * 6.28318; p.tpitch = Math.max(-.33, p.tpitch + clamp(x - p.tpitch, -turn, turn));
    if (p.twait < -(1.1 + skill * .7)) p.twait = .5 + (1 - skill) * .6; if (!hot || p.twait > 0 || b.spinning || Math.abs(e) > .07 || Math.abs(x - p.tpitch) > .07) return;
    if (p.tT <= 0) { p.tT = 1 / (G.rof * (.45 + .55 * b.parts.guns)); D.set(Math.sin(p.tyaw) * Math.cos(p.tpitch), Math.sin(p.tpitch), Math.cos(p.tyaw) * Math.cos(p.tpitch)); C.copy(D).multiplyScalar(1.27); C.addScaledVector(HIT.set(Math.cos(p.tyaw), 0, -Math.sin(p.tyaw)), p.tI++ % 2 ? .075 : -.075); D.applyQuaternion(b.q); GUN.add(C.applyQuaternion(b.q)); this.shoot(p, G, GUN.clone(), D.clone(), G.spread + (1 - skill) * .02, p.tI); p.reveal = .9; }
  }
  private arc(l: THREE.Vector3) { return l.y > -.32 && !(l.z < -.45 && l.y < .5) && !(l.z > .93 && l.y < .1 && Math.abs(l.x) < .1); }
  /** Pilot looks where the fight is, leans with the stick, sags under G; the scarf streams behind. */
  private crew(p: Plane, dt: number) {
    const b = p.body, P = p.vis.parts, T = p.isPlayer ? this.playerTarget : p.brain?.target; Q2.copy(b.q).invert(); if (T?.alive && T.body.pos.distanceTo(b.pos) < 900 && (p.isPlayer || p.brain!.lostFor === 0)) D.subVectors(T.body.pos, b.pos); else D.copy(p.ctl.aim); D.applyQuaternion(Q2).normalize();
    const k = damp(5, dt); let y = Math.atan2(-D.x, -D.z); if (Math.abs(y) > 2.7) y = Math.sign(p.look[0] || y) * 1.5; p.look[0] += (clamp(y, -1.45, 1.45) - p.look[0]) * k; p.look[1] += (clamp(Math.asin(clamp(D.y, -1, 1)), -.45, .75) - p.strain * .7 - p.look[1]) * k;
    const j = (Math.sin(this.time * 31 + p.slot) + Math.sin(this.time * 47)) * .004 * (1 + b.dive * 3); P.head?.rotation.set(p.look[1] + j, p.look[0], -b.input.z * .12); if (P.torso) { P.torso.quaternion.copy(P.torso.userData.rest); P.torso.rotateZ(-b.input.z * .05); P.torso.rotateX(-clamp((b.gload - 1) * .012, -.05, .07)); }
    if (p.scarf) { A.copy(b.vel).multiplyScalar(-1).applyQuaternion(Q2); A.z += 14 * b.throttle; B.set(b.rate.x, -b.rate.y, -b.rate.z); C.set(0, -9.8, 0).applyQuaternion(Q2); p.scarf.update(dt, A, B, C); }
  }
  private visuals(dt: number) {
    if (this.warm > 0) { this.specks.position.copy(this.player.body.pos); if (--this.warm === 0) this.group.remove(this.specks); }
    const cam = this.engine.camera.position, E = this.engine;
    for (const s of this.bullets) if (s.tracer) { A.copy(s.v).normalize().multiplyScalar(s.g.tracer[1]); this.fx.once(s.p, s.g.tracer[0], A, s.by.side === this.player.side ? [1, .72, .3, 1] : [.55, 1, .45, 1], 2, 24); }
    for (const p of this.planes) {
      if (!p.alive) continue; const b = p.body, V = p.vis, d = b.pos.distanceTo(cam); V.root.position.copy(b.pos); V.root.quaternion.copy(b.q); const far = d > 220; V.hi.visible = !far; V.lo.visible = far;
      const P = V.parts, i = b.input, near = d < 140; if (near) this.crew(p, dt); if (p.scarf) p.scarf.mesh.visible = near && p.stealth <= 0; p.propA += dt * (14 + 16 * b.throttle) * (.25 + .75 * b.parts.engine); if (!far) { P.prop && (P.prop.rotation.z = p.propA); const t = i.z * .46; hinge(P.aileron_L, X, t); hinge(P.aileron_L2, X, t); hinge(P.aileron_R, X, -t); hinge(P.aileron_R2, X, -t); hinge(P.elevator, X, -i.x * .44); hinge(P.rudder, Y, i.y * .5); if (P.turret) { P.turret.rotation.set(0, p.tyaw, 0); P.tguns?.rotation.set(-p.tpitch, p.tyaw, 0); } }
      if (d < 900) { A.set(0, 0, p.spec.propZ - .05).applyQuaternion(b.q).add(b.pos); this.fx.once(A, p.spec.prop, b.fwd, [.22, .19, .16, p.stealth > 0 ? .05 : .30], 3, 0, p.propA * 2.3); }
      V.setGhost(p.stealth > 0 && p.reveal <= 0 ? (p.isPlayer || p.side === this.player.side ? .3 : .06) : p.safe > 0 ? .6 : 1);
      p.fxT -= dt; const hurt = 1 - p.hull / p.spec.hull; if (p.fxT <= 0) { p.fxT = .035; if (hurt > .35) { A.copy(b.pos).addScaledVector(b.fwd, .4); const k = clamp((hurt - .35) / .6, 0, 1); this.fx.emit({ p: A, v: B.copy(b.vel).multiplyScalar(.25), life: 1.2 + k * 2, size: .6, grow: 2.5 + k * 5, color: k > .5 ? [.09, .08, .075] : [.45, .44, .43], a: .25 + k * .4, em: k > .6 ? 11 * k : 0, drag: 1.4 }); }
        const H = b.parts; if (H.engine < .6 && d < 1400) { A.copy(b.pos).addScaledVector(b.fwd, 1.5); const k = 1 - H.engine / .6; this.fx.emit({ p: A, v: B.copy(b.vel).multiplyScalar(.3), life: .8 + k * 1.4, size: .4, grow: 2 + k * 3.5, color: [.07, .065, .06], a: .3 + k * .4, em: k > .75 ? 9 : 0, drag: 1.4 }); }
        for (const [h, s] of [[H.wingL, -1], [H.wingR, 1]]) if (h < .5 && d < 1000) { A.copy(b.pos).addScaledVector(b.right, s * p.spec.tip[0] * .6).addScaledVector(b.up, .4); this.fx.emit({ p: A, v: B.copy(b.vel).multiplyScalar(.2), life: .9, size: .16, grow: 1.1, color: [.86, .87, .88], a: .28 * (1 - h), drag: 1.6 }); }
        if (b.boosting && d < 700) { A.copy(b.pos).addScaledVector(b.fwd, 1).addScaledVector(b.up, -.3); this.fx.emit({ p: A, v: B.copy(b.vel).multiplyScalar(.3), life: .6, size: .3, grow: 1.6, color: [.3, .29, .28], a: .3, drag: 2 }); } }
      // vapor streams off the wingtips in hard turns and fast dives
      const vap = d < 900 ? Math.max(clamp((Math.abs(b.gload) - 3.6) / 2.5, 0, .5), b.spinning ? 0 : b.dive * .6) : 0;
      if (vap > .03) { const w = p.spec.tip; [-1, 1].forEach((s, k) => { A.set(s * w[0], w[1], .15).applyQuaternion(b.q).add(b.pos); const o = p.tips[k]; if (!p.tipOn || o.distanceToSquared(A) > 900) o.copy(A); if (o.distanceToSquared(A) > 9) { this.fx.ribbon(o, A, .05, .32, .7 + vap * 1.6, vap); o.copy(A); } else this.fx.once(B.addVectors(o, A).multiplyScalar(.5), .05, C.subVectors(A, o).multiplyScalar(.5), [.95, .97, 1, vap], 2.25, 0); }); p.tipOn = true; } else p.tipOn = false;
      // aircraft tear short-lived holes and wakes through cloud
      if (d < 900 && (p.carveT -= dt) <= 0) { p.carveT = p.isPlayer ? .16 : .3; if (E.densityAt(b.pos.x, b.pos.y, b.pos.z) > .06) E.carve(A.copy(b.pos).addScaledVector(b.fwd, -6), 15, 2.6); }
      if (E.xray > .05 && p.side !== this.player.side) this.fx.once(b.pos, clamp(d * .022, 7, 40), b.pos, [1, .3, .12, E.xray * .9], 1, 3.2);
    }
  }
}
