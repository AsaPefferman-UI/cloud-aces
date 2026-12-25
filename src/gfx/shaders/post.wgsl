@group(1) @binding(0) var src : texture_2d<f32>;
@group(1) @binding(1) var bloomT : texture_2d<f32>;
@group(1) @binding(2) var lensT : texture_2d<f32>;
fn lensH(p: vec2f) -> vec2f { return textureSampleLevel(lensT, sClamp, p/F.res.xy, 0.0).rg; }
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32((i<<1u)&2u)*2.0-1.0, f32(i&2u)*2.0-1.0, 0.0, 1.0);
}
fn tone(x0: vec3f) -> vec3f { // AgX-like curve
  let m = mat3x3f(0.842479,0.0423283,0.0423757, 0.0784336,0.878468,0.0784336, 0.0792237,0.0791661,0.879142);
  let mi = mat3x3f(1.19687900,-0.05289685,-0.05297163, -0.09802088,1.15190312,-0.09804345, -0.09902974,-0.09896118,1.15107367);
  var v = m*max(x0,vec3f(1e-10));
  v = clamp((log2(v)+12.47393)/16.5, vec3f(0), vec3f(1));
  let v2=v*v; let v4=v2*v2;
  v = 15.5*v4*v2 - 40.14*v4*v + 31.96*v4 - 6.868*v2*v + 0.4298*v2 + 0.1191*v - 0.00232;
  let l = dot(v, vec3f(.2126,.7152,.0722));
  v = pow(max(v,vec3f(0)), vec3f(1.16)); v = l + 1.32*(v-l);  // punchy look
  v = mi*v;
  return clamp(v, vec3f(0), vec3f(1));
}
fn fetch(p: vec2f) -> vec3f { return tone(textureSampleLevel(src, sClamp, p/F.res.xy, 0.0).rgb*F.sunCol.w); }
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(.299,.587,.114)); }
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p0 = pos.xy; var p = p0; let uv = p0/F.res.xy;
  // liquid on the lens: surface slope from the height field bends the picture
  var water = 0.0; var oil = 0.0; var wn = vec2f(0); var on = vec2f(0);
  if (F.fx.z > 0.5) {
    let e = max(1.0, F.res.y/900.0); let h = lensH(p0);
    let gx = lensH(p0+vec2f(e,0))-lensH(p0-vec2f(e,0)); let gy = lensH(p0+vec2f(0,e))-lensH(p0-vec2f(0,e));
    let gw = -vec2f(gx.x,gy.x)*F.res.y/(2.0*e); wn = gw/sqrt(1.0+dot(gw,gw));
    let go = -vec2f(gx.y,gy.y)*F.res.y/(2.0*e)*0.022; on = go/sqrt(1.0+dot(go,go));
    water = smoothstep(0.0004, 0.0016, h.x); oil = clamp(h.y, 0.0, 1.6);
    p -= (wn*0.085*water + on*0.02)*F.res.y;
    p = clamp(p, vec2f(1), F.res.xy-1.0);
  }
  // FXAA on tone-mapped colour
  let m = fetch(p);
  let a = luma(fetch(p+vec2f(-1,-1))); let b = luma(fetch(p+vec2f(1,-1)));
  let c = luma(fetch(p+vec2f(-1,1))); let d = luma(fetch(p+vec2f(1,1))); let lm = luma(m);
  let mn = min(lm,min(min(a,b),min(c,d))); let mx = max(lm,max(max(a,b),max(c,d)));
  var col = m;
  if (mx-mn > max(0.04, mx*0.11)) {
    var dir = vec2f(-((a+b)-(c+d)), (a+c)-(b+d));
    let red = max((a+b+c+d)*0.03125, 0.0078125);
    dir = clamp(dir/(min(abs(dir.x),abs(dir.y))+red), vec2f(-8), vec2f(8));
    let r1 = 0.5*(fetch(p+dir*(1.0/3.0-0.5))+fetch(p+dir*(2.0/3.0-0.5)));
    let r2 = r1*0.5 + 0.25*(fetch(p-dir*0.5)+fetch(p+dir*0.5));
    let l2 = luma(r2); col = select(r2, r1, l2<mn || l2>mx);
  }
  let bl = textureSampleLevel(bloomT, sClamp, p/F.res.xy, 0.0).rgb*F.sunCol.w;
  col = 1.0-(1.0-col)*(1.0-min(tone(bl*0.16)*0.55, vec3f(1)));
  let e2 = (uv-0.5)*vec2f(F.res.x/F.res.y, 1.0); let edgeB = smoothstep(0.24, 0.85, length(e2))*F.fx.w;
  if (edgeB > 0.01) { // the world streams past at the edge of vision in a fast dive
    let dir = (p-F.res.xy*0.5)*edgeB*0.17; let j = hash21(p0+fract(F.cam.w)*37.0); var acc = vec3f(0);
    for (var i=0; i<10; i++) { acc += fetch(p - dir*(f32(i)+j)/10.0); }
    col = mix(col, acc/10.0, clamp(edgeB*4.0, 0.0, 1.0));
  }
  let sm = F.pilot.zw*F.res.y;
  if (dot(sm,sm) > 1.0) { // something tore past: the picture streaks its way, least where you aim
    let k = mix(0.25, 1.0, smoothstep(0.08, 0.5, length(e2))); let j = hash21(p0+fract(F.cam.w)*53.0); var acc = vec3f(0);
    for (var i=0; i<10; i++) { acc += fetch(clamp(p + sm*k*((f32(i)+j)/10.0-0.5), vec2f(1), F.res.xy-1.0)); }
    col = mix(col, acc/10.0, clamp(length(sm)*k/4.0, 0.0, 1.0));
  }
  if (water+oil > 0.001) {
    let skyl = luma(fetch(vec2f(p0.x, p0.y*0.25+F.res.y*0.04)));
    let rim = dot(wn,wn); let lit = max(dot(wn, vec2f(-0.45,-0.89)), 0.0);
    col = mix(col, col*(1.08-0.5*rim*rim) + (0.10+0.55*skyl)*pow(lit,5.0)*0.75, water);
    let T = exp(-oil*vec3f(2.6,3.6,5.6)); col = col*T + vec3f(0.020,0.013,0.007)*(1.0-T);
    let ol = max(dot(on, vec2f(-0.45,-0.89)), 0.0); col += (0.08+0.5*skyl)*pow(ol,2.5)*0.8*smoothstep(0.05,0.4,oil);
  }
  let q = uv-0.5; let v = dot(q*vec2f(1.1,1.0),q*vec2f(1.1,1.0));
  col *= 1.0-v*(0.38+0.35*F.fx.w);
  col = mix(col, vec3f(0.55,0.03,0.01), F.fx.x*smoothstep(0.12,0.5,v));
  col = mix(col, col*vec3f(0.82,1.08,1.04)+vec3f(0.0,0.012,0.012), F.ambTop.w);
  let bk = F.pilot.x;
  if (bk > 0.02) { // blood drains from the eyes: colour goes first, then the edges close in
    col = mix(col, vec3f(luma(col))*0.92, smoothstep(0.05, 0.6, bk)); let rd = length(q*vec2f(1.25,1.0));
    let inner = mix(0.85, -0.12, pow(bk, 0.85)); col *= mix(1.0, 1.0-smoothstep(inner, inner+0.34, rd), smoothstep(0.05, 0.25, bk));
  }
  col = mix(col, vec3f(0.45,0.02,0.01), F.pilot.y*(0.25+smoothstep(0.05,0.45,v)*0.6));
  col += (hash21(p0+fract(F.cam.w)*91.0)-0.5)*0.016;
  return vec4f(col, 1.0);
}
