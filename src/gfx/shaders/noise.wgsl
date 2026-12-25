// Tileable 3D detail noise. R/G = low/high frequency wispy (curl-warped), B/A = low/high frequency billowy.
@group(0) @binding(0) var outTex : texture_storage_3d<rgba8unorm, write>;

fn hash3(p: vec3i, per: i32) -> vec3f {
  let q = vec3u(((p % per) + per) % per);
  var h = q * vec3u(1664525u, 22695477u, 214013u) + vec3u(1013904223u, 1u, 2531011u) * u32(per);
  h.x += h.y * h.z; h.y += h.z * h.x; h.z += h.x * h.y;
  h ^= h >> vec3u(16u);
  h.x += h.y * h.z; h.y += h.z * h.x; h.z += h.x * h.y;
  return vec3f(h & vec3u(0xffffu)) / 65535.0;
}
fn grad(p: vec3i, per: i32, f: vec3f) -> f32 { return dot(hash3(p, per) * 2.0 - 1.0, f); }
fn perlin(p: vec3f, per: i32) -> f32 {
  let i = vec3i(floor(p)); let f = fract(p);
  let u = f*f*f*(f*(f*6.0-15.0)+10.0);
  let o = vec2i(0,1);
  return mix(
    mix(mix(grad(i, per, f), grad(i+o.yxx, per, f-vec3f(1,0,0)), u.x), mix(grad(i+o.xyx, per, f-vec3f(0,1,0)), grad(i+o.yyx, per, f-vec3f(1,1,0)), u.x), u.y),
    mix(mix(grad(i+o.xxy, per, f-vec3f(0,0,1)), grad(i+o.yxy, per, f-vec3f(1,0,1)), u.x), mix(grad(i+o.xyy, per, f-vec3f(0,1,1)), grad(i+o.yyy, per, f-vec3f(1,1,1)), u.x), u.y), u.z);
}
fn worley(p: vec3f, per: i32) -> f32 {
  let i = vec3i(floor(p)); let f = fract(p); var d = 9.0;
  for (var z=-1; z<=1; z++) { for (var y=-1; y<=1; y++) { for (var x=-1; x<=1; x++) {
    let c = vec3i(x,y,z); let v = vec3f(c) + hash3(i+c, per) - f; d = min(d, dot(v,v));
  }}}
  return clamp(1.0 - sqrt(d), 0.0, 1.0);
}
fn billow(p: vec3f, f: i32) -> f32 {
  return worley(p*f32(f), f)*0.55 + worley(p*f32(f*2), f*2)*0.29 + worley(p*f32(f*4), f*4)*0.16;
}
fn warp(p: vec3f, f: i32) -> vec3f {
  let e = 0.35; let q = p * f32(f);
  let a = perlin(q + vec3f(0,e,0), f) - perlin(q - vec3f(0,e,0), f);
  let b = perlin(q + vec3f(0,0,e), f) - perlin(q - vec3f(0,0,e), f);
  let c = perlin(q + vec3f(e,0,0), f) - perlin(q - vec3f(e,0,0), f);
  return vec3f(a-b, b-c, c-a);
}
@compute @workgroup_size(4,4,4) fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = f32(textureDimensions(outTex).x);
  let p = (vec3f(id) + 0.5) / n;
  let w = p + warp(p, 4)*0.09 + warp(p, 8)*0.035;
  let wl = 1.0 - billow(w, 4);
  let wh = 1.0 - billow(w, 9);
  let bl = billow(p + warp(p,4)*0.015, 5);
  let bh = billow(p, 11);
  let r = vec4f(wl, wh, bl, bh);
  textureStore(outTex, id, clamp((r - vec4f(.22,.22,.18,.18)) / vec4f(.62), vec4f(0), vec4f(1)));
}
