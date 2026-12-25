import * as THREE from 'three/webgpu';
import { clamp, damp } from './util';
import type { Game } from './sim/game';
import { POWERS } from './sim/types';
/** Mouse aim: the mouse moves a point in the sky, the camera eases toward it and the aircraft's instructor flies there. */
export class Input {
  keys = new Set<string>(); aim = new THREE.Vector3(0, 0, -1); camQ = new THREE.Quaternion(); fire = false; zoom = false; back = false; private padBack = false; private midBack = false; throttle = .9; private pad: boolean[] = []; private sel = 0; private m = new THREE.Matrix4(); private x = new THREE.Vector3(); private q = new THREE.Quaternion(); private up = new THREE.Vector3(0, 1, 0); active = false; sens = .00135;
  constructor(private el: HTMLElement, private game: () => Game) {
    addEventListener('keydown', e => { if (!this.active) return; if (['Space', 'Tab', 'AltLeft'].includes(e.code)) e.preventDefault(); if (!e.repeat) this.press(e.code); this.keys.add(e.code); }); addEventListener('keyup', e => this.keys.delete(e.code)); addEventListener('blur', () => { this.keys.clear(); this.fire = this.zoom = this.midBack = false; });
    addEventListener('mousemove', e => { if (this.active) this.move(e.movementX, e.movementY); }); addEventListener('mousedown', e => { if (!this.active) return; if (e.button === 0) this.fire = true; if (e.button === 2) this.zoom = true; if (e.button === 1) { e.preventDefault(); this.midBack = true; } }); addEventListener('mouseup', e => { if (e.button === 0) this.fire = false; if (e.button === 2) this.zoom = false; if (e.button === 1) this.midBack = false; }); el.addEventListener('contextmenu', e => e.preventDefault());
  }
  private press(k: string) { const g = this.game(), i = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(k); if (i >= 0) g.use(g.player, POWERS[i]); if (k === 'KeyG') { g.order = 'attack'; g.say('Wingmen: attack my target', '#8fc7ff'); } if (k === 'KeyH') { g.order = 'cover'; g.say('Wingmen: cover me', '#8fc7ff'); } if (k === 'KeyF') { g.order = 'free'; g.say('Wingmen: fight freely', '#8fc7ff'); } }
  move(dx: number, dy: number) { if (this.back) return; const s = this.sens * (this.zoom ? .5 : 1); this.x.set(0, 1, 0).applyQuaternion(this.camQ); this.aim.applyAxisAngle(this.x, -clamp(dx, -300, 300) * s); this.x.set(1, 0, 0).applyQuaternion(this.camQ); this.aim.applyAxisAngle(this.x, -clamp(dy, -300, 300) * s).normalize(); }
  face(dir: THREE.Vector3) { this.aim.copy(dir); this.m.lookAt(new THREE.Vector3(), dir, new THREE.Vector3(0, 1, 0)); this.camQ.setFromRotationMatrix(this.m); }
  update(dt: number) {
    const g = this.game(), p = g.player, K = this.keys, c = p.ctl; let roll = 0, yaw = 0, boost = K.has('ShiftLeft'), fire = this.fire || K.has('Space'); if (K.has('KeyA')) roll--; if (K.has('KeyD')) roll++; if (K.has('KeyQ')) yaw--; if (K.has('KeyE')) yaw++; if (K.has('KeyW')) this.throttle += dt * .8; if (K.has('KeyS')) this.throttle -= dt * .8;
    const gp = [...(navigator.getGamepads?.() ?? [])].find(q => q?.connected); if (gp) { const dz = (v: number) => Math.abs(v) < .14 ? 0 : Math.sign(v) * ((Math.abs(v) - .14) / .86) ** 1.6; this.move(dz(gp.axes[0]) * dt * 1150, dz(gp.axes[1]) * dt * 1000); if (dz(gp.axes[2])) roll = dz(gp.axes[2]); this.throttle -= dz(gp.axes[3]) * dt * .9; const b = gp.buttons.map(v => v.pressed), hit = (i: number) => b[i] && !this.pad[i]; fire ||= b[7]; boost ||= b[0]; this.padBack = b[4]; this.zoom = b[6] || (this.zoom && !this.pad[6]); if (hit(15)) this.sel = (this.sel + 1) % 5; if (hit(14)) this.sel = (this.sel + 4) % 5; if (hit(14) || hit(15)) g.say(POWERS[this.sel]); if (hit(2)) g.use(p, POWERS[this.sel]); if (hit(3)) this.press('KeyG'); if (hit(1)) this.press('KeyH'); this.pad = b; }
    this.back = this.active && p.alive && (K.has('KeyC') || this.midBack || this.padBack);
    this.throttle = clamp(this.throttle, .15, 1); if (p.alive && !g.autopilot) { c.aim.copy(this.aim); c.roll = roll; c.yaw = yaw; c.boost = boost; c.throttle = this.throttle; p.trigger = fire; } if (g.autopilot) this.aim.lerp(p.ctl.aim, damp(5, dt)).normalize();
    // keep the horizon level except when looking nearly straight up or down
    this.up.set(0, 1, 0); if (Math.abs(this.aim.y) > .9) this.up.lerp(this.x.set(0, 1, 0).applyQuaternion(this.camQ), clamp((Math.abs(this.aim.y) - .9) / .07, 0, 1)); this.m.lookAt(new THREE.Vector3(), this.aim, this.up); this.q.setFromRotationMatrix(this.m); this.camQ.slerp(this.q, damp(6.5, dt));
  }
}
