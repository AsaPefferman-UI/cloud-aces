struct Inst { p: vec4f, v: vec4f, c: vec4f, k: vec4f, }; // pos,size | stretch vec, rot | rgba | kind, seed, emissive, softness
@group(1) @binding(0) var<storage, read> insts : array<Inst>;
@group(1) @binding(1) var depthT : texture_depth_2d;
struct V { @builtin(position) pos: vec4f, @location(0) q: vec2f, @location(1) c: vec4f, @location(2) @interpolate(flat) k: vec4f, @location(3) d: f32, @location(4) light: vec3f, @location(5) amb: vec3f, @location(6) sdir: vec3f, };
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> V {
  let I = insts[ii]; var o: V;
  let q = vec2f(f32(vi&1u), f32((vi>>1u)&1u))*2.0-1.0;
  let R = normalize(F.right.xyz); let U = normalize(F.up.xyz);
  var wp = I.p.xyz;
  let toC = F.cam.xyz - I.p.xyz; let dist = length(toC); let vd = toC/max(dist,0.01);
  if (I.k.x > 2.5) { // disc facing an arbitrary axis (propeller blur)
    let a = normalize(I.v.xyz); let s = normalize(cross(a, vec3f(0.01,1.0,0.02))); wp += (s*q.x + cross(s,a)*q.y)*I.p.w;
  } else if (I.k.x > 1.5) { // streak
    let ax = I.v.xyz; let side = normalize(cross(ax, vd)+vec3f(1e-5));
    let w = max(I.p.w, dist*0.0009);
    wp += ax*q.y + side*q.x*w;
  } else {
    let s = sin(I.v.w); let c = cos(I.v.w); let r = vec2f(q.x*c-q.y*s, q.x*s+q.y*c);
    wp += (R*r.x + U*r.y)*I.p.w;
  }
  o.pos = F.viewProj*vec4f(wp,1.0);
  // coarse transmittance from camera to particle so sprites sit inside the clouds
  var od = 0.0; let N = 14; let ray = -vd; let e = min(dist, 9000.0);
  for (var i=0;i<N;i++) { let x=(f32(i)+0.5)/f32(N);
    let c = fuv(F.cam.xyz + ray*e*x); if (c.y>0.0&&c.y<1.0) { let f = textureSampleLevel(fieldT,sRep,c,0.0); od += smoothstep(0.32,0.8,f.r)*f.a; } }
  var T = exp(-od*e/f32(N)*F.wind.w*0.8); T = mix(T, max(T,0.75), F.ambTop.w);
  o.c = vec4f(I.c.rgb, I.c.a*T); o.k = I.k; o.q = q; o.d = dist;
  let sh = exp(-sunOD(I.p.xyz)*0.8);
  o.light = F.sunCol.rgb*sh*0.26; o.amb = F.ambTop.rgb*0.55+F.ambBot.rgb*0.35;
  o.sdir = vec3f(dot(F.sun.xyz,R), dot(F.sun.xyz,U), -dot(F.sun.xyz,F.fwd.xyz));
  let s2 = sin(-I.v.w); let c2 = cos(-I.v.w);
  o.sdir = vec3f(o.sdir.x*c2-o.sdir.y*s2, o.sdir.x*s2+o.sdir.y*c2, o.sdir.z);
  return o;
}
@fragment fn fs(i: V) -> @location(0) vec4f {
  let dz = textureLoad(depthT, vec2i(i.pos.xy), 0);
  let sd = select(viewDist(dz), 1e6, dz>=1.0); let pd = viewDist(i.pos.z);
  let fade = clamp((sd-pd)/max(i.k.w,0.05), 0.0, 1.0);
  if (fade <= 0.0) { discard; }
  if (i.k.x > 2.5) {
    let r = length(i.q); if (r > 1.0) { discard; }
    let bl = 0.55+0.45*sin(atan2(i.q.y,i.q.x)*2.0+i.k.y); let a = i.c.a*bl*smoothstep(1.0,0.96,r)*smoothstep(0.08,0.3,r)*(0.6+0.7*smoothstep(0.86,0.93,r));
    return vec4f(i.c.rgb*(i.light*0.7+i.amb)*a, a);
  }
  if (i.k.x > 2.1) { // vapor ribbon
    let a = pow(1.0-i.q.x*i.q.x, 1.5)*i.c.a*smoothstep(1.0,5.0,pd); return vec4f(i.c.rgb*(i.light*0.8+i.amb)*a, a);
  }
  if (i.k.x > 1.5) {
    let a = (1.0-i.q.x*i.q.x)*smoothstep(-1.0,0.8,i.q.y)*smoothstep(1.0,0.85,i.q.y);
    return vec4f(i.c.rgb*i.k.z*a*i.c.a, 0.0);
  }
  let r = length(i.q); if (r > 1.0) { discard; }
  if (i.k.x > 0.5) { // glow
    let g = pow(1.0-r, 2.2); return vec4f(i.c.rgb*i.k.z*g*i.c.a*fade, 0.0);
  }
  let n = textureSampleLevel(noiseT, sWrap, vec3f(i.q*0.21+i.k.y*3.1, i.k.y+F.cam.w*0.02), 0.0);
  let nn = n.b*0.65+n.g*0.45;
  let dens = smoothstep(0.0, 0.62, (1.0-r*r)*1.15 - (1.0-nn)*0.85);
  let a = dens*i.c.a*fade*smoothstep(0.5,4.0,pd);
  let N = normalize(vec3f(i.q + (vec2f(n.r,n.a)-0.5)*0.9, sqrt(max(1.0-r*r,0.05))));
  let nl = clamp(dot(N,i.sdir)*0.5+0.5,0.0,1.0);
  let back = pow(max(-i.sdir.z,0.0),3.0)*0.6*(1.0-dens*0.5);
  let col = i.c.rgb*(i.light*(nl*nl+back) + i.amb*(0.7+0.3*N.y)) + i.c.rgb*i.k.z*smoothstep(0.35,0.9,nn);
  return vec4f(col*a, a);
}
