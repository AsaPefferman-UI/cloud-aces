import * as THREE from 'three/webgpu';
import { rng } from '../util';
import { CENTER } from '../world/terrain';
import { TILE } from '../world/cloudscape';
import { POWERS, POWER_INFO, type Power } from './types';
import type { Game, Plane } from './game';
import { mend, worst } from './damage';
export interface Pickup { kind: 'drop' | 'station' | 'power'; power?: Power; pos: THREE.Vector3; home: THREE.Vector3; drift: boolean; obj: THREE.Object3D; live: boolean; timer: number; age: number; spin: number }
export const DROP_LIFE = 45, STATION_RESPAWN = 50, POWER_RESPAWN = 35;
export class Pickups {
  list: Pickup[] = []; group = new THREE.Group(); private rnd: () => number;
  constructor(private g: Game, seed: number) {
    this.rnd = rng(seed + 5); const R = this.rnd, pk = g.engine.scape.pockets, free: THREE.Vector3[] = [];
    // hidden spots: the chambers bored through the big towers
    pk.forEach((p, i) => { const q = new THREE.Vector3(p.x, p.y, p.z); if (Math.hypot(q.x - CENTER, q.z - CENTER) < 5000) i % 2 ? this.add('station', q, true) : this.add('power', q, true); });
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + R(), d = 900 + R() * 3200; free.push(new THREE.Vector3(CENTER + Math.cos(a) * d, 360 + R() * 1050, CENTER + Math.sin(a) * d)); }
    let s = this.list.filter(p => p.kind === 'station').length; for (const f of free) if (s < 4 && R() < .55) { this.add('station', f, false); s++; } else this.add('power', f, false);
    while (s++ < 3) this.add('station', new THREE.Vector3(CENTER + (R() - .5) * 5000, 500 + R() * 700, CENTER + (R() - .5) * 5000), false);
  }
  private model(name: string, scale: number) { const o = new THREE.Group(), m = this.g.models.prop(name).clone(); m.position.set(0, 0, 0); m.scale.setScalar(scale); m.castShadow = true; o.add(m); this.group.add(o); return o; }
  private add(kind: 'station' | 'power', home: THREE.Vector3, drift: boolean) { const p: Pickup = { kind, pos: home.clone(), home, drift, obj: new THREE.Group(), live: true, timer: 0, age: 0, spin: Math.random() * 6 }; if (kind === 'station') p.obj = this.model('float_armor', 3); this.list.push(p); if (kind === 'power') this.roll(p); }
  private roll(p: Pickup) { this.group.remove(p.obj); p.power = POWERS[Math.floor(this.rnd() * POWERS.length)]; p.obj = this.model(POWER_INFO[p.power].model, p.power === 'mine' ? 3 : p.power === 'missile' ? 5 : 4.5); }
  /** armor from a downed plane; the parachute opens once the blast has cleared */
  drop(pos: THREE.Vector3) { this.list.push({ kind: 'drop', pos: pos.clone(), home: pos.clone(), drift: false, obj: this.model('drop_armor', 2.6), live: false, timer: 1.1, age: 0, spin: 0 }); }
  nearestArmor(p: THREE.Vector3, max: number) { let b: THREE.Vector3 | null = null; for (const q of this.list) if (q.live && q.kind !== 'power') { const d = q.pos.distanceTo(p); if (d < max) { max = d; b = q.pos; } } return b; }
  update(dt: number, t: number) {
    const g = this.g, W = g.engine.wind;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i]; p.age += dt; p.spin += dt * (p.kind === 'power' ? .9 : .25);
      if (!p.live) { if ((p.timer -= dt) <= 0) { p.live = true; p.age = 0; if (p.kind === 'power') this.roll(p); } else { p.obj.visible = false; continue; } }
      if (p.kind === 'drop') {
        p.pos.y -= 5.5 * dt; p.pos.addScaledVector(g.engine.windVel, dt); const left = DROP_LIFE - p.age; if (left <= 0 || p.pos.y < g.terrain.height(p.pos.x, p.pos.z) + 4) { this.group.remove(p.obj); this.list.splice(i, 1); continue; }
        p.obj.visible = left > 8 || Math.sin(p.age * 14) > -.3; p.obj.rotation.z = Math.sin(p.age * 1.3) * .09;
      } else { p.pos.copy(p.home); if (p.drift) { const w = (v: number, o: number) => ((v + o - CENTER + TILE / 2) % TILE + TILE) % TILE - TILE / 2 + CENTER; p.pos.x = w(p.home.x, W.x); p.pos.z = w(p.home.z, W.z); } p.pos.y += Math.sin(t * .7 + i) * 3; p.obj.visible = true; }
      p.obj.position.copy(p.pos); p.obj.rotation.y = p.spin; const c = this.color(p), pulse = .75 + .25 * Math.sin(t * 3 + i);
      g.fx.once(p.pos, p.kind === 'power' ? 20 : 23, p.pos, [c[0], c[1], c[2], .5 * pulse], 1, 1.7);
      for (const q of g.planes) if (q.alive && q.body.pos.distanceToSquared(p.pos) < 24 * 24 && this.take(p, q)) { if (p.kind === 'drop') { this.group.remove(p.obj); this.list.splice(i, 1); } else { p.live = false; p.timer = p.kind === 'station' ? STATION_RESPAWN : POWER_RESPAWN; } break; }
    }
  }
  color(p: Pickup): [number, number, number] { return p.kind === 'power' ? POWER_INFO[p.power!].rgb : p.kind === 'drop' ? [1, .72, .25] : [.45, .8, 1]; }
  private take(p: Pickup, q: Plane) {
    if (p.kind === 'power') { const inf = POWER_INFO[p.power!]; if (q.stock[p.power!] >= inf.max) return false; q.stock[p.power!] = Math.min(inf.max, q.stock[p.power!] + inf.gives); if (q.isPlayer) { this.g.say(`${inf.name} ready`, inf.color); this.g.sound('power'); } return true; }
    if (q.armor >= q.spec.armor && q.hull >= q.spec.hull && worst(q.body.parts) >= 1) return false; mend(q.body.parts, p.kind === 'drop' ? .6 : .45); q.armor = Math.min(q.spec.armor, q.armor + (p.kind === 'drop' ? 70 : 55)); q.hull = Math.min(q.spec.hull, q.hull + (p.kind === 'drop' ? 25 : 15));
    if (q.isPlayer) { this.g.say('Armor and damage patched up', '#ffcf6b'); this.g.sound('armor'); this.g.stats.armor++; } return true;
  }
}
