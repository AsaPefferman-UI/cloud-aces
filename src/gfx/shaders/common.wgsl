struct Frame {
  viewProj: mat4x4f, prevViewProj: mat4x4f,
  cam: vec4f,          // xyz, time
  right: vec4f,        // scaled by tan(fov/2)*aspect ; w = proj[10]
  up: vec4f,           // scaled by tan(fov/2)       ; w = proj[14]
  fwd: vec4f,          // w = frame index
  prevCam: vec4f,      // w = history valid
  sun: vec4f,          // direction to sun, w = haze density
  sunCol: vec4f,       // w = exposure
  ambTop: vec4f,       // w = xray amount
  ambBot: vec4f,       // w = max steps
  wind: vec4f,         // field offset, w = extinction
  slab: vec4f,         // tile size, y0, height, low-res divisor
  res: vec4f,          // full w,h, low w,h
  jitter: vec4f,       // low-res pixel jitter xy, counts: carves, flashes
  fx: vec4f,           // damage flash, camera cloud density, lens wet flag, dive rush
  carves: array<vec4f,24>,
  flashes: array<vec4f,8>, // pairs: pos+radius, colour
  pilot: vec4f,        // blackout, red-out, blur from close passes (xy, share of screen height)
};
@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var sRep : sampler;     // repeat xz, clamp y
@group(0) @binding(2) var sClamp : sampler;
@group(0) @binding(3) var fieldT : texture_3d<f32>;
@group(0) @binding(4) var lightT : texture_3d<f32>;
@group(0) @binding(5) var noiseT : texture_3d<f32>;
@group(0) @binding(6) var skyT : texture_2d<f32>;
@group(0) @binding(7) var sWrap : sampler;
const PI = 3.14159265;
fn fuv(p: vec3f) -> vec3f { return vec3f((p.x-F.wind.x)/F.slab.x, (p.y-F.slab.y)/F.slab.z, (p.z-F.wind.z)/F.slab.x); }
fn rayDir(uv: vec2f) -> vec3f { // unnormalised, fwd component 1
  return F.fwd.xyz + F.right.xyz*(uv.x*2.0-1.0) + F.up.xyz*(1.0-uv.y*2.0);
}
fn viewDist(depth: f32) -> f32 { return F.up.w/(depth + F.right.w); }
fn remap(v: f32, a: f32, b: f32, c: f32, d: f32) -> f32 { return c + (v-a)/(b-a)*(d-c); }
fn skyColor(d: vec3f) -> vec3f {
  let sh = normalize(F.sun.xz + vec2f(1e-5,0)); let dh = normalize(d.xz + vec2f(1e-5,0));
  let az = acos(clamp(dot(sh,dh),-1.0,1.0))/PI;
  let e = asin(clamp(d.y,-1.0,1.0))/(PI*0.5);
  let v = 0.5 + 0.5*sign(e)*sqrt(abs(e));
  return textureSampleLevel(skyT, sClamp, vec2f(az, v), 0.0).rgb;
}
// optical depth to sun including everything between p and the sun, valid below the slab too
fn sunOD(p0: vec3f) -> f32 {
  var p = p0; let y0 = F.slab.y + 12.0;
  if (p.y < y0) { p += F.sun.xyz*((y0-p.y)/max(F.sun.y,0.06)); }
  let c = fuv(p); if (c.y > 1.0) { return 0.0; }
  return textureSampleLevel(lightT, sRep, c, 0.0).r;
}
fn hash21(p: vec2f) -> f32 { var q = fract(vec3f(p.xyx)*.1031); q += dot(q, q.yzx+33.33); return fract((q.x+q.y)*q.z); }
