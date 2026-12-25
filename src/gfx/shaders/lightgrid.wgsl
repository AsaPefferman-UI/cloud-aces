// Cached optical depth: R toward the sun, G toward the zenith, B toward the ground, A local mass.
struct P { size: vec3f, y0: f32, sun: vec3f, sigma: f32, };
@group(0) @binding(0) var outTex : texture_storage_3d<rgba16float, write>;
@group(0) @binding(1) var field : texture_3d<f32>;
@group(0) @binding(2) var samp : sampler;
@group(0) @binding(3) var<uniform> u : P;
fn dens(p: vec3f) -> f32 {
  let y = (p.y-u.y0)/u.size.y; if (y<0.0 || y>1.0) { return 0.0; }
  let f = textureSampleLevel(field, samp, vec3f(p.x/u.size.x, y, p.z/u.size.z), 0.0);
  let prof = clamp((f.r*120.0-24.0)/96.0,0.0,1.0);
  return smoothstep(0.12,0.75,prof)*f.a;
}
fn march(p: vec3f, dir: vec3f, first: f32, grow: f32, n: i32) -> f32 {
  var t = 0.0; var s = first; var od = 0.0;
  for (var i=0;i<n;i++) { od += dens(p + dir*(t+s*0.5))*s; t += s; s *= grow; }
  return od*u.sigma;
}
@compute @workgroup_size(4,4,4) fn main(@builtin(global_invocation_id) id: vec3u) {
  let dim = vec3f(textureDimensions(outTex));
  let c = (vec3f(id)+0.5)/dim;
  let p = vec3f(c.x*u.size.x, u.y0 + c.y*u.size.y, c.z*u.size.z);
  let up = 0.5*march(p, vec3f(0,1,0), 22.0, 1.17, 18)
         + 0.25*march(p, normalize(vec3f(.8,1,.3)), 22.0, 1.17, 14)
         + 0.25*march(p, normalize(vec3f(-.6,1,-.7)), 22.0, 1.17, 14);
  textureStore(outTex, id, vec4f(march(p, u.sun, 20.0, 1.13, 30), up, march(p, vec3f(0,-1,0), 22.0, 1.17, 16), dens(p)));
}
