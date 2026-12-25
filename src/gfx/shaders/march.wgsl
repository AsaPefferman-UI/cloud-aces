@group(1) @binding(0) var depthT : texture_depth_2d;
@group(1) @binding(1) var outCol : texture_storage_2d<rgba16float, write>; // premultiplied in-scatter, transmittance
@group(1) @binding(2) var outMeta : texture_storage_2d<rgba16float, write>; // cloud distance, sun shaft visibility, scene distance

fn profileOf(f: vec4f) -> f32 { return clamp((f.r*120.0-24.0)/96.0, 0.0, 1.0); }

fn carve(p: vec3f) -> f32 {
  var k = 1.0; let n = u32(F.jitter.z);
  for (var i=0u;i<n;i++) { let c = F.carves[i]; let d = p-c.xyz; let r = abs(c.w); k *= smoothstep(r*r*0.12, r*r, dot(d,d)); }
  return k;
}
// Nubis-style up-rezzing: erode the smooth dimensional profile with wispy/billowy detail.
fn density(p: vec3f, f: vec4f, t: f32, fine: bool) -> f32 {
  let prof = profileOf(f);
  if (prof <= 0.0) { return 0.0; }
  let evolve = vec3f(F.wind.x*0.35, -F.cam.w*0.9, F.wind.z*0.35);
  let q = p - F.wind.xyz - evolve*0.4;
  let lod = clamp(log2(max(t,1.0)/900.0), 0.0, 5.0);
  let n = textureSampleLevel(noiseT, sWrap, q/410.0, lod);
  let kind = f.b;
  let wispy = mix(n.r, n.g, prof);
  let g = pow(prof, 0.25);
  let billowy = mix((1.0-n.b)*0.80, (1.0-n.a)*0.66, g);
  var comp = mix(wispy, billowy, kind);
  if (fine && t < 1400.0) {
    let h = textureSampleLevel(noiseT, sWrap, q/71.0 + vec3f(n.g,n.a,n.r)*0.12, clamp(log2(max(t,1.0)/220.0),0.0,4.0));
    let hw = mix(h.g, h.r, 0.4); let hb = 1.0-h.a;
    let near = 1.0-smoothstep(500.0,1400.0,t);
    comp += (mix(hw, hb*0.8, kind)-0.42)*0.34*near;
    if (t < 170.0) {
      let v = textureSampleLevel(noiseT, sWrap, q/17.0, 0.0);
      comp += (v.g-0.5)*0.26*(1.0-smoothstep(60.0,170.0,t));
    }
  }
  comp = clamp(comp, 0.0, 0.97);
  var d = clamp((prof-comp*0.86)/(1.0-comp*0.86), 0.0, 1.0);
  let ds = f.a;
  d = clamp(d*mix(2.0,3.1,kind), 0.0, 1.0);
  d = pow(d, mix(0.42,0.75,ds)) * ds;
  return d;
}
fn hg(c: f32, g: f32) -> f32 { let g2=g*g; return (1.0-g2)/(4.0*PI*pow(max(1.0+g2-2.0*g*c,1e-4),1.5)); }

@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let low = vec2u(F.res.zw); if (any(id.xy >= low)) { return; }
  let full = min(vec2u(vec2f(id.xy)*F.slab.w + F.jitter.xy), vec2u(F.res.xy)-1u);
  let uv = (vec2f(full)+0.5)/F.res.xy;
  let rd0 = rayDir(uv); let rl = length(rd0); let rd = rd0/rl;
  let depth = textureLoad(depthT, full, 0);
  let isSky = depth >= 1.0;
  let sceneT = select(viewDist(depth)*rl, 60000.0, isSky);
  let ro = F.cam.xyz;
  let fi = F.fwd.w;
  let px = vec2f(id.xy) + 5.588238*(fi % 64.0);
  let ign = fract(52.9829189*fract(dot(px, vec2f(0.06711056,0.00583715))));

  // slab intersection
  let yA = F.slab.y; let yB = F.slab.y+F.slab.z;
  var t0 = 0.0; var t1 = min(sceneT, 46000.0);
  if (abs(rd.y) > 1e-5) {
    let a = (yA-ro.y)/rd.y; let b = (yB-ro.y)/rd.y;
    t0 = max(t0, min(a,b)); t1 = min(t1, max(a,b));
  } else if (ro.y<yA || ro.y>yB) { t1 = -1.0; }

  let c = dot(rd, F.sun.xyz);
  let sig = F.wind.w;
  var T = 1.0; var L = vec3f(0); var dSum = 0.0; var dW = 0.0;
  let maxS = i32(F.ambBot.w);
  // phase per multiple-scattering octave
  var ph: array<f32,4>; var g = 1.0;
  for (var i=0;i<4;i++) { ph[i] = mix(hg(c, 0.82*g), hg(c, -0.22*g), 0.38) + 0.10*hg(c, 0.965*g)*f32(i==0); g *= 0.55; }
  let nFlash = u32(F.jitter.w);
  if (t1 > t0) {
    var t = t0 + ign*max(4.0, t0*0.01);
    for (var i=0; i<maxS; i++) {
      if (t >= t1 || T < 0.012) { break; }
      let p = ro + rd*t;
      let f = textureSampleLevel(fieldT, sRep, fuv(p), 0.0);
      let fineStep = clamp(t*0.0060, 3.0, 110.0)*(1.0 + 1.6*(1.0-T));
      let outD = f.g*512.0;
      if (f.r <= 0.2 ) { t += max(outD, fineStep*(0.8+0.4*ign)); continue; }
      var d = density(p, f, t, true);
      if (t < 1600.0 && d > 0.0 && F.jitter.z > 0.0) { d *= carve(p); }
      if (d > 0.004) {
        let st = min(fineStep, t1-t);
        // near-field self shadowing with detail, then the cached grid for everything beyond
        var od = 0.0;
        if (t < 9000.0) {
          let s1 = 14.0; let s2 = 44.0;
          let p1 = p + F.sun.xyz*s1; let p2 = p + F.sun.xyz*s2;
          od = density(p1, textureSampleLevel(fieldT,sRep,fuv(p1),0.0), t, t<900.0)*28.0
             + density(p2, textureSampleLevel(fieldT,sRep,fuv(p2),0.0), t, false)*38.0;
          od *= sig;
          od += textureSampleLevel(lightT, sRep, fuv(p + F.sun.xyz*66.0), 0.0).r;
        } else { od = textureSampleLevel(lightT, sRep, fuv(p + F.sun.xyz*20.0), 0.0).r + d*sig*22.0; }
        let lg = textureSampleLevel(lightT, sRep, fuv(p), 0.0);
        let prof = profileOf(f);
        // multiple scattering octaves: each broader and less attenuated
        var sunL = 0.0; var a = 1.0; var b = 1.0;
        for (var o=0;o<4;o++) { sunL += b*ph[o]*exp(-od*a); a *= 0.36; b *= 0.62; }
        // edges hold less in-scattered energy than interiors (dark-edge look), fades when back lit
        let powder = mix(1.0, 0.42+0.58*(1.0-exp(-prof*3.4 - d*1.1)), clamp(0.75-0.6*c,0.0,1.0));
        let hgt = clamp((p.y-yA)/F.slab.z,0.0,1.0);
        let ambT = exp(-lg.g*0.30)*0.72 + exp(-lg.g*0.07)*0.28;
        let ambB = exp(-lg.b*0.34)*0.6 + exp(-lg.b*0.08)*0.15;
        let cav = mix(0.62, 1.0, clamp(1.0-prof*0.55,0.0,1.0));
        var S = F.sunCol.rgb*sunL*powder*2.9 + (F.ambTop.rgb*ambT + F.ambBot.rgb*ambB)*cav*(0.9+0.2*hgt);
        for (var k=0u;k<nFlash;k++) {
          let fl = F.flashes[k*2u]; let dv = length(p-fl.xyz);
          S += F.flashes[k*2u+1u].rgb*exp(-dv/(fl.w*0.55))/(1.0+dv*dv/(fl.w*fl.w)*6.0);
        }
        let e = max(d*sig,1e-6);
        let tr = exp(-e*st);
        L += T*S*(1.0-tr);
        let w = T*(1.0-tr);
        dSum += w*t; dW += w;
        T *= tr;
        t += st;
      } else { t += max(outD, fineStep); }
    }
  }
  if (T < 0.013) { T = 0.0; }
  let cd = select(min(sceneT, 30000.0), dSum/max(dW,1e-5), dW > 1e-4);

  // crepuscular shafts: average sun visibility through the haze
  let sEnd = min(min(sceneT, select(60000.0, cd*1.15, T<0.3)), 9000.0);
  var vis = 0.0; var wv = 0.0;
  let NS = 14;
  for (var i=0;i<NS;i++) {
    let x = (f32(i)+ign)/f32(NS); let ts = sEnd*x*x; let dt = x;
    let p = ro + rd*ts; let w = dt*exp(-max(p.y,0.0)/1500.0);
    vis += w*exp(-sunOD(p)*0.9); wv += w;
  }
  textureStore(outCol, id.xy, vec4f(L, T));
  textureStore(outMeta, id.xy, vec4f(cd, vis/max(wv,1e-4), sceneT, 0.0));
}
