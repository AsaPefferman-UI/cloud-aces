@group(0) @binding(0) var src : texture_2d<f32>;
@group(0) @binding(1) var s : sampler;
@group(0) @binding(2) var dst : texture_storage_2d<rgba16float, write>;
@group(0) @binding(3) var<uniform> k : vec4f; // mode 0 prefilter 1 down 2 up
@group(0) @binding(4) var base : texture_2d<f32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let d = textureDimensions(dst); if (any(id.xy>=d)) { return; }
  let uv = (vec2f(id.xy)+0.5)/vec2f(d); let px = 1.0/vec2f(textureDimensions(src));
  var c = vec3f(0);
  if (k.x < 1.5) {
    for (var y=-1;y<=1;y++) { for (var x=-1;x<=1;x++) {
      var q = textureSampleLevel(src, s, uv+vec2f(f32(x),f32(y))*px*1.3, 0.0).rgb;
      if (k.x < 0.5) { q = min(q, vec3f(60)); let l = max(q.r,max(q.g,q.b)); q *= max(l-k.y,0.0)/max(l,1e-4); q /= 1.0+l*0.04; }
      c += q/9.0;
    }}
  } else {
    for (var y=-1;y<=1;y++) { for (var x=-1;x<=1;x++) {
      c += textureSampleLevel(src, s, uv+vec2f(f32(x),f32(y))*px, 0.0).rgb*f32((2-abs(x))*(2-abs(y)))/16.0;
    }}
    c = c*0.9 + textureLoad(base, id.xy, 0).rgb;
  }
  textureStore(dst, id.xy, vec4f(c,1));
}
