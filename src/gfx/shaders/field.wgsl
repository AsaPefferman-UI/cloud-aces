// Carves the cloudscape voxel field out of the ellipsoid "puffs".
// R: signed depth into the cloud  G: conservative distance to nearest cloud  B: wispy(0)..billowy(1)  A: density scale
struct Puff { c: vec4f, r: vec4f, };          // c.w = cloud base height, r.w = density scale
struct Tunnel { a: vec4f, b: vec4f, };        // a.w = radius
struct P { size: vec3f, y0: f32, zStart: u32, tunnels: u32, seed: f32, cover: f32, };
@group(0) @binding(0) var outTex : texture_storage_3d<rgba8unorm, write>;
@group(0) @binding(1) var<storage, read> puffs : array<Puff>;
@group(0) @binding(2) var<storage, read> bins : array<vec2u>;
@group(0) @binding(3) var<storage, read> refs : array<u32>;
@group(0) @binding(4) var<uniform> u : P;
@group(0) @binding(5) var noise : texture_3d<f32>;
@group(0) @binding(6) var samp : sampler;
@group(0) @binding(7) var<storage, read> tunnels : array<Tunnel>;
const BINS = 32u;
fn smin(a: f32, b: f32, k: f32) -> f32 { let h = max(k - abs(a-b), 0.0)/k; return min(a,b) - h*h*k*0.25; }
fn smax(a: f32, b: f32, k: f32) -> f32 { return -smin(-a,-b,k); }
fn wrap(d: vec2f, L: f32) -> vec2f { return d - L*round(d/L); }
@compute @workgroup_size(8,8,4) fn main(@builtin(global_invocation_id) gid: vec3u) {
  let id = gid + vec3u(0,0,u.zStart);
  let dim = vec3f(textureDimensions(outTex));
  if (f32(id.z) >= dim.z) { return; }
  let uvw = (vec3f(id)+0.5)/dim;
  let p = vec3f(uvw.x*u.size.x, u.y0 + uvw.y*u.size.y, uvw.z*u.size.z);
  let L = u.size.x;
  let nBig = textureSampleLevel(noise, samp, p/(L/8.0), 0.0);
  let nMid = textureSampleLevel(noise, samp, p/(L/16.0)+0.37, 0.0);
  let nSm = textureSampleLevel(noise, samp, p/(L/36.0)+0.11, 0.0);
  // gentle domain warp keeps the puffs from reading as spheres
  let q = p + (vec3f(nBig.r, nBig.b*0.6, nBig.g)-0.5)*vec3f(90.0,50.0,90.0) ;
  let bin = bins[(id.x*BINS/u32(dim.x)) + BINS*(id.z*BINS/u32(dim.z))];
  var d = 460.0; var base = 0.0; var top = 1.0; var dens = 0.0; var wsum = 0.0001;
  for (var i=0u; i<bin.y; i++) {
    let f = puffs[refs[bin.x+i]];
    var v = q - f.c.xyz; let w = wrap(v.xz, L); v = vec3f(w.x, v.y, w.y);
    let k0 = length(v/f.r.xyz); let k1 = length(v/(f.r.xyz*f.r.xyz));
    var e = k0*(k0-1.0)/max(k1,1e-5);
    if (k0 < 0.05) { e = -min(f.r.x,min(f.r.y,f.r.z)); }
    e = smax(e, f.c.w - p.y + (nMid.b-0.5)*46.0, 34.0);
    let wt = exp(-max(e,-60.0)*0.02);
    base += f.c.w*wt; dens += f.r.w*wt; wsum += wt;
    d = smin(d, e, 34.0);
  }
  base /= wsum; dens = dens/wsum;
  let up = clamp((p.y - base)/420.0, 0.0, 1.0);
  // cauliflower billows on the crown, softer torn edges beneath
  let crown = mix(0.45, 1.0, smoothstep(0.05,0.5,up));
  d += ((0.52-nBig.b)*105.0 + (0.5-nMid.b)*62.0 + (0.5-nSm.b)*30.0) * crown;
  for (var i=0u; i<u.tunnels; i++) {
    let t = tunnels[i]; let ab = t.b.xyz - t.a.xyz;
    var ap = p - t.a.xyz; let w = wrap(ap.xz + 0.0, L); ap = vec3f(w.x, ap.y, w.y);
    let h = clamp(dot(ap,ab)/dot(ab,ab),0.0,1.0);
    let c = length(ap-ab*h) - t.a.w + (nMid.b-0.5)*60.0 + (nSm.b-0.5)*24.0;
    d = smax(d, -c, 30.0);
  }
  let edge = smoothstep(0.0, 0.05, uvw.y) * (1.0-smoothstep(0.95,1.0,uvw.y));
  let inside = clamp((24.0 - d)/120.0, 0.0, 1.0)*edge;
  let outside = clamp((d*0.8 - 20.0)/512.0, 0.0, 1.0);
  let kind = clamp(smoothstep(0.02,0.42,up) + (nBig.r-0.5)*0.5, 0.0, 1.0);
  textureStore(outTex, id, vec4f(inside, outside, kind, dens));
}
