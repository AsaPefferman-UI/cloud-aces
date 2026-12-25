@group(1) @binding(0) var depthT : texture_depth_2d;
@group(1) @binding(1) var lowC : texture_2d<f32>;
@group(1) @binding(2) var lowM : texture_2d<f32>;
@group(1) @binding(3) var histC : texture_2d<f32>;
@group(1) @binding(4) var histM : texture_2d<f32>;
@group(1) @binding(5) var outC : texture_storage_2d<rgba16float, write>;
@group(1) @binding(6) var outM : texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let full = vec2u(F.res.xy); if (any(id.xy >= full)) { return; }
  let uv = (vec2f(id.xy)+0.5)/F.res.xy;
  let rd0 = rayDir(uv); let rl = length(rd0);
  let depth = textureLoad(depthT, id.xy, 0);
  let sceneT = select(viewDist(depth)*rl, 60000.0, depth>=1.0);
  let lp = (vec2f(id.xy) - F.jitter.xy)/F.slab.w;   // position in low-res sample grid
  let ci = vec2i(round(lp)); let hi = vec2i(F.res.zw)-1;
  var c = vec4f(0); var m = vec3f(0); var ws = 0.0;
  var m1 = vec4f(0); var m2 = vec4f(0); var n = 0.0; var near = 0.0;
  for (var y=-1;y<=1;y++) { for (var x=-1;x<=1;x++) {
    let q = clamp(ci+vec2i(x,y), vec2i(0), hi);
    let s = textureLoad(lowC, q, 0); let mm = textureLoad(lowM, q, 0);
    let dd = vec2f(ci+vec2i(x,y))-lp; let r2 = dot(dd,dd);
    // a sample is unusable if the scene cuts its ray much shorter/longer and cloud lies in between
    let rel = abs(mm.z-sceneT)/max(min(mm.z,sceneT),1.0);
    let sim = exp(-min(rel*4.0,18.0)) + 1e-6;
    let w = exp(-r2*2.2)*sim;
    c += s*w; m += mm.xyz*w; ws += w;
    if (sim > 0.2) { m1 += s; m2 += s*s; n += 1.0; }
    near = max(near, exp(-r2*3.0)*min(sim,1.0));
  }}
  c /= ws; m /= ws;
  var outc = c; var outm = vec4f(m.xy, sceneT, 1.0);
  if (F.prevCam.w > 0.5) {
    let wp = F.cam.xyz + rd0/rl*max(m.x, 8.0);
    let pc = F.prevViewProj*vec4f(wp,1.0);
    let puv = vec2f(pc.x, -pc.y)/pc.w*0.5+0.5;
    if (pc.w > 0.0 && all(puv > vec2f(0)) && all(puv < vec2f(1))) {
      let hc = textureSampleLevel(histC, sClamp, puv, 0.0);
      let hm = textureLoad(histM, vec2i(puv*F.res.xy), 0);
      let hs = hm.z;
      // reject history that was cut off by a nearer object (or vice versa)
      let ok = f32(abs(hs-sceneT)/max(min(hs,sceneT),1.0) < 0.35 || (hs > m.x*1.3 && sceneT > m.x*1.3));
      let mean = m1/max(n,1.0); let sd = sqrt(max(m2/max(n,1.0)-mean*mean, vec4f(0)));
      let gam = mix(2.6, 1.7, clamp(length(F.cam.xyz-F.prevCam.xyz)*14.0/max(m.x,30.0),0.0,1.0));
      let cl = select(hc, clamp(hc, mean-sd*gam-0.004, mean+sd*gam+0.004), n > 2.0);
      let a = clamp(mix(0.03, 0.12, near), 0.0, 1.0);
      outc = mix(c, mix(cl, c, a), ok);
      outm.y = mix(m.y, mix(hm.y, m.y, 0.09), ok);
    }
  }
  outc.w = clamp(outc.w,0.0,1.0);
  textureStore(outC, id.xy, max(outc, vec4f(0)));
  textureStore(outM, id.xy, outm);
}
