"""Shared Blender helpers: geometry builders, node materials, atlas baking, GLB export."""
import bpy, bmesh, math, os, numpy as np
from mathutils import Vector, Matrix
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'models')
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = 32
    try:
        p = bpy.context.preferences.addons['cycles'].preferences
        for t in ('OPTIX', 'CUDA'):
            try: p.compute_device_type = t; break
            except TypeError: pass
        p.get_devices()
        for d in p.devices: d.use = d.type != 'CPU'
        s.cycles.device = 'GPU'
    except Exception as e: print('GPU setup:', e)
    s.view_settings.view_transform = 'Standard'
def mesh(name, verts, faces, mat=None, smooth=True, angle=40):
    m = bpy.data.meshes.new(name); m.from_pydata([tuple(v) for v in verts], [], faces); m.validate(); m.update()
    bm = bmesh.new(); bm.from_mesh(m); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(m); bm.free()
    o = bpy.data.objects.new(name, m); bpy.context.collection.objects.link(o)
    if mat: m.materials.append(mat)
    if smooth: m.shade_smooth(); m.set_sharp_from_angle(angle=math.radians(angle))
    return o
def xform(o, M): o.data.transform(M); o.data.update(); return o
def grid_faces(nu, nv, closeu=False):
    f = []
    for i in range(nv - 1):
        for j in range(nu if closeu else nu - 1):
            a = i * nu + j; b = i * nu + (j + 1) % nu; f.append((a, b, b + nu, a + nu))
    return f
def loft(name, secs, mat, n=28, cap=True):
    """secs: (y, half width, half height up, half height down, z centre, superellipse exponent)"""
    v = []; a = np.linspace(0, 2 * math.pi, 1441); c, s = np.cos(a), np.sin(a)
    for y, w, hu, hd, zc, e in secs:   # points spaced evenly round the outline, so corners stay round and flats stay clean
        X = w * np.sign(c) * np.abs(c) ** (2 / e); Z = zc + np.where(s > 0, hu, hd) * np.sign(s) * np.abs(s) ** (2 / e)
        L = np.concatenate([[0], np.cumsum(np.hypot(np.diff(X), np.diff(Z)))]); q = np.linspace(0, L[-1], n, endpoint=False)
        v += [(float(p), y, float(r)) for p, r in zip(np.interp(q, L, X), np.interp(q, L, Z))]
    f = grid_faces(n, len(secs), True)
    if cap: f += [tuple(range(n)), tuple(range((len(secs) - 1) * n, len(secs) * n))]
    return mesh(name, v, f, mat)
def lathe(name, prof, mat, n=28, axis='Y', cap=False, angle=40):
    v = []
    for r, h in prof:
        for j in range(n):
            a = 2 * math.pi * j / n
            v.append((r * math.cos(a), h, r * math.sin(a)) if axis == 'Y' else (r * math.cos(a), r * math.sin(a), h) if axis == 'Z' else (h, r * math.cos(a), r * math.sin(a)))
    f = grid_faces(n, len(prof), True)
    if cap: f += [tuple(range(n)), tuple(range((len(prof) - 1) * n, len(prof) * n))]
    return mesh(name, v, f, mat, angle=angle)
def bar(name, a, b, w, t, mat, n=8, up=(0, 1, 0)):
    """streamlined strut: long axis of the section follows `up`"""
    a, b = Vector(a), Vector(b); d = (b - a).normalized(); u = Vector(up); u = (u - d * u.dot(d)); u = u.normalized() if u.length > 1e-4 else d.orthogonal().normalized(); s = d.cross(u)
    v = [p + u * (math.cos(2 * math.pi * j / n) * w / 2) + s * (math.sin(2 * math.pi * j / n) * t / 2) for p in (a, b) for j in range(n)]
    return mesh(name, v, grid_faces(n, 2, True) + [tuple(range(n)), tuple(range(n, 2 * n))], mat)
def strut(name, a, b, w, t, mat, n=16):
    """tapered teardrop strut, blunt edge forward"""
    a, b = Vector(a), Vector(b); d = (b - a).normalized(); u = Vector((0, 1, 0)); u = (u - d * u.dot(d)).normalized(); s = d.cross(u); v = []
    st = [(0, .74), (.05, .80), (.16, .91), (.34, .98), (.5, 1), (.66, .98), (.84, .91), (.95, .80), (1, .74)]
    for q, k in st:
        for j in range(n): h = 2 * math.pi * j / n; c = math.cos(h); v.append(a.lerp(b, q) + u * (c * w / 2 * k) + s * (math.sin(h) * t / 2 * (1 + .32 * c) * k))
    return mesh(name, v, grid_faces(n, len(st), True) + [tuple(range(n)), tuple(range((len(st) - 1) * n, len(st) * n))], mat)
def pchip(ys, rows, out):
    """monotone cubic through control sections: smooth curves without overshoot"""
    x = -np.array(ys, float); V = np.array(rows, float); h = np.diff(x)[:, None]; d = np.diff(V, axis=0) / h; m = np.zeros_like(V); m[0], m[-1] = d[0], d[-1]
    w1, w2 = 2 * h[1:] + h[:-1], h[1:] + 2 * h[:-1]; ok = d[:-1] * d[1:] > 0
    with np.errstate(divide='ignore', invalid='ignore'): m[1:-1] = np.where(ok, (w1 + w2) / (w1 / d[:-1] + w2 / d[1:]), 0)
    res = []
    for y in out:
        i = int(np.clip(np.searchsorted(x, -y, 'right') - 1, 0, len(x) - 2)); H = h[i]; t = (-y - x[i]) / H
        res.append(tuple(float(q) for q in (2 * t**3 - 3 * t**2 + 1) * V[i] + (t**3 - 2 * t**2 + t) * H * m[i] + (3 * t**2 - 2 * t**3) * V[i + 1] + (t**3 - t**2) * H * m[i + 1]))
    return res
def organic(objs, name, voxel=.012, keep=1.):
    """melt overlapping shapes into one smooth skin"""
    m = objs[0].data.materials[0]; o = join(objs, name); mod(o, 'REMESH', mode='VOXEL', voxel_size=voxel); mod(o, 'SMOOTH', factor=.5, iterations=5)
    if keep < 1: mod(o, 'DECIMATE', ratio=keep)
    o.data.materials.clear(); o.data.materials.append(m)
    for p in o.data.polygons: p.material_index = 0
    o.data.shade_smooth(); return o
def tube(name, a, b, r, mat, n=8): return bar(name, a, b, 2 * r, 2 * r, mat, n)
def path_tube(name, pts, r, mat, n=8):
    v = []; P = [Vector(p) for p in pts]
    for i, p in enumerate(P):
        d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized(); u = d.cross(Vector((0, 0, 1))); u = u.normalized() if u.length > .01 else Vector((1, 0, 0)); s = d.cross(u)
        rr = r[i] if isinstance(r, (list, tuple)) else r
        v += [p + (u * math.cos(2 * math.pi * j / n) + s * math.sin(2 * math.pi * j / n)) * rr for j in range(n)]
    return mesh(name, v, grid_faces(n, len(P), True) + [tuple(range(n)), tuple(range((len(P) - 1) * n, len(P) * n))], mat)
def box(name, c, s, mat, bevel=0.0):
    v = [(c[0] + x * s[0] / 2, c[1] + y * s[1] / 2, c[2] + z * s[2] / 2) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
    o = mesh(name, v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], mat)
    if bevel: mod(o, 'BEVEL', width=bevel, segments=2, limit_method='ANGLE')
    return o
def ball(name, c, r, mat, seg=16, rings=10):
    r = (r, r, r) if isinstance(r, (int, float)) else r
    v = [(c[0] + r[0] * math.sin(t) * math.cos(p), c[1] + r[1] * math.sin(t) * math.sin(p), c[2] + r[2] * math.cos(t)) for t in [math.pi * max(i, .02) / rings if i < rings else math.pi * .998 for i in range(rings + 1)] for p in [2 * math.pi * j / seg for j in range(seg)]]
    return mesh(name, v, grid_faces(seg, rings + 1, True) + [tuple(range(seg)), tuple(range(rings * seg, rings * seg + seg))], mat)
def plate(name, outline, th, mat, plane='XY', offs=0.0, bevel=0.012, seg=2):
    """flat bevelled panel from a closed 2D outline"""
    n = len(outline); v = []
    for s in (-1, 1):
        for a, b in outline: v.append((a, b, offs + s * th / 2) if plane == 'XY' else (offs + s * th / 2, a, b))
    f = [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    o = mesh(name, v, f, mat)
    if bevel: mod(o, 'BEVEL', width=bevel, segments=seg, limit_method='ANGLE', angle_limit=math.radians(50))
    return o
def smooth_outline(pts, it=2):
    for _ in range(it): pts = [q for i in range(len(pts)) for q in ((pts[i][0] * .75 + pts[(i + 1) % len(pts)][0] * .25, pts[i][1] * .75 + pts[(i + 1) % len(pts)][1] * .25), (pts[i][0] * .25 + pts[(i + 1) % len(pts)][0] * .75, pts[i][1] * .25 + pts[(i + 1) % len(pts)][1] * .75))]
    return pts
def active(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def mod(o, kind, **k):
    active(o); m = o.modifiers.new(kind, kind)
    for a, b in k.items(): setattr(m, a, b)
    bpy.ops.object.modifier_apply(modifier=m.name); return o
def cut(o, c):
    mod(o, 'BOOLEAN', object=c, operation='DIFFERENCE', solver='EXACT'); bpy.data.objects.remove(c); return o
def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join(); o = bpy.context.object; o.name = o.data.name = name; return o
def origin(o, p):
    o.data.transform(Matrix.Translation(-Vector(p))); o.location = p
def tris(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)

# ---------- images / paint ----------
def image(name, arr, color=True):
    h, w = arr.shape[:2]; im = bpy.data.images.new(name, w, h, alpha=False, float_buffer=False); im.colorspace_settings.name = 'sRGB' if color else 'Non-Color'
    a = np.ones((h, w, 4), np.float32); a[..., :3] = np.clip(arr, 0, 1); im.pixels.foreach_set(a.ravel()); im.pack(); return im
def himage(name, arr, scale=.02):
    """float height map in metres, stored as 0..1 of +-scale so it stays smooth"""
    h, w = arr.shape; im = bpy.data.images.new(name, w, h, alpha=False, float_buffer=True); im.colorspace_settings.name = 'Non-Color'
    a = np.ones((h, w, 4), np.float32); a[..., :3] = (np.clip(arr / scale, -1, 1) * .5 + .5)[..., None]; im.pixels.foreach_set(a.ravel()); im.pack(); return im
def vnoise(x, y, seed=0):
    def h(i, j): n = np.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453; return n - np.floor(n)
    i, j = np.floor(x), np.floor(y); u, v = x - i, y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v)
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v
def fbm(x, y, o=4, seed=0):
    s = 0; a = .5
    for k in range(o): s = s + a * vnoise(x * 2 ** k, y * 2 ** k, seed + k); a *= .5
    return s / (1 - .5 ** o)
def hexc(h): return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], np.float32)

# ---------- materials ----------
class Mat:
    """Node material that can expose colour / roughness / metal through emission for baking."""
    def __init__(s, name, color='888888', rough=.6, metal=0., var=.12, scale=6., bump=0., bscale=60.):
        s.m = bpy.data.materials.new(name); s.m.use_nodes = True; s.t = s.m.node_tree; s.t.nodes.clear(); n = s.n
        s.out = n('ShaderNodeOutputMaterial'); s.bs = n('ShaderNodeBsdfPrincipled'); s.em = n('ShaderNodeEmission'); s.tc = n('ShaderNodeTexCoord')
        s.L(s.bs.outputs[0], s.out.inputs[0]); c = n('ShaderNodeRGB'); c.outputs[0].default_value = (*[srgb(v) for v in hexc(color)], 1); s.col = c.outputs[0]
        s.rough, s.metal = s.val(rough), s.val(metal)
        if var:
            z = n('ShaderNodeTexNoise'); z.inputs['Scale'].default_value = scale; z.inputs['Detail'].default_value = 5; s.L(s.tc.outputs['Object'], z.inputs['Vector'])
            s.col = s.mulv(s.col, s.map(z.outputs[0], .3, .7, 1 - var, 1 + var)); s.rough = s.math('ADD', s.rough, s.map(z.outputs[0], .3, .7, -.08, .08))
        s.normal = None
        if bump:
            z = n('ShaderNodeTexNoise'); z.inputs['Scale'].default_value = bscale; s.L(s.tc.outputs['Object'], z.inputs['Vector']); s.addbump(z.outputs[0], bump)
        s.done()
    def n(s, k): return s.t.nodes.new(k)
    def L(s, a, b): s.t.links.new(a, b)
    def val(s, v): x = s.n('ShaderNodeValue'); x.outputs[0].default_value = v; return x.outputs[0]
    def math(s, op, a, b=0., c=0.):
        x = s.n('ShaderNodeMath'); x.operation = op
        for i, v in enumerate((a, b, c)):
            if hasattr(v, 'links'): s.L(v, x.inputs[i])
            elif i < len(x.inputs): x.inputs[i].default_value = v
        return x.outputs[0]
    def map(s, v, a, b, c, d):
        x = s.n('ShaderNodeMapRange'); s.L(v, x.inputs[0])
        for i, q in enumerate((a, b, c, d)): x.inputs[i + 1].default_value = q
        return x.outputs[0]
    def mix(s, f, a, b):
        x = s.n('ShaderNodeMix'); x.data_type = 'RGBA'; ins = [i for i in x.inputs if i.enabled]
        for v, i in zip((f, a, b), ins):
            if hasattr(v, 'links'): s.L(v, i)
            else: i.default_value = v
        return [o for o in x.outputs if o.enabled][0]
    def mulv(s, col, v):
        x = s.n('ShaderNodeVectorMath'); x.operation = 'SCALE'; s.L(col, x.inputs[0]); s.L(v, x.inputs['Scale']); return x.outputs[0]
    def addbump(s, h, st):
        b = s.n('ShaderNodeBump'); b.inputs['Strength'].default_value = min(1, st); b.inputs['Distance'].default_value = .01 * st; s.L(h, b.inputs['Height'])
        if s.normal: s.L(s.normal, b.inputs['Normal'])
        s.normal = b.outputs[0]
    def addheight(s, h):
        """bump from a height in metres"""
        b = s.n('ShaderNodeBump'); b.inputs['Strength'].default_value = 1; b.inputs['Distance'].default_value = 1; s.L(h, b.inputs['Height'])
        if s.normal: s.L(s.normal, b.inputs['Normal'])
        s.normal = b.outputs[0]
    def htex(s, im, u, v, scale=.02):
        o = s.tex(im, u, v); o.node.interpolation = 'Cubic'; return s.math('MULTIPLY', s.math('SUBTRACT', o, .5), 2 * scale)
    def xyz(s):
        x = s.n('ShaderNodeSeparateXYZ'); s.L(s.tc.outputs['Object'], x.inputs[0]); return x.outputs
    def tex(s, im, u, v):
        c = s.n('ShaderNodeCombineXYZ'); s.L(u, c.inputs[0]); s.L(v, c.inputs[1]); t = s.n('ShaderNodeTexImage'); t.image = im; t.extension = 'EXTEND'; s.L(c.outputs[0], t.inputs[0]); return t.outputs[0]
    def normal_z(s):
        g = s.n('ShaderNodeNewGeometry'); x = s.n('ShaderNodeSeparateXYZ'); s.L(g.outputs['Normal'], x.inputs[0]); return x.outputs
    def done(s):
        s.L(s.col, s.bs.inputs['Base Color']); s.L(s.rough, s.bs.inputs['Roughness']); s.L(s.metal, s.bs.inputs['Metallic'])
        if s.normal: s.L(s.normal, s.bs.inputs['Normal'])
        return s
def srgb(v): return v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4

# ---------- baking ----------
def bake_atlas(objs, mats, name, size=2048, margin=.003, ao=True, ao_samples=96, ao_dist=1.2):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        for l in list(o.data.uv_layers): o.data.uv_layers.remove(l)
        o.data.uv_layers.new(name='UVMap'); o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0, area_weight=.2, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=margin * .5, shape_method='AABB')
    bpy.ops.object.mode_set(mode='OBJECT')
    S = bpy.context.scene; S.render.bake.margin = 6; S.render.bake.use_clear = True; imgs = {}
    used = {sl.material.name for o in objs for sl in o.material_slots if sl.material}; mats = [m for m in mats if m.m.name in used]
    def run(kind, route, color):
        im = bpy.data.images.new(name + '_' + kind, size, size, alpha=False); im.colorspace_settings.name = 'sRGB' if color else 'Non-Color'; imgs[kind] = im; tn = []
        for m in mats:
            t = m.n('ShaderNodeTexImage'); t.image = im; m.t.nodes.active = t; t.select = True; tn.append((m, t))
            if route: m.L(getattr(m, route), m.em.inputs[0]); m.L(m.em.outputs[0], m.out.inputs[0])
        S.cycles.samples = ao_samples if kind == 'ao' else 16 if kind == 'normal' else 4
        bpy.ops.object.bake(type={'ao': 'AO', 'normal': 'NORMAL'}.get(kind, 'EMIT'), margin=6)
        for m, t in tn: m.L(m.bs.outputs[0], m.out.inputs[0]); m.t.nodes.remove(t)
    if S.world is None: S.world = bpy.data.worlds.new('w')
    S.world.light_settings.distance = ao_dist
    run('color', 'col', True); run('rough', 'rough', False); run('metal', 'metal', False); run('normal', None, False)
    if ao: run('ao', None, False)
    px = {}
    for k, im in imgs.items(): a = np.empty(size * size * 4, np.float32); im.pixels.foreach_get(a); px[k] = a.reshape(size, size, 4)
    a = px['ao'][..., 0] if ao else np.ones((size, size), np.float32)
    orm = np.ones((size, size, 4), np.float32); orm[..., 0] = a; orm[..., 1] = px['rough'][..., 0]; orm[..., 2] = px['metal'][..., 0]
    col = px['color'].copy(); col[..., :3] *= (.45 + .55 * a[..., None]); col[..., 3] = 1
    # pixels are display-referred for sRGB byte images, so the AO multiply above is a soft grime pass
    ci = imgs['color']; ci.pixels.foreach_set(col.ravel()); oi = bpy.data.images.new(name + '_orm', size, size, alpha=False); oi.colorspace_settings.name = 'Non-Color'; oi.pixels.foreach_set(orm.ravel()); oi.scale(min(size, 2048), min(size, 2048))
    for im in (ci, oi, imgs['normal']): im.update(); im.pack()
    M = bpy.data.materials.new(name); M.use_nodes = True; t = M.node_tree; bs = next(x for x in t.nodes if x.type == 'BSDF_PRINCIPLED')
    def ti(im): x = t.nodes.new('ShaderNodeTexImage'); x.image = im; return x.outputs[0]
    t.links.new(ti(ci), bs.inputs['Base Color']); sp = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(ti(oi), sp.inputs[0]); t.links.new(sp.outputs[1], bs.inputs['Roughness']); t.links.new(sp.outputs[2], bs.inputs['Metallic'])
    nm = t.nodes.new('ShaderNodeNormalMap'); t.links.new(ti(imgs['normal']), nm.inputs['Color']); t.links.new(nm.outputs[0], bs.inputs['Normal'])
    for o in objs: o.data.materials.clear(); o.data.materials.append(M); [setattr(p, 'material_index', 0) for p in o.data.polygons]
    return M
def export(objs, file, q=86):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; p = os.path.join(OUT, file)
    bpy.ops.export_scene.gltf(filepath=p, export_format='GLB', use_selection=True, use_active_scene=True, export_image_format='WEBP', export_image_quality=q, export_yup=True, export_apply=True, export_tangents=False, export_animations=False)
    print(f'EXPORT {file} {os.path.getsize(p) / 1e6:.2f}MB tris={sum(tris(o) for o in objs)}')
def save_normal(M, file):
    """lossless normal map beside the GLB: lossy WebP halves colour resolution, which smears bumps"""
    t = M.node_tree; nm = next(n for n in t.nodes if n.type == 'NORMAL_MAP'); im = nm.inputs['Color'].links[0].from_node.image
    S = bpy.context.scene; f = S.render.image_settings; f.file_format = 'WEBP'; f.quality = 100; f.color_mode = 'RGB'; vt = S.view_settings.view_transform; S.view_settings.view_transform = 'Raw'
    p = os.path.join(OUT, file); im.save_render(p, scene=S); S.view_settings.view_transform = vt; f.file_format = 'PNG'
    for l in list(nm.outputs[0].links): t.links.remove(l)
    print(f'EXPORT {file} {os.path.getsize(p) / 1e6:.2f}MB'); return nm
def preview(file, target=(0, 0, 0), dist=11, az=-40, el=22, res=(1280, 800), lens=50):
    """studio render used to review the model"""
    S = bpy.context.scene; S.render.resolution_x, S.render.resolution_y = res; S.cycles.samples = 48; S.cycles.use_denoising = True
    w = S.world or bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; bg = next((n for n in w.node_tree.nodes if n.type == 'BACKGROUND'), None) or w.node_tree.nodes.new('ShaderNodeBackground')
    bg.inputs[0].default_value = (.42, .55, .72, 1); bg.inputs[1].default_value = .9
    if 'psun' not in bpy.data.objects:
        l = bpy.data.lights.new('psun', 'SUN'); l.energy = 3.2; l.angle = .02; o = bpy.data.objects.new('psun', l); bpy.context.collection.objects.link(o); o.rotation_euler = (.75, .15, .6)
        cam = bpy.data.objects.new('pcam', bpy.data.cameras.new('pcam')); bpy.context.collection.objects.link(cam); S.camera = cam
    c = S.camera; a, e = math.radians(az), math.radians(el); T = Vector(target); c.location = T + Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e))) * dist; c.data.lens = lens
    c.rotation_euler = (T - c.location).to_track_quat('-Z', 'Y').to_euler(); S.render.filepath = os.path.join(ROOT, 'blender', 'out', file); bpy.ops.render.render(write_still=True)
