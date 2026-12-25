// Additive height field of liquid on the lens: r = water, g = oil. Overlapping drops merge.
struct Drop { p: vec4f, k: vec4f, };
@group(1) @binding(0) var<storage, read> drops : array<Drop>;
struct V { @builtin(position) pos: vec4f, @location(0) p: vec2f, @location(1) @interpolate(flat) d: vec4f, @location(2) @interpolate(flat) k: vec4f, };
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> V {
  let D = drops[ii]; let q = vec2f(f32(vi&1u), f32((vi>>1u)&1u))*2.0-1.0;
  let ab = D.p.xy-D.p.zw; let L = length(ab); var ax = vec2f(0.0,1.0); if (L > 1e-5) { ax = ab/L; }
  let pad = D.k.x*mix(1.3, 2.1, D.k.z);
  let p = select(D.p.zw-ax*pad, D.p.xy+ax*pad, q.x>0.0) + vec2f(-ax.y,ax.x)*q.y*pad;
  var o: V; o.p = p; o.d = D.p; o.k = D.k; o.pos = vec4f(p.x*2.0*F.res.y/F.res.x, p.y*2.0, 0.0, 1.0); return o;
}
@fragment fn fs(i: V) -> @location(0) vec4f {
  let ab = i.d.xy-i.d.zw; let L = length(ab); let r = i.k.x;
  let t = clamp(dot(i.p-i.d.zw, ab)/max(L*L,1e-9), 0.0, 1.0); let run = clamp(L/(r*3.0), 0.0, 1.0);
  let d = length(i.p-mix(i.d.zw, i.d.xy, t));
  if (i.k.z < 0.5) {
    let n = textureSampleLevel(noiseT, sWrap, vec3f(i.p*5.0, i.k.w), 0.0);
    let rad = r*mix(1.0, mix(0.22, 1.0, t*t), run)*(0.72+0.5*n.b);
    let h = sqrt(max(0.0, 1.0-(d*d)/(rad*rad)))*rad*i.k.y;
    return vec4f(h*mix(1.0, mix(smoothstep(0.35,0.6,n.r), 1.0, t), run), 0.0, 0.0, 0.0);
  }
  let n = textureSampleLevel(noiseT, sWrap, vec3f(i.p*1.5, i.k.w), 2.0).b; let m = textureSampleLevel(noiseT, sWrap, vec3f(i.p*4.0, i.k.w), 2.0).b;
  let rad = r*mix(1.0, mix(0.35, 1.0, t), run)*(0.30+1.05*n+0.75*m);
  let e = d/rad; let h = smoothstep(1.0, 0.86, e)*(0.42+0.75*sqrt(max(0.0,1.0-e*e)))*i.k.y*mix(1.0, 0.22+0.78*t*t, run);
  return vec4f(0.0, h, 0.0, 0.0);
}
