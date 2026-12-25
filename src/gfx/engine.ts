// Three.js draws solid geometry into an HDR target; everything atmospheric runs as raw WebGPU on the same device.
import * as THREE from 'three/webgpu';
import noiseW from './shaders/noise.wgsl?raw'; import mipW from './shaders/mip3d.wgsl?raw'; import fieldW from './shaders/field.wgsl?raw';
import lightW from './shaders/lightgrid.wgsl?raw'; import readW from './shaders/readback.wgsl?raw'; import commonW from './shaders/common.wgsl?raw';
import marchW from './shaders/march.wgsl?raw'; import temporalW from './shaders/temporal.wgsl?raw'; import compW from './shaders/composite.wgsl?raw';
import postW from './shaders/post.wgsl?raw'; import bloomW from './shaders/bloom.wgsl?raw'; import partW from './shaders/particles.wgsl?raw'; import lensW from './shaders/lens.wgsl?raw';
import { Lens } from './lens';
import { Atmosphere, type Weather } from './atmosphere';
import { buildCloudscape, TILE, SLAB_Y, SLAB_H, type Cloudscape, type Sky } from '../world/cloudscape';
import { clamp } from '../util';

export type Quality = 'medium' | 'high' | 'ultra';
const Q = { medium: { div: 3, steps: 120, px: 2.1e6 }, high: { div: 2, steps: 170, px: 3.8e6 }, ultra: { div: 1.5, steps: 240, px: 8.3e6 } };
const HDR: GPUTextureFormat = 'rgba16float';
const FW = 512, FH = 128, NO = 128, G = [256, 64, 256], C = [128, 32, 128];
export const MAX_PARTICLES = 9000, PSTRIDE = 16;

export interface TimeOfDay { name: string; elev: number; azim: number; mie: number; sunE: number; haze: number; exposure: number; sky: Sky; ambient: number }

export class Engine {
  device!: GPUDevice; three!: THREE.WebGPURenderer; scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(62, 1, 1, 60000);
  rt!: THREE.RenderTarget; sunDir = new THREE.Vector3(0, 1, 0); atmo!: Atmosphere; scape!: Cloudscape; tod!: TimeOfDay;
  sunLight = new THREE.DirectionalLight(); hemi = new THREE.HemisphereLight(); wind = new THREE.Vector3(); windVel = new THREE.Vector3(5, 0, 2.5);
  ready = false; quality: Quality = 'high'; time = 0; frame = 0; W = 0; H = 0; lw = 0; lh = 0;
  xray = 0; hurt = 0; rush = 0; /** high-G tunnel vision, and red-out when pushing */ black = 0; red = 0; /** motion blur, as a fraction of screen height, y down */ smear = new THREE.Vector2(); carves: { p: THREE.Vector3; r: number; life: number }[] = []; flashes: { p: THREE.Vector3; r: number; c: THREE.Color; life: number; max: number }[] = [];
  particles = new Float32Array(MAX_PARTICLES * PSTRIDE); particleCount = 0; exposureScale = 1; cloudCpu = new Float32Array(C[0] * C[1] * C[2]);
  error = ''; gpuMs = 0; lens = new Lens(); private lensBuf!: GPUBuffer;
  private ctx!: GPUCanvasContext; private fmt!: GPUTextureFormat; private g0!: GPUBindGroupLayout; private bg0!: GPUBindGroup; private ubo!: GPUBuffer; private u = new Float32Array(32 + 13 * 4 + 24 * 4 + 8 * 4 * 1 + 64);
  private noise!: GPUTexture; private field!: GPUTexture; private light!: GPUTexture; private sky!: GPUTexture; private samp!: Record<'rep' | 'clamp' | 'wrap', GPUSampler>;
  private p: Record<string, any> = {}; private tex: Record<string, GPUTexture> = {}; private bg: Record<string, GPUBindGroup> = {}; private bloom: { bg: GPUBindGroup; w: number; h: number }[] = [];
  private partBuf!: GPUBuffer; private prevVP = new THREE.Matrix4(); private prevCam = new THREE.Vector3(); private hist = false; private dirty = true; private scale = 1;
  constructor(public canvas: HTMLCanvasElement) {}

  async init() {
    const ad = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }); if (!ad) throw new Error('WebGPU is not available in this browser.');
    const feats = ['float32-filterable', 'timestamp-query'].filter(f => ad.features.has(f)) as GPUFeatureName[];
    const l = ad.limits, d = this.device = await ad.requestDevice({ requiredFeatures: feats, requiredLimits: { maxStorageBufferBindingSize: l.maxStorageBufferBindingSize, maxBufferSize: l.maxBufferSize } });
    d.addEventListener('uncapturederror', e => { this.error = e.error.message; console.error('GPU:', e.error.message); });
    d.lost.then(i => { if (i.reason !== 'destroyed') { this.error = 'GPU device lost: ' + i.message; console.error(this.error); } });
    this.three = new THREE.WebGPURenderer({ device: d, canvas: document.createElement('canvas'), antialias: false } as any); await this.three.init();
    this.three.shadowMap.enabled = true; this.three.shadowMap.type = THREE.PCFShadowMap;
    this.rt = new THREE.RenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true }); this.rt.depthTexture = new THREE.DepthTexture(4, 4, THREE.FloatType);
    this.scene.add(this.sunLight, this.sunLight.target, this.hemi);
    const S = this.sunLight; S.castShadow = true; S.shadow.mapSize.set(2048, 2048); const sc = S.shadow.camera; sc.left = sc.bottom = -45; sc.right = sc.top = 45; sc.near = 1; sc.far = 400; S.shadow.bias = -0.0006; S.shadow.normalBias = 0.05;
    this.ctx = this.canvas.getContext('webgpu')!; this.fmt = navigator.gpu.getPreferredCanvasFormat(); this.ctx.configure({ device: d, format: this.fmt, alphaMode: 'opaque' });
    const lin = { magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' } as const;
    this.samp = { rep: d.createSampler({ ...lin, addressModeU: 'repeat', addressModeV: 'clamp-to-edge', addressModeW: 'repeat' }), clamp: d.createSampler(lin), wrap: d.createSampler({ ...lin, addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat' }) };
    const t3 = (size: number[], format: GPUTextureFormat, mips = 1) => d.createTexture({ size, format, dimension: '3d', mipLevelCount: mips, usage: 4 | 8 | 1 });
    this.noise = t3([NO, NO, NO], 'rgba8unorm', 6); this.field = t3([FW, FH, FW], 'rgba8unorm'); this.light = t3(G, HDR);
    this.ubo = d.createBuffer({ size: 1024, usage: 64 | 8 }); this.partBuf = d.createBuffer({ size: this.particles.byteLength, usage: 128 | 8 }); this.lensBuf = d.createBuffer({ size: this.lens.data.byteLength, usage: 128 | 8 });
    const all = 7, T = (dim: GPUTextureViewDimension = '2d', st: GPUTextureSampleType = 'float') => ({ texture: { viewDimension: dim, sampleType: st } }), smp = { sampler: { type: 'filtering' as const } };
    this.g0 = d.createBindGroupLayout({ entries: ([{ buffer: { type: 'uniform' } }, smp, smp, T('3d'), T('3d'), T('3d'), T(), smp] as any[]).map((e, binding) => ({ binding, visibility: all, ...e })) });
    const out = { storageTexture: { access: 'write-only', format: HDR } }, dep = T('2d', 'depth');
    const lay = (es: any[], vis: number) => d.createBindGroupLayout({ entries: es.map((e, binding) => ({ binding, visibility: e.buffer ? 1 : vis, ...e })) });
    const mod = (c: string, label: string) => d.createShaderModule({ code: c, label });
    const comp = (name: string, code: string, es: any[]) => { const l1 = lay(es, 4); this.p[name] = { l: l1, p: d.createComputePipeline({ label: name, layout: d.createPipelineLayout({ bindGroupLayouts: [this.g0, l1] }), compute: { module: mod(commonW + code, name) } }) }; };
    comp('march', marchW, [dep, out, out]); comp('temporal', temporalW, [dep, T(), T(), T(), T(), out, out]);
    const rend = (name: string, code: string, es: any[], format: GPUTextureFormat, extra: any = {}, blend?: GPUBlendState) => { const l1 = lay(es, 2), m = mod(commonW + code, name); this.p[name] = { l: l1, p: d.createRenderPipeline({ label: name, layout: d.createPipelineLayout({ bindGroupLayouts: [this.g0, l1] }), vertex: { module: m }, fragment: { module: m, targets: [{ format, blend }] }, ...extra }) }; };
    rend('composite', compW, [dep, T(), T(), T()], HDR); rend('post', postW, [T(), T(), T()], this.fmt);
    const pm = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } as const;
    rend('particles', partW, [{ buffer: { type: 'read-only-storage' } }, dep], HDR, { primitive: { topology: 'triangle-strip' } }, { color: pm, alpha: pm });
    const sum = { srcFactor: 'one', dstFactor: 'one', operation: 'add' } as const; rend('lens', lensW, [{ buffer: { type: 'read-only-storage' } }], HDR, { primitive: { topology: 'triangle-strip' } }, { color: sum, alpha: sum });
    for (const [n, c] of [['noise', noiseW], ['mip', mipW], ['field', fieldW], ['lightg', lightW], ['read', readW], ['bloom', bloomW]]) this.p[n] = d.createComputePipeline({ label: n, layout: 'auto', compute: { module: mod(c, n) } });
    this.makeNoise();
  }
  private bgOf(p: GPUComputePipeline, rs: GPUBindingResource[]) { return this.device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: rs.map((resource, binding) => ({ binding, resource })) }); }
  private buf(data: Float32Array | Uint32Array, usage: number) { const b = this.device.createBuffer({ size: Math.max(16, data.byteLength), usage: usage | 8 }); this.device.queue.writeBuffer(b, 0, data as any); return b; }
  private makeNoise() {
    const e = this.device.createCommandEncoder(), v = (m: number) => this.noise.createView({ baseMipLevel: m, mipLevelCount: 1 });
    let c = e.beginComputePass(); c.setPipeline(this.p.noise); c.setBindGroup(0, this.bgOf(this.p.noise, [v(0)])); c.dispatchWorkgroups(NO / 4, NO / 4, NO / 4); c.end();
    for (let m = 1; m < 6; m++) { const s = Math.ceil((NO >> m) / 4); c = e.beginComputePass(); c.setPipeline(this.p.mip); c.setBindGroup(0, this.bgOf(this.p.mip, [v(m - 1), v(m)])); c.dispatchWorkgroups(s, s, s); c.end(); }
    this.device.queue.submit([e.finish()]);
  }
  async setSky(tod: TimeOfDay, seed: number, progress?: (f: number) => void) {
    const d = this.device; this.ready = false; this.tod = tod;
    this.sunDir.set(Math.cos(tod.elev) * Math.sin(tod.azim), Math.sin(tod.elev), Math.cos(tod.elev) * Math.cos(tod.azim)).normalize();
    const at = this.atmo = new Atmosphere(this.sunDir.y, { mie: tod.mie, sunE: tod.sunE } as Weather);
    this.sky?.destroy(); this.sky = d.createTexture({ size: [at.w, at.h], format: HDR, usage: 4 | 2 });
    const half = new Uint16Array(at.data.length); for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(at.data[i]);
    d.queue.writeTexture({ texture: this.sky }, half, { bytesPerRow: at.w * 8 }, [at.w, at.h]);
    this.scape = buildCloudscape(seed, tod.sky); const S = this.scape;
    const bufs = [this.buf(S.puffs, 128), this.buf(S.bins, 128), this.buf(S.refs, 128), this.buf(S.tunnels, 128)];
    const slices = 16;
    for (let z = 0; z < FW; z += slices) {
      const ab = new ArrayBuffer(32), f = new Float32Array(ab), i = new Uint32Array(ab); f.set([TILE, SLAB_H, TILE, SLAB_Y]); i[4] = z; i[5] = S.tunnelCount; f[6] = seed; f[7] = 1;
      const ub = this.buf(new Uint32Array(ab), 64), e = d.createCommandEncoder(), c = e.beginComputePass(); c.setPipeline(this.p.field);
      c.setBindGroup(0, this.bgOf(this.p.field, [this.field.createView(), { buffer: bufs[0] }, { buffer: bufs[1] }, { buffer: bufs[2] }, { buffer: ub }, this.noise.createView(), this.samp.wrap, { buffer: bufs[3] }]));
      c.dispatchWorkgroups(FW / 8, FH / 8, slices / 4); c.end(); d.queue.submit([e.finish()]);
      if (z % 128 === 0) { await d.queue.onSubmittedWorkDone(); progress?.(z / FW); }
    }
    const lu = this.buf(new Float32Array([TILE, SLAB_H, TILE, SLAB_Y, ...this.sunDir.toArray(), 0.045]), 64), size = C[0] * C[1] * C[2] * 4;
    const rb = d.createBuffer({ size, usage: 128 | 4 }), mb = d.createBuffer({ size, usage: 1 | 8 }), e = d.createCommandEncoder(); let c = e.beginComputePass();
    c.setPipeline(this.p.lightg); c.setBindGroup(0, this.bgOf(this.p.lightg, [this.light.createView(), this.field.createView(), this.samp.rep, { buffer: lu }])); c.dispatchWorkgroups(G[0] / 4, G[1] / 4, G[2] / 4); c.end();
    c = e.beginComputePass(); c.setPipeline(this.p.read); c.setBindGroup(0, this.bgOf(this.p.read, [this.light.createView(), { buffer: rb }])); c.dispatchWorkgroups(G[0] / 4, G[1] / 4, G[2] / 4); c.end();
    e.copyBufferToBuffer(rb, 0, mb, 0, size); d.queue.submit([e.finish()]);
    await mb.mapAsync(1); this.cloudCpu.set(new Float32Array(mb.getMappedRange())); mb.unmap(); [...bufs, rb, mb, lu].forEach(b => b.destroy());
    this.bg0 = d.createBindGroup({ layout: this.g0, entries: [{ buffer: this.ubo }, this.samp.rep, this.samp.clamp, this.field.createView(), this.light.createView(), this.noise.createView(), this.sky.createView(), this.samp.wrap].map((resource, binding) => ({ binding, resource })) });
    // light the solid geometry from the same atmosphere
    const E = Math.max(...at.sunCol); this.sunLight.color.setRGB(at.sunCol[0] / E, at.sunCol[1] / E, at.sunCol[2] / E); this.sunLight.intensity = E;
    const env = new Float32Array(128 * 64 * 4), sh = Math.atan2(this.sunDir.z, this.sunDir.x);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) {
      const el = ((y + .5) / 64 - .5) * Math.PI, az = ((x + .5) / 128 - .5) * 2 * Math.PI; let da = Math.abs(az - sh) % (2 * Math.PI); if (da > Math.PI) da = 2 * Math.PI - da;
      const ee = el / (Math.PI / 2), v = 0.5 + 0.5 * Math.sign(ee) * Math.sqrt(Math.abs(ee)), k = (Math.min(at.h - 1, v * at.h | 0) * at.w + Math.min(at.w - 1, da / Math.PI * at.w | 0)) * 4;
      env.set([at.data[k], at.data[k + 1], at.data[k + 2], 1], (y * 128 + x) * 4);
    }
    const et = new THREE.DataTexture(env, 128, 64, THREE.RGBAFormat, THREE.FloatType); et.mapping = THREE.EquirectangularReflectionMapping; et.magFilter = et.minFilter = THREE.LinearFilter; et.needsUpdate = true;
    this.scene.environment = et; this.scene.environmentIntensity = tod.ambient * 1.7; this.hemi.intensity = 0; this.wind.set(0, 0, 0); this.hist = false; this.ready = true; progress?.(1);
  }
  /** Cloud density 0..1 at a world position, from the CPU copy. */
  densityAt(x: number, y: number, z: number) {
    const v = (y - SLAB_Y) / SLAB_H; if (v <= 0 || v >= 1) return 0;
    const fx = ((x - this.wind.x) / TILE * C[0]) - .5, fy = clamp(v * C[1] - .5, 0, C[1] - 1.001), fz = ((z - this.wind.z) / TILE * C[2]) - .5;
    const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz), u = fx - ix, w = fy - iy, q = fz - iz, D = this.cloudCpu;
    const s = (a: number, b: number, c: number) => D[(((ix + a) % 128 + 128) % 128) + 128 * ((iy + b) + 32 * (((iz + c) % 128 + 128) % 128))];
    const m = (b: number, c: number) => s(0, b, c) * (1 - u) + s(1, b, c) * u;
    return (m(0, 0) * (1 - w) + m(1, 0) * w) * (1 - q) + (m(0, 1) * (1 - w) + m(1, 1) * w) * q;
  }
  /** Fraction of light surviving between two points (1 = clear line of sight). */
  lineOfSight(a: THREE.Vector3, b: THREE.Vector3) {
    const L = a.distanceTo(b), n = clamp(Math.ceil(L / 70), 2, 40); let od = 0;
    for (let i = 0; i < n; i++) { const t = (i + .5) / n; od += this.densityAt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t); }
    return Math.exp(-od * L / n * 0.012);
  }
  flash(p: THREE.Vector3, r: number, c: THREE.Color, life: number) { this.flashes.push({ p: p.clone(), r, c, life, max: life }); if (this.flashes.length > 4) this.flashes.shift(); }
  carve(p: THREE.Vector3, r: number, life: number) { this.carves.push({ p: p.clone(), r, life }); if (this.carves.length > 24) this.carves.shift(); }
  invalidate() { this.hist = false; }
  setQuality(q: Quality) { this.quality = q; this.dirty = true; }
  private resize() {
    const cw = Math.max(2, this.canvas.clientWidth), ch = Math.max(2, this.canvas.clientHeight), dpr = Math.min(devicePixelRatio || 1, 2), q = Q[this.quality];
    this.scale = Math.min(1, Math.sqrt(q.px / (cw * dpr * ch * dpr))); const W = Math.max(8, Math.round(cw * dpr * this.scale)), H = Math.max(8, Math.round(ch * dpr * this.scale));
    if (W === this.W && H === this.H && !this.dirty) return; this.dirty = false; this.W = this.canvas.width = W; this.H = this.canvas.height = H; this.lw = Math.ceil(W / q.div); this.lh = Math.ceil(H / q.div);
    this.camera.aspect = W / H; this.rt.setSize(W, H); this.three.initRenderTarget(this.rt); this.hist = false;
    const d = this.device; Object.values(this.tex).forEach(t => t.destroy()); const t2 = (w: number, h: number) => d.createTexture({ size: [w, h], format: HDR, usage: 4 | 8 | 16 });
    this.tex = { lc: t2(this.lw, this.lh), lm: t2(this.lw, this.lh), hc0: t2(W, H), hc1: t2(W, H), hm0: t2(W, H), hm1: t2(W, H), hdr: t2(W, H), lens: t2(W, H) }; this.lens.aspect = W / H;
    const back = (this.three as any).backend, col = (back.get(this.rt.texture).texture as GPUTexture).createView(), dep = (back.get(this.rt.depthTexture!).texture as GPUTexture).createView({ aspect: 'depth-only' });
    const mk = (n: string, rs: GPUBindingResource[]) => d.createBindGroup({ layout: this.p[n].l, entries: rs.map((resource, binding) => ({ binding, resource })) }), v = (n: string) => this.tex[n].createView();
    this.bg = { march: mk('march', [dep, v('lc'), v('lm')]), particles: mk('particles', [{ buffer: this.partBuf }, dep]), lens: mk('lens', [{ buffer: this.lensBuf }]) };
    for (const i of [0, 1]) { const o = 1 - i; this.bg['temporal' + i] = mk('temporal', [dep, v('lc'), v('lm'), v('hc' + o), v('hm' + o), v('hc' + i), v('hm' + i)]); this.bg['composite' + i] = mk('composite', [dep, col, v('hc' + i), v('hm' + i)]); }
    this.bloom = []; const N = 6, down: GPUTexture[] = [], up: GPUTexture[] = [];
    for (let i = 0; i < N; i++) { const w = Math.max(2, W >> (i + 1)), h = Math.max(2, H >> (i + 1)); down.push(this.tex['bd' + i] = t2(w, h)); if (i < N - 1) up.push(this.tex['bu' + i] = t2(w, h)); }
    const add = (s: GPUTexture, t: GPUTexture, base: GPUTexture, mode: number) => { const ub = this.buf(new Float32Array([mode, 3.2, 0, 0]), 64); this.bloom.push({ bg: this.bgOf(this.p.bloom, [s.createView(), this.samp.clamp, t.createView(), { buffer: ub }, base.createView()]), w: t.width, h: t.height }); };
    add(this.tex.hdr, down[0], down[1], 0); for (let i = 1; i < N; i++) add(down[i - 1], down[i], down[i - 1], 1);
    for (let i = N - 2; i >= 0; i--) add(i === N - 2 ? down[N - 1] : up[i + 1], up[i], down[i], 2);
    this.bg.post = mk('post', [v('hdr'), up[0].createView(), v('lens')]);
  }
  render(dt: number, focus?: THREE.Vector3) {
    if (!this.ready) return; this.resize(); const d = this.device, cam = this.camera, at = this.atmo, t = this.tod; this.time += dt; this.wind.addScaledVector(this.windVel, dt); this.frame++;
    const f = focus ?? cam.position; this.sunLight.target.position.copy(f); this.sunLight.position.copy(f).addScaledVector(this.sunDir, 200); this.sunLight.target.updateMatrixWorld();
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(); this.three.setRenderTarget(this.rt); this.three.render(this.scene, cam);
    for (const a of [this.carves, this.flashes]) for (let i = a.length - 1; i >= 0; i--) if ((a[i].life -= dt) <= 0) a.splice(i, 1);
    const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), P = cam.projectionMatrix.elements, e = cam.matrixWorld.elements, u = this.u, q = Q[this.quality], th = 1 / P[5], tw = 1 / P[0];
    const jx = [0.25, 0.75, 0.75, 0.25, 0.5, 0, 0.5, 0, 0.99][this.frame % 9], jy = [0.25, 0.75, 0.25, 0.75, 0, 0.5, 0.5, 0, 0.99][this.frame % 9];
    u.set(vp.elements, 0); u.set(this.prevVP.elements, 16); let o = 32; const v4 = (a: number, b: number, c: number, w: number) => { u[o++] = a; u[o++] = b; u[o++] = c; u[o++] = w; };
    v4(cam.position.x, cam.position.y, cam.position.z, this.time); v4(e[0] * tw, e[1] * tw, e[2] * tw, P[10]); v4(e[4] * th, e[5] * th, e[6] * th, P[14]); v4(-e[8], -e[9], -e[10], this.frame % 4096);
    v4(this.prevCam.x, this.prevCam.y, this.prevCam.z, this.hist ? 1 : 0); v4(this.sunDir.x, this.sunDir.y, this.sunDir.z, t.haze); v4(at.sunCol[0], at.sunCol[1], at.sunCol[2], t.exposure * this.exposureScale);
    v4(at.ambTop[0] * t.ambient, at.ambTop[1] * t.ambient, at.ambTop[2] * t.ambient, this.xray); v4(at.ambBot[0] * t.ambient, at.ambBot[1] * t.ambient, at.ambBot[2] * t.ambient, q.steps);
    v4(this.wind.x, this.wind.y, this.wind.z, 0.045); v4(TILE, SLAB_Y, SLAB_H, q.div); v4(this.W, this.H, this.lw, this.lh);
    v4(Math.floor(jx * q.div), Math.floor(jy * q.div), this.carves.length, this.flashes.length); v4(this.hurt, this.densityAt(cam.position.x, cam.position.y, cam.position.z), this.lens.count ? 1 : 0, this.rush);
    for (let i = 0; i < 24; i++) { const c = this.carves[i]; c ? v4(c.p.x, c.p.y, c.p.z, c.r * Math.min(1, c.life * 0.6)) : v4(0, 0, 0, 1); }
    for (let i = 0; i < 4; i++) { const c = this.flashes[i]; if (c) { const k = (c.life / c.max) ** 2; v4(c.p.x, c.p.y, c.p.z, c.r); v4(c.c.r * k, c.c.g * k, c.c.b * k, 0); } else { v4(0, 0, 0, 1); v4(0, 0, 0, 0); } }
    v4(this.black, this.red, this.smear.x, this.smear.y);
    d.queue.writeBuffer(this.ubo, 0, u, 0, o); if (this.particleCount) d.queue.writeBuffer(this.partBuf, 0, this.particles, 0, this.particleCount * PSTRIDE);
    if (this.lens.count) d.queue.writeBuffer(this.lensBuf, 0, this.lens.data, 0, this.lens.count * 8);
    const en = d.createCommandEncoder(), i = this.frame & 1; let c = en.beginComputePass(); c.setBindGroup(0, this.bg0);
    c.setPipeline(this.p.march.p); c.setBindGroup(1, this.bg.march); c.dispatchWorkgroups(Math.ceil(this.lw / 8), Math.ceil(this.lh / 8));
    c.setPipeline(this.p.temporal.p); c.setBindGroup(1, this.bg['temporal' + i]); c.dispatchWorkgroups(Math.ceil(this.W / 8), Math.ceil(this.H / 8)); c.end();
    const pass = (view: GPUTextureView) => { const r = en.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store' }] }); r.setBindGroup(0, this.bg0); return r; };
    let r = pass(this.tex.hdr.createView()); r.setPipeline(this.p.composite.p); r.setBindGroup(1, this.bg['composite' + i]); r.draw(3);
    if (this.particleCount) { r.setPipeline(this.p.particles.p); r.setBindGroup(1, this.bg.particles); r.draw(4, this.particleCount); } r.end();
    c = en.beginComputePass(); c.setPipeline(this.p.bloom); for (const b of this.bloom) { c.setBindGroup(0, b.bg); c.dispatchWorkgroups(Math.ceil(b.w / 8), Math.ceil(b.h / 8)); } c.end();
    if (this.lens.count) { r = pass(this.tex.lens.createView()); r.setPipeline(this.p.lens.p); r.setBindGroup(1, this.bg.lens); r.draw(4, this.lens.count); r.end(); }
    r = pass(this.ctx.getCurrentTexture().createView()); r.setPipeline(this.p.post.p); r.setBindGroup(1, this.bg.post); r.draw(3); r.end(); d.queue.submit([en.finish()]);
    this.prevVP.copy(vp); this.prevCam.copy(cam.position); this.hist = true;
  }
}
