"""Pickups and scenery. Runs in the open Blender window (own scene) or in background:
   exec with GROUP = 'pickups' | 'scenery' | 'trees'."""
import sys, os
sys.path.insert(0, HERE if 'HERE' in globals() else os.path.dirname(os.path.abspath(__file__)))
import importlib, lib; importlib.reload(lib)
from lib import *
import random
if 'GROUP' not in globals(): GROUP = sys.argv[sys.argv.index('--') + 1]; reset()
else:
    old = bpy.data.scenes.get('CloudAces_' + GROUP)
    if old:
        for o in list(old.objects): bpy.data.objects.remove(o)
        bpy.data.scenes.remove(old)
    sc = bpy.data.scenes.new('CloudAces_' + GROUP); bpy.context.window.scene = sc; sc.render.engine = 'CYCLES'; sc.view_settings.view_transform = 'Standard'
    try: sc.cycles.device = 'GPU'
    except Exception: pass
random.seed(4); MM = {}; made = []
def m(k, *a, **q):
    if k not in MM: MM[k] = Mat('ca_' + k, *a, **q)
    return MM[k].m
def T(o, *p): return xform(o, Matrix.Translation(p))
def Rz(o, a): return xform(o, Matrix.Rotation(a, 4, 'Z'))
def finish(name, parts): o = join(parts, name); made.append(o); return o
def stripes(name, a, b, axis, freq, rough=.6, bump=0.):
    if name in MM: return MM[name].m
    k = Mat('ca_' + name, a, rough); x = k.xyz(); s = k.math('SINE', k.math('MULTIPLY', x[axis], freq)); c = k.n('ShaderNodeRGB'); c.outputs[0].default_value = (*[srgb(v) for v in hexc(b)], 1)
    k.col = k.mix(k.map(s, -.15, .15, 0, 1), k.col, c.outputs[0]); 
    if bump: k.addbump(k.math('ABSOLUTE', s), bump)
    MM[name] = k.done(); return k.m
def gores(name, a, b, n, rough=.75):
    """radial cloth panels for canopies and balloons"""
    k = Mat('ca_' + name, a, rough); x = k.xyz(); ang = k.math('ARCTAN2', x[1], x[0]); s = k.math('SINE', k.math('MULTIPLY', ang, n)); c = k.n('ShaderNodeRGB'); c.outputs[0].default_value = (*[srgb(v) for v in hexc(b)], 1)
    k.col = k.mix(k.map(s, -.05, .05, 0, 1), k.col, c.outputs[0]); k.addbump(k.math('POWER', k.math('ABSOLUTE', s), .3), .6); MM[name] = k.done(); return k.m
def bolts(pts, d, r, mat):
    return [lathe('b', [(r, 0), (r * .85, r * .7), (.001, r * .8)], mat, 6, 'Z') if d == 'Z' else ball('b', p, r, mat, 6, 4) for p in pts]

if GROUP == 'pickups':
    steel = m('steel', '5b6470', .38, .9, var=.25, bump=.4); dark = m('dark', '26282b', .4, .9); brass = m('brass', 'b08536', .28, .95, var=.2); wood = stripes('planks', '8a6238', '70502c', 2, 42, .7, .5); red = m('red', 'a3271c', .5, .1); rope = m('rope', 'b8a47c', .9); cloth = gores('chute', 'e6dfcc', 'c9512d', 6); cream = m('cream', 'e6dfcc', .7); glass = m('glass', '4fd8c4', .08, .2); green = m('green', '4c5a34', .6, .1); blk = m('rub', '1b1b1c', .8)
    # armour crate under a parachute
    def crate(z=0, s=1.0):
        p = [box('c', (0, 0, z), (1.3 * s, 1.3 * s, 1.0 * s), wood, .03)]
        for x in (-1, 1):
            for y in (-1, 1): p.append(box('e', (x * .63 * s, y * .63 * s, z), (.13, .13, 1.08 * s), steel, .012))
            for q in (-1, 1): p += [box('e', (x * .63 * s, 0, z + q * .47 * s), (.12, 1.3 * s, .12), steel, .012), box('e', (0, x * .63 * s, z + q * .47 * s), (1.3 * s, .12, .12), steel, .012)]
        for a in range(4): # riveted shield on each face
            sh = plate('sh', smooth_outline([(-.34, .32), (0, .38), (.34, .32), (.32, -.05), (0, -.42), (-.32, -.05)], 1), .06, steel, 'XY'); xform(sh, Matrix.Rotation(a * math.pi / 2, 4, 'Z') @ Matrix.Translation((0, .69 * s, z)) @ Matrix.Rotation(math.pi / 2, 4, 'X')); p.append(sh)
            for bx, bz in ((-.24, .24), (.24, .24), (0, -.28), (-.2, -.02), (.2, -.02)): b = ball('b', (bx, .735 * s, z + bz), .028, brass, 6, 4); p.append(Rz(b, a * math.pi / 2))
        return p
    def canopy(z, r, h):
        n = 48; v = []; rings = 9
        for i in range(rings + 1):
            t = (i + .3) / (rings + .3) * math.pi * .5; 
            for j in range(n): a = 2 * math.pi * j / n; sc = 1 - .07 * abs(math.sin(a * 6)) * (i / rings) ** 1.5; rr = r * math.sin(t) * sc; v.append((rr * math.cos(a), rr * math.sin(a), z + h * math.cos(t) - .12 * (1 - abs(math.sin(a * 6))) * (i / rings) ** 3))
        o = mesh('canopy', v, grid_faces(n, rings + 1, True), cloth); return mod(o, 'SOLIDIFY', thickness=.03)
    p = crate() + [canopy(3.4, 2.3, 1.7)]
    for k in range(12): a = k * math.pi / 6; q = (math.floor(((a + math.pi / 4) % (2 * math.pi)) / (math.pi / 2))) * math.pi / 2; p.append(tube('r', (.58 * math.sqrt(2) * math.cos(q + 0) * .75, .58 * math.sqrt(2) * math.sin(q + 0) * .75, .5), (2.28 * math.cos(a), 2.28 * math.sin(a), 3.35), .014, rope, 4))
    finish('drop_armor', p)
    # hovering armour station: crate slung under a small fat balloon
    env = gores('envelope', '8d9482', '7a816f', 8); prof = [(.02, 4.3), (.6, 4.22), (1.25, 3.85), (1.62, 3.2), (1.6, 2.5), (1.2, 1.85), (.7, 1.45), (.3, 1.25), (.02, 1.22)]
    p = crate(0, .9) + [lathe('env', prof, env, 40, 'Z', angle=80), lathe('band', [(1.63, 2.75), (1.67, 2.8), (1.67, 3.0), (1.63, 3.05)], red, 40, 'Z')]
    for k in range(8): a = k * math.pi / 4 + .39; p.append(path_tube('r', [(1.64 * math.cos(a), 1.64 * math.sin(a), 2.8), (1.3 * math.cos(a), 1.3 * math.sin(a), 1.75), (.5 * math.cos(a), .5 * math.sin(a), .46)], .016, rope, 4))
    finish('float_armor', p)
    # rocket: projectile and pickup share it (points +Y)
    p = [lathe('body', [(.001, 1.05), (.05, .98), (.10, .82), (.125, .62), (.125, .5)], red, 20), lathe('b2', [(.125, .5), (.13, .49), (.13, .44), (.12, .43), (.12, -.62), (.13, -.63), (.13, -.7), (.09, -.74), (.07, -.85), (.10, -.95), (.085, -.95), (.05, -.84)], steel, 20), lathe('bn', [(.131, .49), (.136, .47), (.131, .44)], brass, 20)]
    for k in range(4): f = plate('fin', [(.10, -.35), (.36, -.72), (.36, -.92), (.10, -.72)], .018, red, 'XY'); p.append(xform(f, Matrix.Rotation(k * math.pi / 2 + .785, 4, 'Y')))
    finish('rocket', p)
    # sky mine (hangs under its own little balloon)
    p = [ball('core', (0, 0, 0), .62, dark, 28, 18), lathe('belt', [(.60, -.07), (.655, -.06), (.655, .06), (.60, .07)], steel, 28, 'Z')]
    for i in range(22):
        z = 1 - 2 * (i + .5) / 22; r = math.sqrt(1 - z * z); a = i * 2.39996; d = Vector((r * math.cos(a), r * math.sin(a), z))
        if z > .9: continue
        p += [bar('h', d * .58, d * .84, .075, .075, steel, 8), ball('t', d * .86, .05, red, 8, 5)]
    e2 = gores('minebag', '30343a', '24272c', 6); p += [lathe('bag', [(.02, 2.35), (.4, 2.28), (.72, 2.0), (.8, 1.65), (.62, 1.3), (.25, 1.02), (.02, 1.0)], e2, 28, 'Z', angle=80)] + [tube('r', (.5 * math.cos(a), .5 * math.sin(a), 1.2), (.2 * math.cos(a), .2 * math.sin(a), .6), .014, rope, 4) for a in (0, 1.57, 3.14, 4.71)]
    finish('mine', p)
    # smoke canister pair
    p = []
    for x in (-.24, .24):
        c = [lathe('can', [(.02, -.6), (.2, -.6), (.215, -.57), (.215, -.5), (.2, -.48), (.2, .4), (.215, .42), (.215, .5), (.2, .53), (.09, .62), (.07, .7), (.02, .7)], green, 24, 'Z'), lathe('bd', [(.203, -.12), (.207, -.1), (.207, .12), (.203, .14)], cream, 24, 'Z'), lathe('noz', [(.07, .68), (.05, .74), (.09, .86), (.075, .86), (.03, .74)], brass, 16, 'Z'), tube('v', (-.13, 0, .72), (.13, 0, .72), .02, red, 8)]; p += [T(o, x, 0, 0) for o in c]
    p += [box('s1', (0, 0, .25), (.95, .46, .06), steel, .01), box('s2', (0, 0, -.3), (.95, .46, .06), steel, .01)]; finish('pu_smoke', p)
    # stealth: brass armillary with a dark mirrored core
    p = [ball('core', (0, 0, 0), .34, m('obs', '1a2230', .06, .95, var=.05), 32, 20)]
    for k, (r, tilt) in enumerate(((.62, .4), (.74, -.7), (.86, 1.3))):
        ring = lathe('ring', [(r, -.045), (r + .035, -.045), (r + .035, .045), (r, .045), (r, -.045)], brass, 48, 'Z'); p.append(xform(ring, Matrix.Rotation(tilt, 4, 'X') @ Matrix.Rotation(k * 1.1, 4, 'Y')))
    p += [tube('ax', (0, 0, -.98), (0, 0, .98), .025, steel, 8), ball('n', (0, 0, 1.0), .06, brass, 10, 6), ball('s', (0, 0, -1.0), .06, brass, 10, 6)]; finish('pu_stealth', p)
    # x-ray: heavy brass aviator's goggle scope
    p = []
    for x in (-.33, .33):
        c = [lathe('tb', [(.2, -.34), (.235, -.33), (.235, -.1), (.27, -.08), (.27, .12), (.31, .16), (.31, .3), (.27, .32), (.24, .27), (.24, .2)], brass, 28), lathe('ln', [(.001, .27), (.12, .255), (.245, .215)], glass, 28), lathe('ey', [(.2, -.34), (.22, -.42), (.16, -.42), (.14, -.34), (.001, -.33)], blk, 24)]; p += [T(o, x, 0, 0) for o in c]
        for k in range(12): a = k * math.pi / 6; p.append(box('kn', (x + .275 * math.cos(a), .02, .275 * math.sin(a)), (.03, .16, .03), dark))
    p += [box('br', (0, 0, .0), (.2, .16, .12), steel, .02), tube('sc', (0, -.12, .16), (0, .12, .16), .05, brass, 12)]; finish('pu_xray', p)
    size, amb = 2048, .8
elif GROUP == 'scenery':
    stone = m('stone', '9d9484', .85, var=.3, scale=3, bump=.8, bscale=5); plaster = m('plaster', 'cbbd9f', .85, var=.18, scale=1.2, bump=.3); brick = stripes('brick', '94553d', '7e4632', 2, 21, .85, .6); tile = stripes('tile', '8a4a35', '6d3a2b', 2, 26, .75, .8); slate = stripes('slate', '4e5660', '3f464f', 2, 26, .55, .7); timber = stripes('timber', '6a5138', '54402c', 0, 18, .85, .6); dark = m('hole', '16130f', .95); canvas = stripes('canvas', 'b3a47c', 'a5966f', 1, 5, .8, .4); rust = m('rust', '5c4535', .8, .3); grey = gores('drachen', '9da394', '8f9586', 9); straw = m('straw', 'c2a45a', .95, var=.3, scale=9, bump=.8); white = m('wh', 'd9d3c2', .8)
    def house(w, l, h, rf, wall, roof, z=0, win=True):
        e = .35; p = [mesh('wall', [(x, y, q) for x in (-w / 2, w / 2) for y in (-l / 2, l / 2) for q in (-1.5, h)] + [(0, -l / 2, h + rf), (0, l / 2, h + rf)], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 8, 1), (2, 3, 9, 7, 6), (1, 8, 9, 3), (5, 7, 9, 8)], wall, False)]
        for s in (-1, 1): p.append(mesh('roof', [(0, -l / 2 - e, h + rf + .15), (0, l / 2 + e, h + rf + .15), (s * (w / 2 + e), -l / 2 - e, h - e * rf / (w / 2) + .1), (s * (w / 2 + e), l / 2 + e, h - e * rf / (w / 2) + .1), (0, -l / 2 - e, h + rf - .1), (0, l / 2 + e, h + rf - .1), (s * (w / 2 + e), -l / 2 - e, h - e * rf / (w / 2) - .1), (s * (w / 2 + e), l / 2 + e, h - e * rf / (w / 2) - .1)], [(0, 1, 3, 2), (4, 6, 7, 5), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], roof, False))
        if win:
            for s in (-1, 1):
                for k in range(int(l // 3)): y = -l / 2 + 1.6 + k * 3; p += [box('wi', (s * w / 2, y, h * .55), (.12, .95, 1.25), dark), box('sl', (s * w / 2, y, h * .55 - .7), (.3, 1.2, .12), white)]
        return p
    p = house(7.5, 12, 4.2, 3.4, plaster, tile) + [box('ch', (.8, 3.6, 7.6), (.9, .9, 2.4), brick), box('ch', (-.6, -4.6, 7.8), (.8, .8, 2.2), brick), box('door', (3.76, 1.2, 1.1), (.12, 1.1, 2.2), timber)]; ex = house(5, 6, 3, 2.3, stone, tile); p += [T(o, -5.8, -2.4, 0) for o in ex]; finish('farmhouse', p)
    finish('barn', house(10, 19, 5, 4.6, timber, slate, win=False) + [box('d', (0, 9.55, 2.2), (4, .12, 4.4), dark), box('d', (0, -9.55, 2.2), (4, .12, 4.4), dark)])
    p = house(9, 21, 8, 5.4, stone, slate, win=False) + [T(o, 0, 13, 0) for o in (box('tw', (0, 0, 8), (6, 6, 19), stone), mesh('sp', [(-3.4, -3.4, 17.4), (3.4, -3.4, 17.4), (3.4, 3.4, 17.4), (-3.4, 3.4, 17.4), (0, 0, 31)], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (3, 2, 1, 0)], slate, False), box('bw', (0, 0, 14.4), (6.2, 1.5, 3), dark), box('bw', (0, 0, 14.4), (1.5, 6.2, 3), dark), box('crs', (0, 0, 32), (.14, .14, 2.4), rust), box('crs', (0, 0, 32.3), (1.1, .14, .14), rust))]
    for s in (-1, 1):
        for k in range(5): p += [box('wn', (s * 4.5, -8 + k * 4, 4.6), (.14, 1.1, 4), dark), box('bt', (s * 4.9, -10 + k * 4, 3), (1.1, .8, 7), stone)]
    finish('church', p)
    p = [box('wl', (-3.7, 0, 1.6), (.5, 11, 5), brick), box('wl', (3.7, -2.4, .9), (.5, 6, 4), brick), box('wl', (0, -5.4, 2.2), (7.6, .5, 6), brick), box('wl', (-1.8, 5.4, .8), (3.6, .5, 3.6), brick), box('gb', (0, -5.4, 5.8), (2.6, .5, 2.2), brick)]
    for k in range(22): r = random.random; p.append(xform(box('rb', (0, 0, 0), (.4 + r(), .4 + r(), .3 + .5 * r()), brick if k % 3 else stone), Matrix.Translation((r() * 7 - 3.5, r() * 10 - 5, .1)) @ Matrix.Rotation(r() * 3, 4, (r(), r(), r() + .1))))
    p += [bar('bm', (-3.4, -1, 3.9), (2.6, 1.5, .2), .3, .3, timber), bar('bm', (-3.4, 2.5, 3.4), (.6, 3.8, .1), .3, .3, timber)]; finish('ruin', p)
    n = 14; v = [(6 * math.cos(math.pi * j / n), y, 5.4 * math.sin(math.pi * j / n) ** .8 - .4) for y in (-9, -4.5, 0, 4.5, 9) for j in range(n + 1)]; p = [mesh('tent', v, grid_faces(n + 1, 5) + [tuple(range(n + 1))], canvas), mesh('in', [(4.9 * math.cos(math.pi * j / n), 8.9, 4.5 * math.sin(math.pi * j / n) ** .8 - .3) for j in range(n + 1)], [tuple(range(n + 1))], dark)]; finish('hangar', p)
    # Drachen observation balloon, long axis Y, with tail fins and basket
    pr = [(.05, 14)] + [(4.3 * math.sin(math.acos(max(-1, min(1, t)))) ** .85, 13.6 * t) for t in [.95 - k * .19 for k in range(11)]] + [(.05, -14)]; p = [lathe('env', pr, grey, 36, 'Y', angle=80)]
    for a in (math.pi / 2 + .0, math.pi / 2 + 2.1, math.pi / 2 - 2.1): f = ball('fin', (0, -11, 4.2), (.75, 4.2, 2.3), grey, 14, 9); p.append(xform(f, Matrix.Rotation(-(a - math.pi / 2), 4, 'Y')))
    p += [box('bk', (0, 1, -13), (1.3, 1.6, 1.1), straw, .06)] + [tube('r', (x * .6, 1 + y * .7, -12.5), (x * 1.6, 1 + y * 5.5, -3.7 + abs(y) * .2), .035, rust, 4) for x in (-1, 1) for y in (-1, 1)]; finish('balloon', p)
    prw = lathe('mill', [(3.3, -1), (2.9, 3), (2.4, 8), (2.2, 9.6), (2.5, 9.7), (1.6, 11), (.05, 11.8)], stone, 20, 'Z'); p = [prw, tube('shaft', (0, 1.6, 9.9), (0, 3.4, 10.1), .22, timber)]
    for k in range(4):
        a = k * math.pi / 2 + .5; q = [bar('arm', (0, 3.3, 0), (0, 3.3, 7.4), .2, .14, timber, 6), box('sail', (.75, 3.32, 4.4), (1.4, .05, 5.6), white)] ; p += [xform(o, Matrix.Translation((0, 0, 10.05)) @ Matrix.Rotation(a, 4, 'Y')) for o in q]
    finish('windmill', p); finish('haystack', [lathe('hs', [(1.7, -.3), (1.9, 1), (1.6, 2), (.8, 3), (.05, 3.4)], straw, 14, 'Z')]); size, amb = 2048, 4
else:
    def leaf(name, a, b, sc=2.2):
        k = Mat('ca_' + name, a, .85, var=.35, scale=sc, bump=1, bscale=sc * 3); z = k.n('ShaderNodeTexNoise'); z.inputs['Scale'].default_value = sc * 2.6; k.L(k.tc.outputs['Object'], z.inputs['Vector']); c = k.n('ShaderNodeRGB'); c.outputs[0].default_value = (*[srgb(v) for v in hexc(b)], 1); k.col = k.mix(k.map(z.outputs[0], .4, .62, 0, 1), k.col, c.outputs[0]); MM[name] = k.done(); return k.m
    bark = m('bark', '4d3d2c', .95); L1, L2, L3, L4 = leaf('oak', '3c4d22', '5f7032'), leaf('pop', '4d5f2a', '77853c'), leaf('pine', '24351f', '3c4c2a'), leaf('autumn', '7a5a24', 'a3802f')
    def blob(c, r, mat, seed, seg=9, rg=6):
        o = ball('bl', c, r, mat, seg, rg)
        for v in o.data.vertices: h = math.sin(v.co.x * 2.1 + seed) * math.cos(v.co.y * 2.3 + seed * 2) * math.sin(v.co.z * 1.9 + seed); d = v.co - Vector(c); v.co = Vector(c) + d * (1 + .22 * h + .10 * random.uniform(-1, 1))
        return o
    for nm, mt in (('tree_oak', L1), ('tree_autumn', L4)):
        p = [bar('t', (0, 0, -1.5), (0, 0, 3.4), .7, .7, bark, 6), blob((0, 0, 5.6), (3.0, 3.0, 2.6), mt, 1)] + [blob((2.2 * math.cos(a), 2.2 * math.sin(a), 4.6 + (k % 2) * .9), (1.9, 1.9, 1.6), mt, k, 7, 5) for k, a in enumerate((.3, 2.2, 4.1))]; finish(nm, p)
    finish('tree_poplar', [bar('t', (0, 0, -1.5), (0, 0, 2.5), .5, .5, bark, 6), blob((0, 0, 7.8), (1.5, 1.5, 6.6), L2, 3, 9, 9)])
    p = [bar('t', (0, 0, -1.5), (0, 0, 3), .45, .45, bark, 6)]
    for k in range(4): p.append(lathe('c', [(2.5 - k * .52, 1.7 + k * 2.1), (1.2 - k * .24, 3.0 + k * 2.1), (.12, 5.0 + k * 1.9)], L3, 9, 'Z'))
    finish('tree_pine', p); size, amb = 1024, 2
for i, o in enumerate(made): o.location = (i * 60, 0, 0)
bpy.context.view_layer.update()
bake_atlas(made, list(MM.values()), 'ca_' + GROUP + '_atlas', size, ao_dist=amb)
for o in made: o.location = (0, 0, 0)
bpy.context.view_layer.update(); export(made, GROUP + '.glb', 82)
sp = {'pickups': 5, 'scenery': 34, 'trees': 9}[GROUP]
for i, o in enumerate(made): o.location = (i * sp - sp * (len(made) - 1) / 2, 0, 0)
result = {'objects': {o.name: tris(o) for o in made}, 'glb_mb': round(os.path.getsize(os.path.join(OUT, GROUP + '.glb')) / 1e6, 2)}
