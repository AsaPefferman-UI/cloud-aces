@group(0) @binding(0) var src : texture_3d<f32>;
@group(0) @binding(1) var dst : texture_storage_3d<rgba8unorm, write>;
@compute @workgroup_size(4,4,4) fn main(@builtin(global_invocation_id) id: vec3u) {
  var s = vec4f(0);
  for (var i=0u;i<8u;i++) { s += textureLoad(src, id*2u + vec3u(i&1u,(i>>1u)&1u,(i>>2u)&1u), 0); }
  textureStore(dst, id, s/8.0);
}
