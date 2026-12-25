@group(0) @binding(0) var grid : texture_3d<f32>;
@group(0) @binding(1) var<storage, read_write> o : array<f32>;
@compute @workgroup_size(4,4,4) fn main(@builtin(global_invocation_id) id: vec3u) {
  let d = textureDimensions(grid)/2u; if (any(id >= d)) { return; }
  var s = 0.0;
  for (var i=0u;i<8u;i++) { s += textureLoad(grid, id*2u+vec3u(i&1u,(i>>1u)&1u,(i>>2u)&1u),0).a; }
  o[id.x + d.x*(id.y + d.y*id.z)] = s/8.0;
}
