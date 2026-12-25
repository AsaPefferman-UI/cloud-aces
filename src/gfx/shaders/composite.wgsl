@group(1) @binding(0) var depthT : texture_depth_2d;
@group(1) @binding(1) var sceneT_ : texture_2d<f32>;
@group(1) @binding(2) var cloudC : texture_2d<f32>;
@group(1) @binding(3) var cloudM : texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32((i<<1u)&2u)*2.0-1.0, f32(i&2u)*2.0-1.0, 0.0, 1.0);
}
fn fogT(h: f32, dy: f32, t: f32) -> f32 {
  let H = 1500.0; let k = dy*t/H;
  let a = select((1.0-exp(-k))/k, 1.0, abs(k) < 1e-3);
  return exp(-F.sun.w*exp(-max(h,0.0)/H)*t*a);
}
fn fogCol(rd: vec3f, vis: f32) -> vec3f {
  let c = max(dot(rd,F.sun.xyz),0.0);
  let hz = skyColor(normalize(vec3f(rd.x, max(rd.y,0.0)*0.6+0.035, rd.z)));
  let g = F.sunCol.rgb*(0.012 + 0.09*pow(c,6.0) + 0.16*pow(c,48.0));
  return hz*mix(0.60,0.95,vis) + g*vis*vis;
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let id = vec2i(pos.xy); let uv = pos.xy/F.res.xy;
  let rd0 = rayDir(uv); let rl = length(rd0); let rd = rd0/rl;
  let depth = textureLoad(depthT, id, 0);
  let sky = depth >= 1.0;
  let t = select(viewDist(depth)*rl, 60000.0, sky);
  var cl = textureLoad(cloudC, id, 0); let m = textureLoad(cloudM, id, 0);
  var col: vec3f;
  let ro = F.cam.xyz;
  if (sky) {
    col = skyColor(rd);
    let c = dot(rd, F.sun.xyz);
    // high cirrus sheet
    if (rd.y > 0.01) {
      let q = (ro.xz + rd.xz*((7500.0-ro.y)/rd.y))/9000.0 + F.wind.xz/20000.0;
      let w = textureSampleLevel(noiseT, sWrap, vec3f(q.x*0.23, 0.31, q.y*0.10), 0.0);
      let s = textureSampleLevel(noiseT, sWrap, vec3f(q.x*1.5+w.r*0.22, 0.62, q.y*0.30+w.g*0.10), 0.0);
      let a = smoothstep(0.42,0.95, w.r*0.75+s.r*0.42)*smoothstep(0.02,0.22,rd.y)*0.42;
      col = mix(col, F.sunCol.rgb*(0.075+0.32*pow(max(c,0.0),24.0)) + F.ambTop.rgb*0.4, a);
    }
    let disc = smoothstep(0.99994, 0.99997, c);
    col += F.sunCol.rgb*(disc*90.0 + 0.5*pow(max(c,0.0),1400.0));
  } else {
    col = textureLoad(sceneT_, id, 0).rgb;
    let wp = ro + rd*t;
    let sh = exp(-sunOD(wp)*0.55);
    col *= mix(vec3f(0.34,0.38,0.46), vec3f(1.0), sh);
    let ft = fogT(ro.y, rd.y, t);
    col = col*ft + fogCol(rd, m.y)*(1.0-ft);
  }
  let xr = F.ambTop.w;
  if (cl.a < 0.999) {
    let ct = m.x; let ft = fogT(ro.y, rd.y, ct);
    var cc = cl.rgb*ft + fogCol(rd, m.y)*(1.0-ft)*(1.0-cl.a);
    var a = cl.a;
    if (xr > 0.0) {
      let lum = dot(cc, vec3f(.3,.5,.2));
      cc = mix(cc, vec3f(0.10,0.62,0.55)*lum*0.30, xr);
      a = mix(a, max(a, 0.80), xr);
    }
    col = col*a + cc;
  }
  // light added by shafts over clear sky
  if (sky) { col += cl.a*F.sunCol.rgb*max(m.y-0.55,0.0)*0.008*(1.0+5.0*pow(max(dot(rd,F.sun.xyz),0.0),8.0))*smoothstep(0.35,0.0,rd.y); }
  return vec4f(max(col,vec3f(0)), 1.0);
}
