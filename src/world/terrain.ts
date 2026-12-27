// Western Front countryside: heightfield, painted land-use mask, instanced trees and villages.
import * as THREE from 'three/webgpu';
import { wgslFn, positionWorld, texture, cameraPosition, vec2, normalWorld } from 'three/tsl';
import { clamp, lerp, rng, smooth } from '../util';
import { TILE } from './cloudscape';
import type { Models } from '../planes/models';
export const CENTER = TILE / 2, ARENA = 5600;
const SIZE = 42000, N = 672, M = 1024;
const h2 = (x: number, y: number) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
const vn = (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); return lerp(lerp(h2(i, j), h2(i + 1, j), u), lerp(h2(i, j + 1), h2(i + 1, j + 1), u), v); };
const fbm = (x: number, y: number, o = 4) => { let s = 0, a = .5; for (let k = 0; k < o; k++) { s += a * vn(x, y); x = x * 2.03 + 11; y = y * 2.03 + 7; a *= .5; } return s; };
const front = (z: number) => CENTER + 700 * Math.sin(z / 2600) + 260 * Math.sin(z / 940 + 1);
const river = (x: number) => CENTER + 2300 + 900 * Math.sin(x / 2900 + 2) + 330 * Math.sin(x / 1100);

const paint = wgslFn(`
fn landPaint(p: vec2f, mask: vec4f, camD: f32, slope: f32) -> vec4f {
  let q0 = p + vec2f(sin(p.y/410.0)*38.0, cos(p.x/530.0)*44.0);
  let cell = vec2f(330.0, 210.0); let g = q0/cell; let gi = floor(g);
  var d1 = 9.0; var d2 = 9.0; var id = vec2f(0.0);
  for (var y=-1; y<=1; y++) { for (var x=-1; x<=1; x++) {
    let c = gi + vec2f(f32(x), f32(y));
    let r = fract(sin(vec2f(dot(c, vec2f(127.1,311.7)), dot(c, vec2f(269.5,183.3))))*43758.5453);
    let v = abs(c + 0.18 + r*0.64 - g); let d = max(v.x, v.y)*0.8 + (v.x+v.y)*0.2;
    if (d < d1) { d2 = d1; d1 = d; id = c; } else if (d < d2) { d2 = d; }
  }}
  let h = fract(sin(vec2f(dot(id, vec2f(41.3,289.1)), dot(id, vec2f(93.9,67.3))))*24634.63);
  let n1 = landNoise(p/70.0); let n2 = landNoise(p/11.0); let n3 = landNoise(p/700.0);
  var pal = array<vec3f,7>(vec3f(.085,.125,.032), vec3f(.13,.155,.045), vec3f(.30,.235,.085), vec3f(.15,.10,.055), vec3f(.065,.105,.03), vec3f(.22,.20,.075), vec3f(.11,.14,.05));
  var c = pal[i32(h.x*6.99)] * (0.80 + 0.4*n1);
  let a = h.y*3.1416; let st = sin(dot(p, vec2f(cos(a), sin(a)))*0.85); let near = 1.0 - smoothstep(500.0, 2200.0, camD);
  c *= 1.0 + st*0.13*near*step(0.3, h.x);
  c *= 1.0 + (n2-0.5)*0.38*(1.0-smoothstep(300.0,1800.0,camD)*0.7);
  let hedge = 1.0 - smoothstep(0.012, 0.045, d2-d1); let lane = step(0.80, h.y)*hedge;
  c = mix(c, vec3f(.028,.048,.016), hedge*0.85); c = mix(c, vec3f(.30,.26,.19), lane*0.7);
  c = mix(c, c*vec3f(1.18,1.0,0.8), n3*0.6);
  c = mix(c, vec3f(.022,.040,.013)*(0.7+0.7*n2), smoothstep(0.35,0.6,mask.r));
  // cratered mud of no man's land with zig-zag trench lines
  let mud = smoothstep(0.25,0.75,mask.g + (n1-0.5)*0.45);
  var mc = mix(vec3f(.115,.082,.052), vec3f(.19,.145,.098), n1)*(0.75+0.5*n2);
  let cg = p/26.0; let ci = floor(cg); let cr = fract(sin(vec2f(dot(ci, vec2f(12.98,78.2)), dot(ci, vec2f(39.3,11.1))))*43758.5);
  let cd = length(fract(cg)-0.3-cr*0.4)/(0.14+0.24*cr.x); let cf = 1.0-smoothstep(900.0,3200.0,camD);
  mc = mix(mc, vec3f(.050,.042,.034), (1.0-smoothstep(0.55,0.85,cd))*cf); mc = mix(mc, vec3f(.26,.20,.14), smoothstep(0.75,0.95,cd)*(1.0-smoothstep(1.0,1.3,cd))*0.7*cf);
  let e = abs(mask.g - 0.55 + 0.035*sign(sin(p.y/13.0)) ); let tr = 1.0-smoothstep(0.010,0.022,e);
  mc = mix(mc, vec3f(.028,.022,.016), tr*0.9); c = mix(c, mc, mud);
  c = mix(c, vec3f(.24,.21,.16)*(0.8+0.4*n2), smoothstep(0.4,0.9,mask.a)*0.65);
  let w = smoothstep(0.45,0.55,mask.b); c = mix(c, vec3f(.030,.048,.050), w); c = mix(c, vec3f(.20,.17,.11), smoothstep(0.3,0.45,mask.b)*(1.0-w)*0.7);
  c *= mix(0.8, 1.0, smoothstep(0.75, 0.98, slope));
  return vec4f(c, mix(0.95, 0.09, w));
}
fn landHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1,311.7)))*43758.5453); }
fn landNoise(p: vec2f) -> f32 { let i = floor(p); let f = fract(p); let u = f*f*(3.0-2.0*f);
  return mix(mix(landHash(i),landHash(i+vec2f(1,0)),u.x),mix(landHash(i+vec2f(0,1)),landHash(i+vec2f(1,1)),u.x),u.y); }
`);

export class Terrain {
  group = new THREE.Group(); private H = new Float32Array((N + 1) * (N + 1)); private mask = new Uint8Array(M * M * 4); balloons: THREE.Object3D[] = [];
  constructor(models: Models) {
    const o = CENTER - SIZE / 2, R = rng(99);
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const x = o + i / N * SIZE, z = o + j / N * SIZE; this.H[j * (N + 1) + i] = this.raw(x, z); }
    const towns: [number, number, number][] = [[-2700, -1900, 1], [-3300, 1500, 1], [2500, -2700, 1], [3100, 700, 1], [-600, 3900, 1], [900, -4300, 1], [-5200, -300, 1], [5300, -900, 1]].map(([x, z, s]) => [CENTER + x, CENTER + z, s] as [number, number, number]);
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const x = o + (i + .5) / M * SIZE, z = o + (j + .5) / M * SIZE, k = (j * M + i) * 4; let town = 0; for (const t of towns) town = Math.max(town, 1 - Math.hypot(x - t[0], z - t[1]) / 230);
      const fr = Math.abs(x - front(z)), rv = Math.abs(z - river(x)), mud = 1 - fr / 900;
      this.mask[k] = 255 * clamp((this.forest(x, z) - .5) * 5 + .5, 0, 1) * (mud > .2 || rv < 130 || town > 0 ? 0 : 1); this.mask[k + 1] = 255 * clamp(mud, 0, 1); this.mask[k + 2] = 255 * clamp(1 - rv / 90, 0, 1); this.mask[k + 3] = 255 * clamp(town * 1.6, 0, 1);
    }
    const mt = new THREE.DataTexture(this.mask, M, M); mt.magFilter = mt.minFilter = THREE.LinearFilter; mt.needsUpdate = true;
    const geo = new THREE.BufferGeometry(), pos = new Float32Array((N + 1) ** 2 * 3), idx = new Uint32Array(N * N * 6); let q = 0;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const k = j * (N + 1) + i; pos[k * 3] = o + i / N * SIZE; pos[k * 3 + 1] = this.H[k]; pos[k * 3 + 2] = o + j / N * SIZE; if (i < N && j < N) { idx.set([k, k + N + 1, k + 1, k + 1, k + N + 1, k + N + 2], q); q += 6; } }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.computeVertexNormals();
    const mat = new THREE.MeshStandardNodeMaterial(), P = positionWorld.xz, uv = P.sub(vec2(o, o)).div(SIZE);
    const out: any = (paint as any)(P, texture(mt, uv), positionWorld.distance(cameraPosition), normalWorld.y); mat.colorNode = out.rgb; mat.roughnessNode = out.a; mat.metalness = 0;
    const land = new THREE.Mesh(geo, mat); land.frustumCulled = false; this.group.add(land);
    const put = (name: string, list: [number, number, number, number, number?][]) => {
      if (!list.length) return; const src = models.prop(name), im = new THREE.InstancedMesh(src.geometry, src.material, list.length), m = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
      list.forEach(([x, z, r, s, y], i) => { m.compose(new THREE.Vector3(x, (y ?? this.height(x, z)), z), Q.setFromAxisAngle(Y, r), new THREE.Vector3(s, s * (.9 + .25 * R()), s)); im.setMatrixAt(i, m); }); im.computeBoundingSphere(); this.group.add(im);
    };
    const T: Record<string, [number, number, number, number][]> = { tree_oak: [], tree_autumn: [], tree_poplar: [], tree_pine: [] };
    for (let t = 0, n = 0; t < 90000 && n < 11000; t++) {
      const a = R() * 6.283, d = Math.sqrt(R()) * 7600, x = CENTER + Math.cos(a) * d, z = CENTER + Math.sin(a) * d, f = this.at(x, z, 0); if (f < .5 && R() > .035) continue; if (this.at(x, z, 1) > .3 || this.at(x, z, 2) > .1 || this.at(x, z, 3) > .5) continue;
      const pine = vn(x / 900 + 40, z / 900) > .55; (f < .5 ? (R() < .5 ? T.tree_poplar : T.tree_oak) : pine ? T.tree_pine : R() < .2 ? T.tree_autumn : T.tree_oak).push([x, z, R() * 6.28, 1.1 + R() * .9]); n++;
    }
    for (const k in T) put(k, T[k]);
    const S: Record<string, [number, number, number, number][]> = { farmhouse: [], barn: [], church: [], ruin: [], haystack: [], windmill: [], hangar: [] };
    for (const [x, z] of towns) { S.church.push([x, z, R() * 6.28, 1.15]); for (let i = 0; i < 26; i++) { const a = R() * 6.28, d = 38 + Math.sqrt(R()) * 185; (R() < .8 ? S.farmhouse : S.barn).push([x + Math.cos(a) * d, z + Math.sin(a) * d, a + (R() < .5 ? 0 : 1.57), .95 + R() * .3]); } if (R() < .7) S.windmill.push([x + 330, z + 80, R() * 6, 1.1]); }
    for (let i = 0; i < 70; i++) { const z = CENTER + (R() - .5) * 11000, s = R() < .5 ? -1 : 1; S.ruin.push([front(z) + s * (280 + R() * 420), z, R() * 6.28, 1 + R() * .4]); }
    for (let i = 0; i < 160; i++) { const a = R() * 6.28, d = Math.sqrt(R()) * 6000, x = CENTER + Math.cos(a) * d, z = CENTER + Math.sin(a) * d; if (this.at(x, z, 0) + this.at(x, z, 1) + this.at(x, z, 2) < .2) S.haystack.push([x, z, 0, 1 + R() * .5]); }
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) S.hangar.push([CENTER + s * 4300, CENTER - 900 + i * 30, s * 1.57, 1.2]);
    for (const k in S) put(k, S[k]);
    for (let i = 0; i < 6; i++) { const b = models.prop('balloon').clone(), s = i % 2 ? 1 : -1, z = CENTER - 3600 + i * 1400, x = front(z) + s * 1250; b.position.set(x, this.height(x, z) + 330 + R() * 120, z); b.rotation.y = R() * 6; this.group.add(b); this.balloons.push(b); }
  }
  private forest(x: number, z: number) { return fbm(x / 1500 + 3, z / 1500 + 8, 4) * 1.04; }
  private raw(x: number, z: number) {
    const far = smooth(8000, 19000, Math.hypot(x - CENTER, z - CENTER)), h = (fbm(x / 2600, z / 2600, 5) - .3) * 170 + far * fbm(x / 5200 + 3, z / 5200, 4) * 480, rv = Math.abs(z - river(x));
    return lerp(Math.max(h, 6), -3, 1 - smooth(60, 520, rv));
  }
  private at(x: number, z: number, c: number) { const o = CENTER - SIZE / 2, i = clamp(((x - o) / SIZE * M) | 0, 0, M - 1), j = clamp(((z - o) / SIZE * M) | 0, 0, M - 1); return this.mask[(j * M + i) * 4 + c] / 255; }
  /** open water, as painted */
  water(x: number, z: number) { return this.at(x, z, 2) > .5; }
  /** 1 in the middle of no man's land */
  mud(x: number, z: number) { return this.at(x, z, 1); }
  height(x: number, z: number) {
    const o = CENTER - SIZE / 2, fx = clamp((x - o) / SIZE * N, 0, N - .001), fz = clamp((z - o) / SIZE * N, 0, N - .001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, H = this.H, a = j * (N + 1) + i;
    return lerp(lerp(H[a], H[a + 1], u), lerp(H[a + N + 1], H[a + N + 2], u), v);
  }
}
