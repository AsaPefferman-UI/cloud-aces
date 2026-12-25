// Energy-based flight with an instructor autopilot: lift, drag, thrust and stall are real, handling is generous.
import * as THREE from 'three/webgpu';
import { clamp, damp, smooth } from '../util';
import type { Spec } from '../planes/roster';
import { power, whole } from './damage';
export const G = 9.81;
const V = () => new THREE.Vector3(), t1 = V(), t2 = V(), t3 = V(), t4 = V(), acc = V(), qi = new THREE.Quaternion(), dq = new THREE.Quaternion();
export interface Controls { aim: THREE.Vector3; throttle: number; boost: boolean; roll: number; yaw: number }
export class Body {
  pos = V(); vel = V(); q = new THREE.Quaternion(); rate = V(); // rate: pitch up, yaw right, roll right
  input = V(); throttle = .85; boost = 1; boosting = false; aoa = 0; slip = 0; gload = 1; stalled = false; speed = 60; /** health of each part, 1 = whole */ parts = whole(); /** 1 = the pilot is blacking out */ limp = 0; private t = 0;
  /** 0 level flight .. 1 flat-out dive */ dive = 0;
  /** departed from controlled flight: the stick does nothing until the nose is down and airspeed is back */ spinning = false; flat = false; private spinT = 0; private flatT = 0; private dir = 1; private stallT = 0; private grip = 1;
  fwd = new THREE.Vector3(0, 0, -1); up = new THREE.Vector3(0, 1, 0); right = new THREE.Vector3(1, 0, 0);
  constructor(public spec: Spec) {}
  place(p: THREE.Vector3, dir: THREE.Vector3, speed: number) {
    this.pos.copy(p); const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), dir, new THREE.Vector3(0, 1, 0)); this.q.setFromRotationMatrix(m); this.vel.copy(dir).normalize().multiplyScalar(speed); this.rate.set(0, 0, 0); this.speed = speed; this.throttle = .9; this.boost = 1; this.dive = this.stallT = this.spinT = 0; this.spinning = this.flat = false; this.grip = 1; this.axes();
  }
  axes() { this.fwd.set(0, 0, -1).applyQuaternion(this.q); this.up.set(0, 1, 0).applyQuaternion(this.q); this.right.set(1, 0, 0).applyQuaternion(this.q); }
  private depart() {
    const n = Math.abs(Math.sin(this.pos.x * 12.9 + this.pos.z * 78.2 + this.pos.y * 3.7)); this.spinning = true; this.spinT = 0; this.stallT = 0; this.grip = 0;
    this.flat = Math.abs(this.slip) > .12 || Math.abs(this.input.y) > .5 || Math.abs(this.input.z) > .6 || n < .25; this.flatT = this.flat ? 2 + n * 1.4 : 0; const lean = this.rate.y + this.rate.z * .4 - this.right.y * .5; this.dir = Math.abs(lean) > .02 ? Math.sign(lean) : n > .6 ? 1 : -1;
  }
  /** Autorotation: the nose falls while the aircraft winds around the vertical. Down-stick or opposite rudder shortens the flat phase. */
  private spin(c: Controls, dt: number, v: number, ahead: number) {
    this.spinT += dt; if (this.flat) { const help = (c.aim.y < -.45 ? .5 : 0) + (c.yaw * this.dir < 0 ? .7 : 0); if ((this.flatT -= dt * (1 + help)) <= 0) this.flat = false; }
    const pitch = this.flat ? -.28 : -1.2, h = t4.set(this.fwd.x, 0, this.fwd.z); if (h.length() < .06) h.set(-this.up.x, 0, -this.up.z).multiplyScalar(Math.sign(this.fwd.y) || 1); h.normalize().multiplyScalar(Math.cos(pitch)); h.y = Math.sin(pitch);
    const w = t1.crossVectors(this.fwd, h), an = Math.acos(clamp(this.fwd.dot(h), -1, 1)); if (w.lengthSq() < 1e-6) w.copy(this.right).negate(); w.normalize().multiplyScalar(Math.min(an * 1.7, 1.5)); w.y -= this.dir * (this.flat ? 2.9 : 1.5) * clamp(this.spinT / .8, 0, 1); w.addScaledVector(this.fwd, Math.sin(this.spinT * 5.1) * .35 - this.right.y * -.8 * (this.flat ? 1 : 0));
    const k = damp(3, dt); this.rate.x += (w.dot(this.right) - this.rate.x) * k; this.rate.y += (-w.dot(this.up) - this.rate.y) * k; this.rate.z += (w.dot(this.fwd) - this.rate.z) * k;
    if (!this.flat && this.spinT > 1.8 && ahead > this.spec.vs * 1.6 && Math.abs(this.aoa) < .5 || this.spinT > 10) { this.spinning = this.flat = false; } void v;
  }
  step(c: Controls, dt: number) {
    const s = this.spec, H = this.parts, wings = (H.wingL + H.wingR) / 2, tail = .42 + .58 * H.tail; this.t += dt; this.throttle += (c.throttle - this.throttle) * damp(2.5, dt); this.boosting = c.boost && this.boost > .02 && c.throttle > .3;
    this.boost = clamp(this.boost + (this.boosting ? -dt / 5 : dt / 14), 0, 1);
    // instructor: turn the aim direction into stick and rudder
    qi.copy(this.q).invert(); const L = t1.copy(c.aim).applyQuaternion(qi), off = Math.acos(clamp(-L.z, -1, 1)), far = clamp((off - .02) / .16, 0, 1);
    let px = L.y * 8, yw = L.x * 6; if (L.z > 0) { px = L.y >= -.25 ? 1 : -1; yw = Math.sign(L.x) * .5; }
    const level = Math.atan2(-this.right.y, Math.max(this.up.y, .05)) * -1.3, bank = Math.atan2(L.x, L.y + .1 + Math.max(0, -L.y) * .9) * 1.7;
    let rl = level * (1 - far) + bank * far; if (c.roll) { rl = c.roll * 1.0; } if (c.yaw) yw = c.yaw;
    this.input.x += (clamp(px, -1, 1) - this.input.x) * damp(11, dt); this.input.y += (clamp(yw, -1, 1) - this.input.y) * damp(9, dt); this.input.z += (clamp(rl, -1, 1) - this.input.z) * damp(9, dt);
    // air data
    const v = Math.max(1, this.vel.length()), lv = t2.copy(this.vel).applyQuaternion(qi); this.aoa = Math.atan2(-lv.y, -lv.z); this.slip = Math.atan2(lv.x, Math.max(1, -lv.z)); this.speed = v;
    const qv = clamp(v / 52, .12, 1.15), aMax = .27, cl = Math.abs(this.aoa) < aMax ? this.aoa / aMax : Math.sign(this.aoa) * Math.max(.35, 1 - (Math.abs(this.aoa) - aMax) * 2.2); this.stalled = Math.abs(this.aoa) > aMax * 1.05 || v < s.vs * .9; const ahead = -lv.z;
    this.dive = smooth(.92, 1.36, v / s.vmax) * smooth(.12, .5, -this.vel.y / v);
    if (!this.spinning) { this.stallT = this.stalled ? this.stallT + dt * (v < s.vs * 1.1 ? 1 : .5) : Math.max(0, this.stallT - dt * 2); this.grip = Math.min(1, this.grip + dt / 1.3); if (this.stallT > .45 && this.grip > .8) this.depart(); } if (this.spinning) this.stalled = true;
    const press = (v / s.vs) ** 2, lift = clamp(cl * press, -s.g * .55, s.g) * (.5 + .5 * wings) * (this.spinning ? .3 : 1); this.gload = lift;
    // rates: pitch authority fades near the stall and at the g limit
    const room = this.input.x > 0 ? clamp((aMax * .95 - this.aoa) / .08, 0, 1) : clamp((aMax * .8 + this.aoa) / .08, 0, 1);
    const g = this.grip * this.grip, heavy = 1 - .22 * this.dive; // stick goes soft after a spin and stiff in a fast dive
    const tp = this.input.x * s.pitch * qv * (this.input.x < 0 ? .65 : 1) * room * tail * (1 - .6 * this.limp) * g * heavy - (this.aoa - .02) * .9 * qv, ty = this.input.y * .55 * qv * tail * g * heavy + this.slip * 1.9 * qv * tail, tr = this.input.z * s.roll * qv * (.4 + .6 * wings) * g * heavy + (H.wingL - H.wingR) * .75 * qv; // the damaged wing drops
    if (this.spinning) this.spin(c, dt, v, ahead); else { this.rate.x += (tp - this.rate.x) * damp(7, dt); this.rate.y += (ty - this.rate.y) * damp(6, dt); this.rate.z += (tr - this.rate.z) * damp(7.5, dt); }
    dq.set(this.rate.x * dt / 2, -this.rate.y * dt / 2, -this.rate.z * dt / 2, 1).normalize(); this.q.multiply(dq).normalize(); this.axes();
    // forces per unit mass
    const vh = t3.copy(this.vel).divideScalar(v), th = s.tw * G * this.throttle * (this.boosting ? 1.55 : 1) * power(H.engine, this.t) * clamp(1.25 - .6 * v / s.vmax, .35, 1.25) * (this.spinning ? .35 : 1);
    const drag = .65 * s.tw * G * (v / s.vmax) ** 2 * (1.7 - .7 * wings) + .16 * G * lift * lift / Math.max(press, .4) * 1.0 + (this.spinning ? (this.flat ? G * (v / 40) ** 2 : 0) : Math.abs(this.slip) * 3.5 * qv);
    acc.set(0, -G, 0).addScaledVector(this.fwd, th).addScaledVector(vh, -drag);
    const ld = t1.crossVectors(this.right, vh).normalize(); acc.addScaledVector(ld, lift * G); acc.addScaledVector(this.right, -this.slip * 26 * qv * qv * (this.spinning ? .15 : 1));
    this.vel.addScaledVector(acc, dt); this.pos.addScaledVector(this.vel, dt);
  }
}
