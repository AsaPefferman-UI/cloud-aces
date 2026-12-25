// A small cloth ribbon that streams from the pilot's neck. Simulated in the aircraft's own frame.
import * as THREE from 'three/webgpu';
const N = 12, SEG = .07, W = .062, a = new THREE.Vector3(), b = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3();
const COLORS = [0xe9e2d0, 0xb23a2a, 0x3b5d8c, 0xd9b25a, 0x7d8f5a, 0xe9e2d0];
export class Scarf {
  mesh: THREE.Mesh; private p: THREE.Vector3[] = []; private o: THREE.Vector3[] = []; private t = Math.random() * 9; private pos: THREE.BufferAttribute; private ready = false;
  constructor(private at: THREE.Vector3, tint: number) {
    for (let i = 0; i <= N; i++) { this.p.push(new THREE.Vector3(at.x, at.y, at.z + i * SEG)); this.o.push(this.p[i].clone()); }
    const g = new THREE.BufferGeometry(), idx: number[] = []; this.pos = new THREE.BufferAttribute(new Float32Array((N + 1) * 9), 3); this.pos.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', this.pos); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((N + 1) * 9), 3));
    for (let i = 0; i < N; i++) for (let k = 0; k < 2; k++) { const q = i * 3 + k; idx.push(q, q + 3, q + 1, q + 1, q + 3, q + 4); } g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: COLORS[tint % COLORS.length], roughness: .85, side: THREE.DoubleSide })); this.mesh.frustumCulled = false; this.mesh.castShadow = true;
  }
  /** flow is the air moving past in local axes (m/s), rate the turn rate (rad/s, local), grav gravity in local axes */
  update(dt: number, flow: THREE.Vector3, rate: THREE.Vector3, grav: THREE.Vector3) {
    const P = this.p, O = this.o, h = Math.min(dt, .033) / 2, v = flow.length(); this.t += dt; void this.ready; const T = this.t, gust = .75 + .25 * Math.sin(T * 1.7) + .2 * Math.sin(T * 4.3);
    for (let s = 0; s < 2; s++) {
      for (let i = 1; i <= N; i++) {
        const q = P[i], k = i / N, ph = T * (13 + v * .12) - i * .85; a.copy(q).sub(O[i]).multiplyScalar(.955); O[i].copy(q);
        b.copy(flow).multiplyScalar(1.5).addScaledVector(grav, 1.4); b.x += Math.sin(ph) * v * 1.5 * k * gust + Math.sin(ph * .43 + 2) * v * .7 * k; b.y += (Math.sin(ph * .8 + 1) * 1.1 + .35) * v * k * gust;
        side.copy(q).sub(this.at); up.crossVectors(rate, side).multiplyScalar(-14); b.add(up); q.add(a).addScaledVector(b, h * h);
      }
      for (let n = 0; n < 7; n++) { P[0].copy(this.at); for (let i = 1; i <= N; i++) { a.subVectors(P[i], P[i - 1]); const d = a.length() || 1e-4; a.multiplyScalar((d - SEG) / d); if (i === 1) P[i].sub(a); else { a.multiplyScalar(.5); P[i].sub(a); P[i - 1].add(a); } } for (let i = 2; i <= N; i++) P[i].y = Math.max(P[i].y, this.at.y - .1); }
    }
    const A = this.pos.array as Float32Array;
    for (let i = 0; i <= N; i++) {
      a.subVectors(P[Math.min(N, i + 1)], P[Math.max(0, i - 1)]).normalize(); const tw = .35 + Math.sin(T * 6 - i * .55) * .75 * (i / N), wd = W * (i === 0 ? .55 : 1) * (1 + .1 * Math.sin(i * 2.1)); side.set(Math.cos(tw), Math.sin(tw), 0); side.addScaledVector(a, -side.dot(a)).normalize(); up.crossVectors(side, a).multiplyScalar(.014);
      for (let k = 0; k < 3; k++) { const j = (i * 3 + k) * 3, s = k - 1; A[j] = P[i].x + side.x * s * wd + (k === 1 ? up.x : 0); A[j + 1] = P[i].y + side.y * s * wd + (k === 1 ? up.y : 0); A[j + 2] = P[i].z + side.z * s * wd + (k === 1 ? up.z : 0); }
    }
    this.pos.needsUpdate = true; this.mesh.geometry.computeVertexNormals();
  }
}
