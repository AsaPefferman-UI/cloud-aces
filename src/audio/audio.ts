// Guns are recordings from public/sounds; everything else is synthesised in synth.ts and foley.ts. This file mixes them.
import * as THREE from 'three/webgpu';
import type { PlaneId } from '../planes/roster';
import { clamp } from '../util';
import { FX, renderFx, type FxName } from './foley';
import { GUNS, MOTORS, Pacer, VoicePool, doppler, engineRate, misfires, renderEngine, type EngineId, type GunSound } from './synth';
export interface EngineVoice { key: number; id: PlaneId; pos: THREE.Vector3; vel: THREE.Vector3; throttle: number; speed: number; boost: boolean; health: number; mine: boolean }
interface Motor { id: string; src: AudioBufferSourceNode; f: BiquadFilterNode; cough: GainNode; g: GainNode; hold: number }
const GAP: Record<string, number> = { hit: .04, boom: .05, burst: .04, hurt: .06, empty: .2, part: .15, reload: .1 }, DUR: Record<string, number> = { boom: 1.7, launch: 1.1, smoke: 1.4, stealth: .8, xray: .7, victory: 1.5, defeat: 1.6 };
export class Sound {
  ctx: AudioContext | null = null; ear = new THREE.Vector3(); earVel = new THREE.Vector3(); /** the listener's right-hand side */ right = new THREE.Vector3(1, 0, 0); volume = .7;
  private out!: GainNode; /** everything in the world, dulled as the pilot blacks out */ private world!: BiquadFilterNode; private noise!: AudioBuffer; private wind!: { g: GainNode; f: BiquadFilterNode }; private breath!: { g: GainNode; f: BiquadFilterNode };
  private guns = new Map<string, AudioBuffer[]>(); private loops = new Map<string, AudioBuffer>(); private motors = new Map<number, Motor>(); private pool = new VoicePool<GainNode>(44); private pace = new Pacer(); private beatAt = 0; private breathAt = 0; private shot = 0;
  private files = new Map<string, ArrayBuffer>();
  /** Fetch the gun recordings; call before start(). A missing one only silences that gun. */
  async load() { await Promise.all((Object.keys(GUNS) as GunSound[]).map(async k => { try { const r = await fetch(`${import.meta.env.BASE_URL}sounds/${k}.wav`); if (!r.ok) throw new Error(String(r.status)); this.files.set(k, await r.arrayBuffer()); } catch (e) { console.warn('Could not load ' + k, e); } })); }
  start() {
    if (this.ctx) { void this.ctx.resume(); return; } const c = this.ctx = new AudioContext(), comp = c.createDynamicsCompressor(); this.out = c.createGain(); this.out.gain.value = this.volume; this.out.connect(comp).connect(c.destination); this.world = c.createBiquadFilter(); this.world.type = 'lowpass'; this.world.frequency.value = 20000; this.world.connect(this.out);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const buf = (a: Float32Array) => { const b = c.createBuffer(1, a.length, c.sampleRate); b.getChannelData(0).set(a); return b; };
    for (const k of Object.keys(GUNS) as GunSound[]) { const f = this.files.get(k); if (f) void c.decodeAudioData(f.slice(0)).then(b => { const n = Math.floor(b.length / GUNS[k].takes), d = b.getChannelData(0); this.guns.set(k, Array.from({ length: GUNS[k].takes }, (_, i) => buf(d.slice(i * n, (i + 1) * n)))); }).catch(e => console.warn('Could not decode ' + k, e)); } for (const k of Object.keys(FX) as FxName[]) this.guns.set(k, Array.from({ length: FX[k].takes }, (_, s) => buf(renderFx(k, c.sampleRate, s + 1)))); for (const k of Object.keys(MOTORS) as EngineId[]) this.loops.set(k, buf(renderEngine(k, c.sampleRate)));
    const hiss = (type: BiquadFilterType, q: number, to: AudioNode) => { const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; s.loop = true; f.type = type; f.Q.value = q; g.gain.value = 0; s.connect(f).connect(g).connect(to); s.start(0, Math.random()); return { f, g }; };
    this.wind = hiss('bandpass', .6, this.world); this.breath = hiss('bandpass', 1.4, this.out);
  }
  setVolume(v: number) { this.volume = v; if (this.ctx) this.out.gain.value = v; }
  /** Every frame: engines to be heard, cloud density at the camera, and how far the pilot is into a high-g blackout. */
  engines(list: EngineVoice[], muffle: number, strain: number) {
    const c = this.ctx; if (!c) return; const t = c.currentTime, live = new Set<number>(); strain = list.length ? clamp(strain, 0, 1) : 0; let me: EngineVoice | null = null;
    for (const e of list) {
      let m = this.motors.get(e.key); if (m && m.id !== e.id) { this.stop(e.key, m); m = undefined; } if (!m) { const b = this.loops.get(e.id); if (!b) continue; const src = c.createBufferSource(), f = c.createBiquadFilter(), cough = c.createGain(), g = c.createGain(); src.buffer = b; src.loop = true; f.type = 'lowpass'; g.gain.value = 0; src.connect(f).connect(cough).connect(g).connect(this.world); src.start(t, Math.random() * b.duration); this.motors.set(e.key, m = { id: e.id, src, f, cough, g, hold: 0 }); }
      live.add(e.key); if (e.mine) me = e; const d = e.mine ? 0 : e.pos.distanceTo(this.ear), far = 1 / (1 + (d / 70) ** 1.6), h = clamp(e.health, 0, 1), rate = engineRate(e.throttle, e.speed, e.boost, h) * (e.mine ? 1 : doppler(e.pos, e.vel, this.ear, this.earVel));
      m.src.playbackRate.setTargetAtTime(rate, t, .09); m.f.frequency.setTargetAtTime((700 + e.throttle * 2300 + (e.boost ? 1500 : 0)) * (1 - muffle * .5) / (1 + d / 260), t, .12); m.g.gain.setTargetAtTime(e.mine ? .30 + e.throttle * .16 + (e.boost ? .05 : 0) : .55 * far * (.6 + .4 * e.throttle), t, .1);
      // a hurt engine drops beats, then catches again with a bark
      if (t > m.hold) { const p = misfires(h), dt = 1 / 60; if (Math.random() < p * dt) { const gap = .03 + Math.random() * (.07 + (1 - h) * .16), q = m.cough.gain; q.cancelScheduledValues(t); q.setTargetAtTime(.06, t, .006); q.setTargetAtTime(1.3, t + gap, .006); q.setTargetAtTime(1, t + gap + .05, .05); m.hold = t + gap + .07; } }
    }
    for (const [k, m] of this.motors) if (!live.has(k)) this.stop(k, m);
    const w = me?.speed ?? 0; this.wind.f.frequency.setTargetAtTime(280 + w * 8, t, .2); this.wind.g.gain.setTargetAtTime(me ? Math.min(.34, (w / 120) ** 2.4 * .24) : 0, t, .2);
    this.world.frequency.setTargetAtTime(20000 * (260 / 20000) ** (strain ** .7), t, .08); const k = clamp((strain - .3) / .7, 0, 1);
    if (k > 0) {
      if (t > this.beatAt) { this.beatAt = t + .92 - .4 * k; for (const [at, a] of [[0, 1], [.17, .7]]) { const o = c.createOscillator(), e = c.createGain(); o.frequency.setValueAtTime(74, t + at); o.frequency.exponentialRampToValueAtTime(38, t + at + .13); e.gain.setValueAtTime(.0001, t + at); e.gain.linearRampToValueAtTime(.75 * a * k, t + at + .014); e.gain.exponentialRampToValueAtTime(.0004, t + at + .2); o.connect(e).connect(this.out); o.start(t + at); o.stop(t + at + .22); } }
      if (t > this.breathAt) { const L = 1.7 - .6 * k, g = this.breath.g.gain, f = this.breath.f.frequency; this.breathAt = t + L; g.cancelScheduledValues(t); g.setTargetAtTime(.20 * k, t, L * .11); g.setTargetAtTime(.01 * k, t + L * .34, L * .04); g.setTargetAtTime(.30 * k, t + L * .46, L * .06); g.setTargetAtTime(0, t + L * .66, L * .09); f.setValueAtTime(1500, t); f.setValueAtTime(780, t + L * .44); }
    } else { this.beatAt = 0; if (this.breathAt) { this.breathAt = 0; this.breath.g.gain.cancelScheduledValues(t); this.breath.g.gain.setTargetAtTime(0, t, .15); } }
  }
  private stop(k: number, m: Motor) { const t = this.ctx!.currentTime; m.g.gain.cancelScheduledValues(t); m.g.gain.setTargetAtTime(0, t, .05); m.src.stop(t + .35); this.motors.delete(k); }
  /** vel: how a passing object moves relative to the listener, so it crosses from one ear to the other */
  play(k: string, p?: THREE.Vector3, v = 1, vel?: THREE.Vector3) {
    const c = this.ctx; if (!c) return; if (k === 'gun') k = 'gun_mixed'; const now = c.currentTime, d = p ? p.distanceTo(this.ear) : 0, gun = GUNS[k as GunSound], fx = FX[k as FxName], a = v / (1 + (d / 130) ** 1.5), level = a * (gun?.level ?? fx?.level ?? 1.2); if (level < .008) return;
    // your own guns and everyone else's are paced apart, so a distant fight never eats your shots
    const near = d < 40 && v >= .9, t = gun ? this.pace.at(k + near, now, .012, .05) : this.pace.at(k, now, fx?.gap ?? GAP[k] ?? 0, 0); if (t === null) return;
    const bus = c.createGain(), got = this.pool.admit(near ? level + 1 : level, now, t - now + (gun?.dur ?? fx?.dur ?? DUR[k] ?? .6), bus); if (!got) return; if (got.cut) { got.cut.gain.setTargetAtTime(0, now, .008); } bus.connect(this.world);
    if (fx) {
      const s = c.createBufferSource(), pan = c.createStereoPanner(), takes = this.guns.get(k)!, side = (at: number) => p ? clamp(((p.x - this.ear.x + (vel?.x ?? 0) * at) * this.right.x + (p.y - this.ear.y + (vel?.y ?? 0) * at) * this.right.y + (p.z - this.ear.z + (vel?.z ?? 0) * at) * this.right.z) / 8, -.85, .85) : 0;
      s.buffer = takes[Math.floor(Math.random() * takes.length)]; s.playbackRate.value = .92 + Math.random() * .16; pan.pan.setValueAtTime(side(-.03), t); if (vel) pan.pan.linearRampToValueAtTime(side(.08), t + Math.min(.3, fx.dur * .6)); bus.gain.value = level; s.connect(pan).connect(bus); s.onended = () => bus.disconnect(); s.start(t); return;
    }
    if (gun) { if (!this.guns.has(k)) return; const s = c.createBufferSource(), f = c.createBiquadFilter(); const takes = this.guns.get(k)!; s.buffer = takes[this.shot++ % takes.length]; s.playbackRate.value = .97 + Math.random() * .06; f.type = 'lowpass'; f.frequency.value = 19000 / (1 + d / 90); bus.gain.value = level; if (near && k === 'gun_auto') { const w = c.createStereoPanner(); w.pan.value = this.shot % 2 ? .3 : -.3; s.connect(f).connect(w).connect(bus); } else s.connect(f).connect(bus); s.onended = () => bus.disconnect(); s.start(t); return; }
    const n = (dur: number, f0: number, f1: number, g: number, type: BiquadFilterType = 'lowpass', q = .7, at = 0) => { const s = c.createBufferSource(), f = c.createBiquadFilter(), e = c.createGain(), u = t + at; s.buffer = this.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, u); f.frequency.exponentialRampToValueAtTime(f1, u + dur); e.gain.setValueAtTime(g * a, u); e.gain.exponentialRampToValueAtTime(.0004, u + dur); s.connect(f).connect(e).connect(bus); s.start(u, Math.random()); s.stop(u + dur); };
    const tone = (f0: number, f1: number, dur: number, g: number, type: OscillatorType = 'triangle', at = 0) => { const o = c.createOscillator(), e = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t + at); o.frequency.exponentialRampToValueAtTime(f1, t + at + dur); e.gain.setValueAtTime(.0001, t + at); e.gain.linearRampToValueAtTime(g * a, t + at + .012); e.gain.exponentialRampToValueAtTime(.0004, t + at + dur); o.connect(e).connect(bus); o.start(t + at); o.stop(t + at + dur); };
    switch (k) {
      case 'boom': n(1.7, 900, 45, 1.1); tone(90, 26, .9, .8, 'sine'); break; case 'burst': n(.42, 1900, 110, .7); tone(150, 48, .22, .45, 'sine'); break; case 'hit': n(.07, 2600, 1100, .22, 'bandpass', 3); break; case 'hurt': n(.12, 1500, 300, .35, 'bandpass', 2); tone(240, 120, .08, .12, 'square'); break;
      case 'part': n(.16, 2100, 500, .6, 'bandpass', 1.5); n(.3, 900, 240, .5, 'bandpass', 2, .06); tone(310, 95, .28, .2, 'sawtooth', .03); break; case 'reload': n(.05, 2400, 1500, .5, 'bandpass', 6); tone(520, 430, .09, .16); n(.07, 1300, 700, .6, 'bandpass', 5, .17); tone(290, 220, .13, .22, 'triangle', .17); break;
      case 'launch': n(1.1, 700, 3200, .45, 'bandpass', 1); break; case 'smoke': n(1.4, 2600, 900, .22, 'highpass'); break; case 'mine': tone(420, 260, .16, .2); break; case 'armor': [392, 523, 659].forEach((f, i) => tone(f, f, .32, .17, 'triangle', i * .07)); break; case 'power': [523, 784].forEach((f, i) => tone(f, f, .22, .15, 'triangle', i * .08)); break;
      case 'kill': [330, 440, 587].forEach((f, i) => tone(f, f, .4, .15, 'triangle', i * .09)); break; case 'stealth': tone(900, 180, .8, .14, 'sine'); break; case 'xray': tone(220, 1400, .7, .13, 'sine'); break; case 'jam': n(.1, 1200, 400, .4, 'bandpass', 5); break; case 'empty': tone(180, 140, .08, .12, 'square'); break;
      case 'victory': [392, 494, 587, 784].forEach((f, i) => tone(f, f, .9, .18, 'triangle', i * .16)); break; case 'defeat': [392, 330, 262].forEach((f, i) => tone(f, f, 1, .18, 'triangle', i * .24)); break; }
    setTimeout(() => bus.disconnect(), ((DUR[k] ?? .6) + .3) * 1000);
  }
}
