"""WW1 fighters. Run: blender -b -P blender/planes.py -- camel   (forward = +Y, up = +Z, metres)"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
which = sys.argv[sys.argv.index('--') + 1]
W, H = 2560, 640   # wing paint canvas covers 10 m x 2.5 m
gx, gy = np.meshgrid((np.arange(W) + .5) / W * 10 - 5, (np.arange(H) + .5) / H * 2.5 - 1.25)
SW, SH = 2560, 768 # fuselage side canvas covers 10 m x 3 m : y in [-7,3], z in [-1.5,1.5]
sy, sz = np.meshgrid((np.arange(SW) + .5) / SW * 10 - 7, (np.arange(SH) + .5) / SH * 3 - 1.5)
AA = .006
def over(img, mask, c): return img * (1 - mask[..., None]) + np.asarray(c, np.float32) * mask[..., None]
def edge(d): return np.clip(.5 - d / AA, 0, 1)
def disc(img, x, y, cx, cy, r, c): return over(img, edge(np.hypot(x - cx, y - cy) - r), hexc(c))
def roundel(img, x, y, cx, cy, r, cols):
    for k, c in zip((1.06, 1, .68, .34), ('e9e4d4', *cols)): img = disc(img, x, y, cx, cy, r * k, c)
    return img
def cross(img, x, y, cx, cy, r, style='patee', border=.12):
    u, v = np.abs(x - cx), np.abs(y - cy)
    for g, c in ((border * r, 'ece8dc'), (0, '15151a')):
        if style == 'patee':
            hw = lambda t: r * (.13 + .30 * (t / r) ** 1.7) + g
            d = np.minimum(np.maximum(u - hw(np.clip(v, 0, r * 1.1)), v - r - g), np.maximum(v - hw(np.clip(u, 0, r * 1.1)), u - r - g))
        else: d = np.minimum(np.maximum(u - r * .22 - g, v - r - (0 if style == 'balken' else g)), np.maximum(v - r * .22 - g, u - r - (0 if style == 'balken' else g)))
        img = over(img, edge(d), hexc(c))
    return img
def solid(x, c, v=.07, seed=1, y=None):
    y = gy if x is gx else sz; return hexc(c) * (1 + v * (fbm(x * 1.7, y * 1.7, 5, seed) - .5) * 2)[..., None]
def camo(x, y, cols, seed, s=.75):
    n = fbm(x * s, y * s * 1.1, 3, seed); img = np.ones(x.shape + (3,), np.float32) * hexc(cols[0]); m = fbm(x * s + 9, y * s + 5, 3, seed + 9)
    for i, c in enumerate(cols[1:]):
        f = [n > .56, m > .60, n < .40, m < .36][i]; img[f] = hexc(c)
    return img * (1 + .1 * (fbm(x * 3, y * 3, 4, seed + 3) - .5))[..., None]
def streak(x, y, a, b, seed, vert=True):
    n = fbm(x * 9 if vert else x * 1.2, y * .9 if vert else y * 9, 4, seed); m = np.clip((n - .35) * 3, 0, 1)[..., None]; return hexc(a) * (1 - m) + hexc(b) * m
def lozenge(x, y, cols, s=.21):
    """printed hexagonal lozenge fabric"""
    a, b = x / s, y / (s * .62); r = np.round(b); best = np.full(x.shape, 9., np.float32); idc = np.zeros(x.shape, int); d2 = best.copy()
    for dr in (-1, 0, 1):
        rr = r + dr; off = (rr % 2) * .5; c = np.round(a - off)
        for dc in (-1, 0, 1):
            cc = c + dc; j = np.sin(cc * 12.9 + rr * 78.2) * .12; d = np.hypot(a - (cc + off + j), (b - rr) * .75); f = d < best
            d2 = np.where(f, best, np.minimum(d2, d)); best = np.where(f, d, best); idc = np.where(f, (cc * 2 + rr * 3).astype(int) % len(cols), idc)
    img = np.array([hexc(c) for c in cols])[idc]; return img * (.97 + .06 * vnoise(x * 60, y * 60))[..., None]
def finish_wing(img, rib=.33, dark=.13, tape=True):
    d = np.abs((gx / rib + .5) % 1 - .5) * rib
    if tape: img = img * (1 - dark * np.exp(-(d / .011) ** 2))[..., None] * (1 + .05 * np.exp(-((d - .03) / .008) ** 2))[..., None]
    g = fbm(gx * 2.2, gy * .8, 5, 5); img = img * (.90 + .2 * g)[..., None]
    return img * (1 - .22 * np.exp(-((np.abs(gx) - .3) / .35) ** 2) * (gy < .3) * fbm(gx * 14, gy * 1.2, 3, 8))[..., None]
def finish_side(img, oil=.5):
    g = fbm(sy * 1.5, sz * 3, 5, 15); img = img * (.88 + .24 * g)[..., None]
    o = np.clip((fbm(sy * .9, sz * 11, 4, 4) - .42) * 3.5, 0, 1) * np.clip((sy + 3.0) / 3.4, 0, 1) * np.clip((.15 - sz) / .5, 0, 1) * oil
    return img * (1 - o)[..., None] + np.array([.07, .05, .035]) * o[..., None]
# ---- surface relief: heights in metres plus a grime mask for the recesses ----
def ln(d, w): return np.exp(-(d / w) ** 2)
def every(x, p, o=0.): return np.abs(((x - o) / p + .5) % 1 - .5) * p   # distance to the nearest line of a repeating set
def rivets(x, y, line, pitch, r=.0065, h=.0022, along=0.):
    """domed heads along a line: `line` is the distance from it, `along` runs down it"""
    return h * np.sqrt(np.clip(1 - (line ** 2 + every(along, pitch) ** 2) / r ** 2, 0, 1))
def wing_relief(w):
    c, hs = w['chord'], w['span'] / 2; cy = (gy + c / 2) / c; rib = .33; d = every(gx, rib)
    sag = np.sin(np.clip(d / (rib / 2), 0, 1) * math.pi / 2) ** .75                       # doped linen dips between the ribs
    h = -.013 * sag * np.clip(1.25 - cy, .35, 1) * np.clip(cy * 5, .3, 1)
    tape = np.clip((.024 - d) / .003, 0, 1); h += .0016 * tape + .0022 * ln(d, .006)         # rib tape over the stitching
    h += .0022 * ln(d, .006) * ln(every(gy, .075), .012)                                    # rib stitch knots
    half = every(gx, rib, rib / 2); le = np.clip((cy - .68) / .05, 0, 1); h += .0045 * ln(half, .012) * le   # nose riblets
    for q in (.70, .30): h += .0035 * ln(gy - (q - .5) * c, .022)                             # spars
    h += .0016 * np.clip((.03 - np.abs(gy + c / 2 - .035)) / .004, 0, 1)                      # trailing edge tape
    h += .0030 * (fbm(gx * 2.4 + gy * 1.3, gy * 9, 4, 21) - .5) * sag + .0009 * (fbm(gx * 45, gy * 45, 2, 22) - .5)
    dirt = .16 * (ln(np.abs(d - .025), .004) + .5 * ln(d, .005)); return h, dirt
def side_relief():
    h = np.zeros_like(sy); dirt = np.zeros_like(sy); wood = which == 'albatros'; seam = -.9 if not wood else -9; metal = np.clip((sy - seam) / .01, 0, 1)
    def groove(d, k=1.): 
        nonlocal h, dirt; h -= .0035 * k * ln(d, .0055); dirt += .42 * k * ln(d, .006)
    # fabric rear: cloth pulled over frames and stringers
    f = 1 - metal; d = every(sy, .42, seam); sg = np.sin(np.clip(d / .21, 0, 1) * math.pi / 2) ** .75; dz = every(sz, .15, .02); zg = np.sin(np.clip(dz / .075, 0, 1) * math.pi / 2) ** .8
    h += f * (-.009 * sg * (.35 + .65 * zg) + .003 * ln(dz, .008) + .0016 * np.clip((.022 - d) / .003, 0, 1) + .0035 * (fbm(sy * 6, sz * 6 + sy * 3, 4, 31) - .5) + .0009 * (fbm(sy * 45, sz * 45, 2, 32) - .5))
    lace = .0035 * ln(sy - seam + .035, .02) * ln(every(sz, .045), .010); h += f * lace; dirt += f * .12 * ln(np.abs(d - .023), .004)
    if wood:                                                                                # moulded plywood: seams, pins and grain
        groove_d = every(sy, .95); groove(groove_d, .8); groove(np.abs(sz - .03), .6)
        for o in (-.022, .022): h += rivets(sy, sz, np.abs(every(sy, .95) + 0 * sz - abs(o)), .055, .005, .0014, sz)
        h += .0014 * (fbm(sy * 2.5, sz * 60, 3, 33) - .5) + .0035 * (fbm(sy * 2.2, sz * 4, 3, 34) - .5)
        metal = np.clip((sy - .35) / .01, 0, 1)
    # metal and ply panels forward
    for y in (seam, -.30, .32, .86, 1.62):
        if y > -5: d = np.abs(sy - y); g = metal if y > seam else np.ones_like(metal); groove(d * 1. + (1 - g) * 9); h += g * rivets(sy, sz, np.abs(d - .024), .055, along=sz)
    for z in (.21, -.22): d = np.abs(sz - z); groove(d + (1 - metal) * 9, .8); h += metal * rivets(sy, sz, np.abs(d - .022), .06, along=sy)
    h += metal * .0040 * (fbm(sy * 4.5, sz * 4.5, 3, 35) - .5)
    if not S['rotary']:                                                                     # cooling louvres
        for k in range(8):
            y = .95 + k * .075; q = (sy - y) / .055; m = np.clip((.10 - np.abs(sz - .0)) / .012, 0, 1) * (q > 0) * (q < 1); h += .011 * m * np.clip(1 - q, 0, 1) ** .8; dirt += .55 * m * ln(q - .04, .10)
    return h, np.clip(dirt, 0, .7)
def cowl_relief():
    """rotary cowl unrolled: u = angle, v = distance along the fuselage 0..2 m"""
    a, y = np.meshgrid((np.arange(2048) + .5) / 2048 * 3.1, (np.arange(1024) + .5) / 1024 * 2); r_, y1, y0 = S['cowl']; h = .0045 * (fbm(a * 4, y * 5, 3, 41) - .5)
    for q in (y0 + .03, y1 - .22): h += rivets(a, y, np.abs(y - q), 3.1 / 56, .008, .003, a)
    for q in (y0 + .062,): h -= .003 * ln(y - q, .006)
    d = every(a, 3.1 / 4, .3); h -= .0035 * ln(d, .006); h += rivets(a, y, np.abs(d - .022), .055, .0065, .0022, y); return h
BRIT, FREN = ('1f3568', 'e9e4d4', 'a8261d'), ('a8261d', 'e9e4d4', '2a5fa8')
LOZ_T, LOZ_B = ['3d4a5e', '4d5a3a', '6e5a6c', '8a7a4c', '2e3a3a'], ['8fa0b4', '9aa67e', 'b49aa8', 'c4b48a', '7d8f8c']

# ---- specifications ----
R = lambda y, r, z=0: (y, r, r, r, z, 2)
P = {}
P['camel'] = dict(rotary=True, cowl=(.50, 1.62, 1.02), prop=2.6, nose=1.66, eng=0,
  fus=[(1.05, .46, .47, .47, 0, 2.1), (.6, .43, .52, .47, 0, 2.6), (.1, .41, .60, .46, 0, 3), (-.35, .40, .60, .45, 0, 3.2), (-.85, .38, .46, .42, 0, 3.4), (-1.8, .29, .33, .34, .03, 3.6), (-3.0, .16, .20, .21, .06, 3.6), (-3.95, .04, .10, .11, .08, 3)],
  cockpit=(-.52, .60, .27, .33), wings=[dict(span=8.5, chord=1.37, z=.98, y=.62, dih=0, ail=(2.3, 3.95), cut=(.45, .28), tip=.55), dict(span=8.5, chord=1.37, z=-.45, y=.17, dih=5, ail=(2.3, 3.95), tip=.55)],
  struts=[(2.45, 'pair')], cab=.5, gear=-1.32, tail='camel', guns=(.13, .72, .75), hump=True)
P['se5a'] = dict(rotary=False, prop=2.45, nose=1.98, eng='box',
  fus=[(1.85, .37, .40, .40, 0, 5), (1.7, .39, .42, .43, 0, 5), (.9, .40, .44, .45, 0, 4.5), (.2, .40, .46, .45, 0, 4), (-.4, .40, .50, .45, 0, 3.6), (-1.0, .37, .50, .42, 0, 3.4), (-2.1, .28, .34, .33, .03, 3.6), (-3.3, .16, .20, .22, .06, 3.6), (-4.4, .03, .10, .11, .09, 3)],
  cockpit=(-.72, .50, .26, .33), wings=[dict(span=8.1, chord=1.52, z=1.0, y=.50, dih=4.5, ail=(2.0, 3.75), cut=(.4, .3), tip=.4), dict(span=8.1, chord=1.52, z=-.50, y=.05, dih=4.5, ail=(2.0, 3.75), tip=.4)],
  struts=[(2.5, 'pair')], cab=.42, gear=-1.4, tail='se5', guns=(.12, .47, .9), exhaust='long', lewis=True)
P['spad'] = dict(rotary=False, prop=2.5, nose=1.98, eng='round',
  fus=[(1.86, .43, .43, .43, 0, 2), (1.7, .46, .46, .46, 0, 2), (1.2, .47, .48, .47, 0, 2.2), (.5, .45, .50, .47, 0, 2.6), (-.2, .43, .53, .46, 0, 2.8), (-.8, .40, .50, .43, 0, 2.8), (-1.8, .30, .34, .34, .03, 3), (-3.0, .17, .20, .22, .06, 3.2), (-4.1, .03, .10, .11, .09, 3)],
  cockpit=(-.55, .54, .26, .33), wings=[dict(span=8.1, chord=1.4, z=.92, y=.32, dih=0, ail=(1.9, 3.7), cut=(.42, .2), tip=.22), dict(span=7.7, chord=1.3, z=-.44, y=.05, dih=0, tip=.22)],
  struts=[(1.45, 'thin'), (2.85, 'pair')], cab=.45, gear=-1.38, tail='spad', guns=(.13, .52, .85), exhaust='long')
P['dr1'] = dict(rotary=True, cowl=(.49, 1.42, .86), prop=2.62, nose=1.46, eng=0,
  fus=[(.9, .45, .46, .46, 0, 2.1), (.5, .40, .47, .45, 0, 2.8), (0, .37, .49, .44, 0, 3.4), (-.5, .36, .50, .43, 0, 3.6), (-1.0, .34, .44, .41, 0, 3.8), (-2.0, .25, .30, .31, .03, 4), (-3.1, .14, .17, .19, .06, 4), (-3.9, .03, .08, .09, .08, 3)],
  cockpit=(-.62, .50, .25, .31), wings=[dict(span=7.19, chord=1.0, z=1.18, y=.56, dih=0, ail=(2.2, 3.55), tip=.35, thick=.13, bal=.25), dict(span=6.23, chord=1.0, z=.36, y=.32, dih=0, tip=.35, thick=.13, cut=(.35, .22)), dict(span=5.7, chord=1.0, z=-.46, y=.08, dih=0, tip=.35, thick=.13)],
  struts=[(2.45, 'single')], cab=.45, gear=-1.28, tail='fokker', guns=(.12, .55, .72), nowire=True, axlewing=True)
P['albatros'] = dict(rotary=False, prop=2.8, nose=2.32, eng='spinner', spinner=.31,
  fus=[(2.02, .32, .32, .32, 0, 2), (1.8, .38, .38, .39, 0, 2), (1.3, .43, .43, .46, 0, 2.05), (.6, .45, .46, .50, 0, 2.1), (-.1, .44, .48, .50, 0, 2.1), (-.7, .42, .50, .48, 0, 2.1), (-1.5, .35, .42, .42, .02, 2.1), (-2.6, .23, .30, .30, .06, 2.1), (-3.7, .11, .19, .19, .10, 2.1), (-4.6, .02, .10, .09, .13, 2)],
  cockpit=(-.72, .50, .27, .35), wings=[dict(span=9.05, chord=1.5, z=.93, y=.62, dih=0, ail=(2.6, 4.35), cut=(.5, .25), tip=.5, rake=.35), dict(span=8.7, chord=1.05, z=-.40, y=.12, dih=1.5, tip=.6)],
  struts=[(2.75, 'vee')], cab=.42, gear=-1.4, tail='albatros', guns=(.14, .50, .95), cyl=True)
P['d7'] = dict(rotary=False, prop=2.75, nose=1.92, eng='car',
  fus=[(1.78, .39, .44, .47, 0, 5), (1.6, .40, .46, .48, 0, 5), (.8, .40, .47, .48, 0, 4.5), (0, .40, .50, .47, 0, 4), (-.5, .39, .52, .46, 0, 3.8), (-1.1, .36, .48, .43, 0, 4), (-2.2, .26, .31, .33, .03, 4.4), (-3.4, .14, .18, .20, .06, 4.4), (-4.5, .03, .08, .09, .08, 3)],
  cockpit=(-.72, .52, .26, .34), wings=[dict(span=8.9, chord=1.6, z=1.0, y=.62, dih=0, ail=(2.6, 4.35), cut=(.42, .24), tip=.18, thick=.14, bal=.25), dict(span=7.0, chord=1.2, z=-.42, y=.12, dih=1, tip=.18, thick=.14)],
  struts=[(2.55, 'enn')], cab=.45, gear=-1.4, tail='fokker7', guns=(.13, .53, .9), cyl=True, nowire=True, axlewing=True)
P['bristol'] = dict(rotary=False, prop=2.8, nose=1.98, eng='round',
  fus=[(1.86, .43, .43, .43, 0, 2), (1.7, .46, .46, .46, 0, 2), (1.2, .46, .48, .46, 0, 2.4), (.5, .44, .50, .46, 0, 3), (-.3, .43, .53, .45, 0, 3.2), (-1.2, .42, .52, .42, 0, 3.4), (-1.95, .39, .48, .38, .01, 3.5), (-2.9, .27, .32, .29, .05, 3.6), (-4.0, .15, .19, .19, .09, 3.6), (-5.0, .03, .10, .10, .12, 3)],
  cockpit=(-.50, .58, .27, .32), wings=[dict(span=9.9, chord=1.55, z=1.10, y=.52, dih=2.5, ail=(3.0, 4.6), cut=(.42, .28), tip=.5), dict(span=9.9, chord=1.55, z=-.50, y=.10, dih=2.5, ail=(3.0, 4.6), tip=.5)],
  struts=[(1.55, 'pair'), (3.55, 'pair')], cab=.42, gear=-1.45, tail='se5', guns=None, exhaust='long', gunner=-1.50)
S = P[which]; MUZ = []
_f = S['fus']; _y = sorted({round(float(q), 3) for q in np.linspace(_f[0][0], _f[-1][0], 44)} | {q[0] for q in _f}, reverse=True)
S['fus'] = [(y, *q) for y, q in zip(_y, pchip([q[0] for q in _f], [q[1:] for q in _f], _y))]

for w in S['wings']:
    if w.get('ail'): w['ail'] = (w['ail'][0], min(w['ail'][1], w['span'] / 2 - w['tip'] - .02))   # straight part of the wing only, so the hinge is a line
def airfoil(n, th, camber=.055):
    """closed loop from trailing edge over the top to the leading edge and back, chordwise 0(LE)..1(TE)"""
    xs = [(1 - math.cos(math.pi * i / n)) / 2 for i in range(n + 1)]; cam = lambda x: camber * 4 * x * (1 - x) * (1.25 - .5 * x); t = lambda x: th * (2.969 * math.sqrt(x) - 1.26 * x - 3.516 * x * x + 2.843 * x ** 3 - 1.015 * x ** 4) * .5
    return [(x, cam(x) + t(x) + .002) for x in reversed(xs)] + [(x, cam(x) - t(x) * .7 - .002) for x in xs[1:]]
NA = 15
def seat_wing():
    """hang the lowest wing just under the belly, then fair the belly down into it"""
    w = S['wings'][-1]; c = w['chord']; af = airfoil(NA, w.get('thick', .085)); up, lo = af[:NA + 1][::-1], af[NA:]; F = S['fus']; ys = [q[0] for q in F][::-1]
    at = lambda y, k: float(np.interp(y, ys, [q[k] for q in F][::-1])); hl = lambda q, a: float(np.interp(q, [p[0] for p in a], [p[1] for p in a])); le = w['y'] + c / 2
    qs = np.linspace(.03, .97, 40); w['z'] = min(w['z'], min(at(le - q * c, 4) - at(le - q * c, 3) - .03 - hl(q, lo) * c for q in qs)); out = []
    for y in sorted({round(float(v), 3) for v in np.linspace(le + .45, le - c - .6, 26)} | {q[0] for q in F}, reverse=True):
        if not F[-1][0] <= y <= F[0][0]: continue
        sec = [y] + [at(y, k) for k in range(1, 6)]; q = (le - y) / c; qc = min(max(q, 0), 1); mid = w['z'] + (hl(qc, up) + hl(qc, lo)) / 2 * c; ease = 1 if q == qc else max(0, 1 - (abs(q - qc) * c / (.40 if q < 0 else .55))) ** 1.0
        if out and out[-1][0] - y < .055 and y > F[-1][0]: continue
        ease = ease * ease * (3 - 2 * ease); sec[3] = max(sec[3], sec[3] + (sec[4] - mid - sec[3]) * ease); out.append(tuple(sec))
    S['fus'] = out
seat_wing()

# ---- liveries ----
Lv = {}
def livery():
    wt = []
    for i, w in enumerate(S['wings']):
        hs = w['span'] / 2; ax = hs * .70
        if which == 'bristol':
            t = solid(gx, '4b4229'); b = solid(gx, 'c9b88e'); k = ax * 1.02
            if i == 0: t = roundel(t, gx, gy, k, 0, .60, BRIT); t = roundel(t, gx, gy, -k, 0, .60, BRIT)
            else: b = roundel(b, gx, gy, k, 0, .60, BRIT); b = roundel(b, gx, gy, -k, 0, .60, BRIT)
        elif which == 'camel':
            t = solid(gx, '5a5130'); b = solid(gx, 'cdbf98')
            if i == 0: t = roundel(t, gx, gy, ax, 0, .52, BRIT); t = roundel(t, gx, gy, -ax, 0, .52, BRIT)
            else: b = roundel(b, gx, gy, ax, 0, .52, BRIT); b = roundel(b, gx, gy, -ax, 0, .52, BRIT)
        elif which == 'se5a':
            t = solid(gx, '4f5434'); b = solid(gx, 'd2c6a2')
            if i == 0: t = roundel(t, gx, gy, ax, 0, .58, BRIT); t = roundel(t, gx, gy, -ax, 0, .58, BRIT)
            else: b = roundel(b, gx, gy, ax, 0, .58, BRIT); b = roundel(b, gx, gy, -ax, 0, .58, BRIT)
        elif which == 'spad':
            t = camo(gx + i * 3, gy, ['a08a5c', '4d5b38', '6d4a34', '7e8a52', '2f352c'], 3 + i); b = solid(gx, 'd9c78f')
            if i == 0: t = roundel(t, gx, gy, ax, 0, .55, FREN); t = roundel(t, gx, gy, -ax, 0, .55, FREN)
            else: b = roundel(b, gx, gy, ax, 0, .55, FREN); b = roundel(b, gx, gy, -ax, 0, .55, FREN)
        elif which == 'dr1':
            t = solid(gx, 'a01812', .12); b = solid(gx, '96180f' if i else '9a1a12', .1)
            if i == 0: t = cross(t, gx, gy, ax, 0, .40); t = cross(t, gx, gy, -ax, 0, .40)
            if i == 2: b = cross(b, gx, gy, ax, 0, .40); b = cross(b, gx, gy, -ax, 0, .40)
        elif which == 'albatros':
            m = (np.sin(gx * 1.9 + .5 + .25 * np.sin(gy * 3)) > .0)[..., None]; t = np.where(m, solid(gx, '4c5a38'), solid(gx, '6b4a62')); b = solid(gx, '8fb0b8')
            if i == 0: t = cross(t, gx, gy, ax, 0, .55); t = cross(t, gx, gy, -ax, 0, .55)
            else: b = cross(b, gx, gy, ax, 0, .42); b = cross(b, gx, gy, -ax, 0, .42)
        else:
            t = lozenge(gx, gy, LOZ_T); b = lozenge(gx, gy, LOZ_B)
            if i == 0: t = cross(t, gx, gy, ax, 0, .60, 'balken'); t = cross(t, gx, gy, -ax, 0, .60, 'balken')
            else: b = cross(b, gx, gy, ax, 0, .48, 'balken'); b = cross(b, gx, gy, -ax, 0, .48, 'balken')
        wt.append((finish_wing(t), finish_wing(b)))
    if which == 'bristol':
        s = solid(sy, '4b4229'); s = over(s, edge(1.28 - sy), hexc('9c2018')); s = over(s, edge(np.abs(sy - 1.25) - .035), hexc('e9e4d4')); s = over(s, edge(np.abs(sy + 3.75) - .09), hexc('e9e4d4')); pl = s; s = roundel(s, sy, sz, -2.85, .06, .27, BRIT); cw = '9c2018'
    elif which == 'camel':
        s = solid(sy, '5a5130'); s = over(s, edge(np.abs(sy + 1.45) - .07), hexc('e9e4d4')); s = over(s, edge(np.abs(sy + 2.75) - .06), hexc('e9e4d4')); pl = s; s = roundel(s, sy, sz, -2.05, .02, .30, BRIT); cw = 'b08a3c'
    elif which == 'se5a': s = solid(sy, '4f5434'); s = over(s, edge(np.maximum(np.abs(sy + 1.55) - .16, -9)), hexc('d8d2c0')); pl = s; s = roundel(s, sy, sz, -2.35, .02, .31, BRIT); cw = '555a3c'
    elif which == 'spad': s = camo(sy, sz * 1.4, ['a08a5c', '4d5b38', '6d4a34', '7e8a52', '2f352c'], 7); s = over(s, edge(np.abs(sy + 1.75 + sz * .5) - .13), hexc('e9e4d4')); s = over(s, edge(np.abs(sy + 1.75 + sz * .5) - .07), hexc('2a5fa8')); pl = s; cw = 'a08a5c'
    elif which == 'dr1': s = solid(sy, 'a01812', .12); s = over(s, edge(np.maximum(np.abs(sy + 2.35) - .33, -9)), hexc('e8e2d2')); pl = s; s = cross(s, sy, sz, -2.35, .04, .19, border=.05); cw = 'a01812'
    elif which == 'albatros':
        gr = fbm(sy * 1.3, sz * 26, 4, 3); s = (hexc('b5803e') * (.74 + .42 * gr)[..., None]).astype(np.float32); d = np.minimum(np.abs((sy / .95 + .5) % 1 - .5) * .95, 9); s *= (1 - .35 * np.exp(-(d / .008) ** 2))[..., None]
        s = over(s, edge(sy + 3.3), hexc('1d2a55')); s = over(s, edge(np.abs(sy + 1.45) - .10), hexc('ece8dc')); s = over(s, edge(np.abs(sy + 1.45) - .05), hexc('1d2a55')); pl = s; s = cross(s, sy, sz, -2.2, .05, .25); cw = '7f8a8c'
    else: s = lozenge(sy, sz, LOZ_T); s = over(s, edge(-(sy + .2)), hexc('b99a1e')); s = over(s, edge(np.abs(sy + 1.55) - .12), hexc('b99a1e')); pl = s; s = cross(s, sy, sz, -2.4, .03, .26, 'balken'); cw = 'b99a1e'
    oil = .28 if which in ('dr1', 'albatros') else .5; return wt, finish_side(s, oil), finish_side(pl, oil), cw

reset(); wt, side, plain, cowlc = livery(); M = {}
sideh, dirt = side_relief(); side = side * (1 - dirt)[..., None]; plain = plain * (1 - dirt)[..., None]; wh = []
for i, w in enumerate(S['wings']): h, dirt = wing_relief(w); wh.append(h); wt[i] = tuple(q * (1 - dirt)[..., None] for q in wt[i])
def M_(k, *a, **q): M[k] = Mat(k, *a, **q); return M[k]
M_('wood', '7a4f28', .42, var=.25, scale=14); M_('strut', '8a6236' if which not in ('dr1', 'd7') else ('8e1812' if which == 'dr1' else '4d5a4c'), .5); M_('steel', '3a3c40', .38, .9, bump=.2); M_('gun', '232427', .36, .92); M_('alu', 'a9abad', .34, .95, var=.18, bump=.2, bscale=40)
M_('brass', 'a07a38', .3, .95); M_('rubber', '4a4744', .85); M_('leather', '4d2f1b', .6, bump=.6, bscale=120); M_('dark', '14110f', .9); M_('skin', 'c08a68', .55, var=.05); M_('coat', '54381f', .48, var=.22, scale=9, bump=.5, bscale=70); M_('fleece', 'c2ab80', .95, var=.2, scale=60, bump=1.2, bscale=160); M_('helm', '3f2614', .42, var=.18, scale=12, bump=.35, bscale=110); M_('strap', '8a7a58', .8, var=.12, scale=40); M_('hair', '3a2416', .9); M_('scarf', 'ded6c4', .8); M_('wire', '6b6e70', .4, .8, var=0); M_('exh', '4a3a30', .7, .6, var=.35); M_('glass', '9fb4bc', .08, .1, var=0); M_('rad', '2a2a28', .5, .7); M_('cowl', cowlc, .34 if which != 'dr1' else .4, .75 if which in ('camel', 'albatros') else .15, bump=.2, bscale=12); M_('disc', {'bristol': '9c2018', 'camel': 'd8d0b8', 'se5a': '4f5434', 'spad': 'c9bd9a', 'dr1': 'a01812', 'albatros': '1d2a55', 'd7': 'b99a1e'}[which], .6)
if S['rotary']:
    m = M['cowl']; x = m.xyz(); u = m.math('MULTIPLY_ADD', m.math('ARCTAN2', x[2], x[0]), .5 / math.pi, .5); m.addheight(m.htex(himage('cowlh', cowl_relief()), u, m.math('MULTIPLY', x[1], .5))); m.done()
def wingmat(i):
    m = Mat(f'wing{i}', rough=.62, var=0); x = m.xyz(); w = S['wings'][i]; u = m.math('MULTIPLY_ADD', x[0], .1, .5); v = m.math('MULTIPLY_ADD', x[1], .4, .5 - w['y'] * .4)
    a = m.tex(image(f'wt{i}', wt[i][0]), u, v); b = m.tex(image(f'wb{i}', wt[i][1]), u, v); nz = m.normal_z()[2]; m.col = m.mix(m.math('GREATER_THAN', nz, 0.), b, a)
    m.addheight(m.htex(himage(f'wh{i}', wh[i]), u, v)); M[f'wing{i}'] = m.done(); return m
def sidemat():
    m = Mat('side', rough=.55 if which != 'albatros' else .34, var=0); x = m.xyz(); u = m.math('MULTIPLY_ADD', x[1], .1, .7); v = m.math('MULTIPLY_ADD', x[2], 1 / 3, .5); m.col = m.mix(m.math('GREATER_THAN', m.math('ABSOLUTE', m.normal_z()[2]), .72), m.tex(image('sideim', side), u, v), m.tex(image('plainim', plain), u, v))
    m.addheight(m.htex(himage('sideh', sideh), u, v))
    M['side'] = m.done(); return m
side_m = sidemat(); parts, moving, hinge = [], {}, {}
g = lambda k: M[k].m

def wing(i, w):
    hs, c, dih, rib = w['span'] / 2, w['chord'], math.tan(math.radians(w.get('dih', 0))), .33; mat = wingmat(i).m; af = airfoil(NA, w.get('thick', .085)); y0 = w['y']
    ail = w.get('ail'); tipl = w['tip']; objs = []
    def le(x): r = max(0, (abs(x) - (hs - tipl)) / tipl); return y0 + c / 2 - c * .42 * (1 - math.sqrt(max(0, 1 - r ** 2.2))) - (w.get('rake', 0) * 0)
    def te(x):
        r = max(0, (abs(x) - (hs - tipl)) / tipl); q = abs((x / rib + .5) % 1 - .5) * 2; y = y0 - c / 2 + c * .40 * (1 - math.sqrt(max(0, 1 - r ** 2.6))) + .018 * (1 - (1 - q) ** 2) - .009 - w.get('rake', 0) * max(0, abs(x) / hs - .62) * .5
        if 'cut' in w and abs(x) < w['cut'][0]: y += w['cut'][1] * math.sqrt(1 - (abs(x) / w['cut'][0]) ** 2)
        return y
    st = sorted({round(k * rib / 6, 4) for k in range(int(hs / rib * 6) + 1)} | {round(hs - tipl * (1 - math.sin(a * math.pi / 28)), 4) for a in range(15)} | ({ail[0], ail[1]} if ail else set()) | ({w['cut'][0] * q for q in (.2, .4, .55, .7, .8, .9, .96, 1)} if 'cut' in w else set())); st = [x for x in st if x < hs - .004] + [hs - .004]
    split = .76
    def build(xs, f0, f1, name):
        v = []; nl = 0
        for x in xs:
            L, T = le(x), te(x); cc = max(.02, L - T); sag = 1 - .07 * abs(math.sin(math.pi * x / rib)) ** .7; nl = 0; tr = min(1, cc / c * 1.15)
            for a, h in af:
                a2 = min(max(a, f0), f1)
                if a2 != a:  # clamp on to the split plane, keep thickness there
                    top = h > .05 or (h > .012 and a > .5); k = min(af[:NA + 1] if af.index((a, h)) <= NA else af[NA:], key=lambda p: abs(p[0] - a2)); h = k[1]
                v.append((x, L - a2 * cc, w['z'] + abs(x) * dih + h * c * sag * tr)); nl += 1
        return mesh(name, v, grid_faces(nl, len(xs), True) + [tuple(range(nl)), tuple(range((len(xs) - 1) * nl, len(xs) * nl))], mat, angle=50)
    full = [-x for x in reversed(st) if x > 0] + st
    if ail:
        inner = [x for x in full if abs(x) <= ail[0]]; objs.append(build(inner, 0, 1, 'w'))
        for s in (-1, 1):
            mid = sorted(s * x for x in st if ail[0] <= x <= ail[1]); out = sorted(s * x for x in st if x >= ail[1]); objs.append(build(mid, 0, split, 'w')); objs.append(build(out, 0, 1, 'w'))
            a = build(mid, split + .012, 1, 'a'); xm = s * (ail[0] + ail[1]) / 2; cc = le(xm) - te(xm); key = 'aileron_' + ('R' if s > 0 else 'L') + ('2' if i else '')
            hp = lambda x: Vector((x, le(x) - (split + .006) * (le(x) - te(x)), w['z'] + abs(x) * dih + .030 * c)); h0, h1 = hp(s * ail[0]), hp(s * ail[1]); hinge[key] = (h1 - h0) * s; moving.setdefault(key, []).append((a, (h0 + h1) / 2))
    else: objs.append(build(full, 0, 1, 'w'))
    parts.extend(objs); w['le'], w['te'], w['dz'] = le, te, dih
for i, w in enumerate(S['wings']): wing(i, w)

# ---- fuselage, cockpit, pilot ----
f = loft('fus', S['fus'], g('side'), 72); cy, cz, cw, cl = S['cockpit']
f.data.materials.append(g('dark')); parts.append(cut(f, ball('hole', (0, cy, cz), (cw, cl, .42), g('dark'), 48, 24)))
if S.get('gunner'): cut(f, ball('hole', (0, S['gunner'], .56), (.33, .33, .5), g('dark'), 48, 24))
# leather-padded coaming following the fuselage surface
def top_z(x, y):
    a = S['fus']
    for p, q in zip(a, a[1:]):
        if q[0] <= y <= p[0]:
            t = (y - p[0]) / (q[0] - p[0]); w, h, zc, e = [p[k] + (q[k] - p[k]) * t for k in (1, 2, 4, 5)]; return zc + h * max(0, 1 - min(1, abs(x) / w) ** e) ** (1 / e)
    return 0
def rimpt(t):
    lo, hi = .2, 1.3
    for _ in range(16):
        k = (lo + hi) / 2; x, y = cw * k * math.cos(t), cy + cl * k * math.sin(t); z = top_z(x, y); inside = k * k + ((z - cz) / .42) ** 2 < 1
        lo, hi = (k, hi) if inside else (lo, k)
    return (x, y, z)
parts.append(path_tube('rim', [rimpt(2 * math.pi * k / 56) for k in range(57)], [.022 + .0025 * math.sin(k * math.pi / 2) for k in range(57)], g('leather'), 12))
px = cy - .06; pz = cz + .13
def ribbon(name, pts, w, th, mat, c=(0, 0, -.2)):
    """flat strap lying on a body: its face points away from `c`"""
    P_ = [Vector(p) for p in pts]; v = []
    for i, p in enumerate(P_):
        d = (P_[min(i + 1, len(P_) - 1)] - P_[max(i - 1, 0)]).normalized(); n = p - Vector(c); n = (n - d * n.dot(d)).normalized(); u = d.cross(n); v += [p + u * a * w / 2 + n * b * th for a, b in ((-1, 0), (1, 0), (1, 1), (-1, 1))]
    return mesh(name, v, grid_faces(4, len(P_), True) + [(0, 1, 2, 3), tuple(range(len(v) - 4, len(v)))], mat)
def curve(pts, k=5):
    """smooth curve through points"""
    P_ = [Vector(p) for p in pts]; P_ = [P_[0] * 2 - P_[1]] + P_ + [P_[-1] * 2 - P_[-2]]; o = []
    for a, b, c, d in zip(P_, P_[1:], P_[2:], P_[3:]):
        for q in range(k): t = q / k; o.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return o + [P_[-2]]
def person(grips, elbow=(.200, -.01, -.33), shw=.166):
    """airman facing +Y, neck base at the origin. grips: where the two gloves close. Returns (torso, head) object lists."""
    vl = lambda secs: xform(loft('t', secs, g('coat'), 40), Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1))))
    T_, Hd = [], []; body = [vl([(-.60, .165, .13, .13, 0, 2.3), (-.50, .155, .115, .12, 0, 2.3), (-.38, .160, .12, .12, 0, 2.3), (-.24, shw, .132, .125, -.005, 2.3), (-.13, shw + .003, .118, .115, -.012, 2.3), (-.07, .150, .095, .095, -.015, 2.1), (-.03, .095, .075, .080, -.012, 2), (.01, .070, .065, .070, -.005, 2)])]
    for s in (-1, 1):
        sh = Vector((s * shw, -.012, -.105)); gr = Vector(grips[s > 0]); el = Vector((s * elbow[0], elbow[1], elbow[2])); wr = gr + (el - gr).normalized() * .085
        body += [ball('t', sh, (.076, .078, .072), g('coat'), 20, 14), path_tube('t', curve([sh, sh.lerp(el, .5) + Vector((s * .016, 0, 0)), el]), [.074 - .012 * k / 10 for k in range(11)], g('coat'), 18), ball('t', el, .060, g('coat')), path_tube('t', curve([el, el.lerp(wr, .5) + Vector((0, 0, -.006)), wr]), [.062 - .016 * k / 10 for k in range(11)], g('coat'), 18)]
        for q in (.35, .55, .75): p = sh.lerp(el, q); body.append(ball('t', p + Vector((s * .012, .02, 0)), (.066, .066, .018), g('coat')))   # creases in the sleeve
        d = (gr - el).normalized(); cuff = path_tube('t', [wr - d * .055, wr - d * .045, wr + d * .015, wr + d * .035], [.058, .062, .046, .036], g('leather'), 20)
        side = Vector((-s, 0, 0)); palm = ball('t', gr - d * .012 + side * -.012, (.028, .040, .034), g('leather')); fing = [path_tube('t', curve([gr + side * -.020 + Vector((0, .012, z)), gr + side * .004 + Vector((0, .034, z)), gr + side * .022 + Vector((0, .014, z)), gr + side * .014 + Vector((0, -.006, z))], 3), .0115, g('leather'), 10) for z in (-.030, -.010, .010, .030)]
        thumb = path_tube('t', [gr + side * -.012 + Vector((0, -.02, .02)), gr + side * .012 + Vector((0, -.022, .034)), gr + side * .022 + Vector((0, -.004, .040))], [.014, .013, .010], g('leather'), 10); T_.append(organic([cuff, palm, thumb] + fing, 'glove', .006, .14))
    T_.append(organic(body, 'coat', .010, .16))
    # coat front, belt and harness
    T_.append(ribbon('placket', curve([(.03, .128, -.36), (.03, .137, -.24), (.025, .112, -.13), (.02, .082, -.06)]), .012, .006, g('leather')))
    for z in (-.30, -.21, -.13): T_.append(ball('button', (.052, .126 if z > -.2 else .136, z), (.010, .006, .010), g('brass'), 10, 6))
    for s in (-1, 1):
        T_.append(ribbon('harn', curve([(s * .055, .140, -.36), (s * .080, .140, -.24), (s * .098, .112, -.13), (s * .104, .045, -.050), (s * .102, -.045, -.048), (s * .092, -.110, -.13), (s * .070, -.121, -.26), (s * .045, -.114, -.38)], 6), .040, .008, g('strap'), (0, 0, -.22))); T_.append(box('hbuck', (s * .088, .143, -.19), (.050, .010, .034), g('brass'), .003))
    # sheepskin collar standing up round the neck, open at the throat, over a wrapped scarf
    rnd = np.random.RandomState(5); col = []
    for k in range(27):
        a = math.radians(-232 + k * 284 / 26); f_ = abs(k - 13) / 13; R_ = Vector((.112 * math.cos(a), .098 * math.sin(a) - .012 + .012 * f_, -.022 - .030 * f_ ** 2)); col += [ball('t', R_ + Vector(rnd.normal(0, .003, 3)), .032 + .006 * rnd.rand(), g('fleece'), 10, 8), ball('t', R_ * .94 + Vector((0, 0, .030)) + Vector(rnd.normal(0, .003, 3)), .023 + .005 * rnd.rand(), g('fleece'), 10, 8)]
    for s in (-1, 1): col += [ball('t', (s * (.060 - .012 * k), .088 + .012 * min(k, 3), -.075 - .032 * k), (.034 - .003 * k, .018, .024), g('fleece'), 12, 8) for k in range(5)]
    T_.append(organic(col, 'collar', .0085, .18))
    T_.append(organic([path_tube('t', [((.076 + .004 * k) * math.cos(a), (.070 + .004 * k) * math.sin(a) + .004, .016 + .020 * k + .008 * math.sin(a * 2 + k * 2)) for a in [q * math.pi / 12 for q in range(25)]], .017, g('scarf'), 10) for k in range(2)] + [ball('t', (.02, -.078, .02), (.026, .018, .022), g('scarf'))], 'wrap', .0065, .15))
    # head
    sk = lambda c, r, a=16, b=12: ball('t', c, r, g('skin'), a, b)
    Hd.append(organic([sk((0, .0, .158), (.076, .096, .096), 28, 20), sk((0, .042, .095), (.056, .056, .062), 20, 14), sk((0, .080, .060), (.024, .020, .019)), path_tube('t', [(0, .020, .06), (0, .0, .0), (0, -.005, -.03)], [.050, .052, .056], g('skin'), 16), path_tube('t', curve([(0, .090, .165), (0, .108, .140), (0, .120, .120)]), [.010 + .0008 * k for k in range(11)], g('skin'), 10), sk((0, .113, .114), (.017, .013, .010)), sk((0, .096, .083), (.024, .010, .0065)), sk((0, .094, .072), (.020, .011, .0075)), path_tube('t', [(-.045, .072, .176), (0, .090, .172), (.045, .072, .176)], .013, g('skin'), 10)] + [sk((s * .038, .064, .112), (.026, .026, .024)) for s in (-1, 1)], 'face', .0045, .16))
    Hd.append(organic([path_tube('t', curve([(-.034, .088, .087), (-.014, .104, .094), (0, .105, .092), (.014, .104, .094), (.034, .088, .087)], 3), [.004, .005, .006, .007, .007, .007, .006, .007, .007, .007, .006, .005, .004], g('hair'), 8)], 'tache', .0035, .3))
    hm = lambda c, r: ball('t', c, r, g('helm'), 32, 22)
    h = organic([hm((0, -.006, .162), (.088, .110, .106)), hm((0, -.035, .088), (.074, .072, .078))] + [hm((s * .070, .004, .098), (.022, .050, .066)) for s in (-1, 1)] + [path_tube('t', curve([(s * .066, .022, .060), (s * .055, .040, .040), (s * .030, .054, .030)]), [.017 - .0007 * k for k in range(11)], g('helm'), 12) for s in (-1, 1)], 'helm', .0055, .16)
    h = cut(h, ball('c', (0, .118, .118), (.058, .080, .079), g('helm'), 40, 28)); Hd.append(h)
    el = lambda a, k=0.: ((.0885 + k) * math.sin(a), -.006 - (.1105 + k) * math.cos(a))
    dome = lambda x, t, k=.0015: Vector((x, -.006 + (.110 + k) * math.sqrt(max(0, 1 - (x / .088) ** 2)) * math.cos(t), .162 + (.106 + k) * math.sqrt(max(0, 1 - (x / .088) ** 2)) * math.sin(t)))
    for x_ in (-.030, .030): Hd.append(path_tube('seam', [dome(x_, .42 + k * 2.9 / 26) for k in range(27)], .0026, g('leather'), 6))
    Hd.append(path_tube('browroll', curve([(-.064, .070, .176), (-.045, .092, .192), (0, .108, .200), (.045, .092, .192), (.064, .070, .176)]), .0085, g('leather'), 10))
    for s in (-1, 1): q = lathe('ear', [(.001, .013), (.020, .012), (.027, .006), (.029, -.004)], g('leather'), 24, 'X'); xform(q, Matrix.Translation((s * .088, .0, .104)) @ Matrix.Diagonal((s, 1, 1, 1))); fl(q, s); Hd.append(q); Hd.append(ribbon('chin', curve([(s * .092, .012, .085), (s * .078, .030, .050), (s * .045, .052, .026), (0, .066, .024)]), .014, .003, g('leather'), (0, 0, .11)))
    # goggles: padded mask, brass rims, domed glass, elastic strap
    mask = [path_tube('t', [(s * .037 + .034 * math.cos(a), .098 - .020 * abs(s * .037 + .034 * math.cos(a)) / .05 , .148 + .030 * math.sin(a)) for a in [k * math.pi / 10 for k in range(21)]], .0105, g('helm'), 10) for s in (-1, 1)] + [ball('t', (0, .104, .152), (.014, .010, .010), g('helm'))]
    Hd.append(organic(mask, 'mask', .0045, .2))
    for s in (-1, 1):
        R_ = Matrix.Translation((s * .037, .099, .148)) @ Matrix.Rotation(-s * .26, 4, 'Z') @ Matrix.Diagonal((1.12, 1, .98, 1)); q = lathe('rim', [(.026, .004), (.031, .004), (.0325, .010), (.030, .016), (.026, .016), (.026, .004)], g('brass'), 32); l_ = lathe('lens', [(.0005, .017), (.012, .0165), (.022, .0135), (.027, .009)], g('glass'), 32)
        for o in (q, l_): xform(o, R_); Hd.append(o)
        Hd.append(ribbon('gstrap', [Vector((*el(a * s, -.0015), .148 + .010 * math.cos(a) * -1)) for a in [2.35 - k * 2.35 / 14 for k in range(15)]], .020, .0035, g('rubber'), (0, 0, .150)))
    return T_, Hd
def fl(o, s):
    if s < 0: o.data.flip_normals()
def place(objs, M_):
    for o in objs: xform(o, M_)
V3 = lambda x, y, z: (x, px + y, pz + z)
GR = .335, -.27   # stick grip
tor, hd = person([(-.048, GR[0], GR[1]), (.048, GR[0], GR[1])]); place(tor + hd, Matrix.Translation((0, px, pz)))
moving['torso'] = [(o, (0, px, pz - .52)) for o in tor]; moving['head'] = [(o, (0, px, pz)) for o in hd]
# cockpit furniture
yp = cy + cl * .70; parts.append(box('panel', (0, yp, cz - .035), (.38, .018, .18), g('wood'), .006))
for x_, z_, r_ in ((-.12, .04, .038), (0, .06, .046), (.12, .04, .038), (-.07, -.035, .026), (.07, -.035, .026)):
    q = [lathe('dial', [(r_ * .8, -.022), (r_, -.022), (r_ * 1.05, -.012), (r_ * 1.05, 0)], g('brass'), 20), lathe('dface', [(.001, -.017), (r_ * .82, -.017)], g('scarf'), 20), bar('needle', (0, -.019, 0), (r_ * .45, -.019, r_ * .5), .004, .004, g('dark'), 4)]
    for o in q: xform(o, Matrix.Translation((x_, yp - .006, cz - .035 + z_))); parts.append(o)
parts += [path_tube('stick', [V3(0, .29, -.58), V3(0, .325, -.40), V3(0, GR[0], GR[1] - .045)], .014, g('steel'), 10), path_tube('grip', [V3(.048 * math.cos(a), GR[0], GR[1] + .045 * math.sin(a)) for a in [k * math.pi / 8 for k in range(17)]], .010, g('rubber'), 8)]
hr = organic([ball('t', (0, cy - cl - .06, top_z(0, cy - cl - .06) + .008), (.085, .055, .048), g('leather'), 24, 14)], 'headrest', .012, .5); parts.append(hr)
ws = bpy.data.objects.new; wy = cy + cl + .02; wz = top_z(0, wy)
parts.append(plate('wind', [(-.15, wz - .02), (.15, wz - .02), (.12, wz + .17), (-.12, wz + .17)], .008, g('glass'), 'XY', 0, 0)); xform(parts[-1], Matrix(((1, 0, 0, 0), (0, -.35, 1, wy + wz * .35), (0, 1, 0, 0), (0, 0, 0, 1))))
wf = lambda x, h: (x, wy - .35 * (h - wz), h); parts.append(path_tube('wframe', [wf(-.152, wz - .03), wf(-.121, wz + .16), wf(-.10, wz + .174), wf(.10, wz + .174), wf(.121, wz + .16), wf(.152, wz - .03)], .007, g('steel'), 8))
# guns
def jacket(r, y0, y1, slots, mat, n=24):
    """perforated cooling jacket: rows of real openings over an inner barrel"""
    st = [y0]; p = (y1 - y0) / slots
    for k in range(slots): st += [y0 + p * (k + .22), y0 + p * (k + .78), y0 + p * (k + 1)]
    v = [(r * math.cos(2 * math.pi * j / n), y, r * math.sin(2 * math.pi * j / n)) for y in st for j in range(n)]; f = []
    for q, (a, b, c, d) in enumerate(grid_faces(n, len(st), True)):
        if not (q // n % 3 == 1 and q % n % 3 != 0): f.append((a, b, c, d))
    return mesh('jacket', v, f, mat)
def gun(x, y, z, L=.95, sc=(1, 1, 1)):
    G_, T_ = g('gun'), g('steel'); o = [box('gb', (0, -.12, 0), (.072, .44, .125), G_, .007), box('gb2', (0, -.12, .070), (.058, .36, .022), G_, .004), box('gb3', (0, -.345, -.005), (.060, .022, .10), T_, .005), box('feed', (.062, .0, .012), (.060, .13, .052), G_, .005), box('chute', (-.068, .0, -.012), (.070, .10, .042), T_, .004)]
    o += [jacket(.037, .13, L - .03, 7, G_), tube('barrel', (0, .10, 0), (0, L + .015, 0), .017, T_, 14), lathe('gj0', [(.026, .10), (.044, .10), (.044, .135), (.036, .14)], G_, 24), lathe('gj1', [(.036, L - .035), (.043, L - .03), (.043, L - .005), (.024, L), (.024, L + .02), (.034, L + .035), (.037, L + .085), (.022, L + .09), (.013, L + .075)], G_, 24)]
    o += [tube('crank', (.036, -.21, -.01), (.085, -.21, -.01), .013, T_, 12), bar('handle', (.080, -.21, -.01), (.080, -.29, .035), .020, .012, T_, 10), ball('knob', (.090, -.295, .038), .015, G_, 12, 8), tube('gsight', (0, L - .05, .036), (0, L - .05, .085), .005, T_, 8), path_tube('ring', [(.022 * math.cos(a), -.22, .115 + .022 * math.sin(a)) for a in [k * math.pi / 8 for k in range(17)]], .0035, T_, 6), tube('rs', (0, -.22, .075), (0, -.22, .094), .004, T_, 6)]
    o += [box('mount', (0, .06, -.075), (.050, .035, .05), T_, .004), box('mount2', (0, -.25, -.075), (.050, .035, .05), T_, .004)]
    for k in range(6): o.append(ball('rv', (.0365, -.29 + k * .066, .045), .0055, T_, 8, 5)); o.append(ball('rv', (-.0365, -.29 + k * .066, .045), .0055, T_, 8, 5))
    for q in o: xform(q, Matrix.Translation((x, y, z)) @ Matrix.Diagonal((*sc, 1)))
    MUZ.append((x, y + (L + .10) * sc[1], z)); return o
def lewis(x, y, z, L=.9, k=1.):
    d = lathe('drum', [(.01, .052), (.03, .052), (.034, .042), (.098, .040), (.108, .032), (.110, .0), (.108, -.018), (.01, -.02)], g('gun'), 40, 'Z'); xform(d, Matrix.Translation((x, y - .07 * k, z + .095 * k)) @ Matrix.Scale(k, 4)); return gun(x, y, z, L, (k, k, k)) + [d]
def cannon(x, y, z, foot):
    """20 mm automatic cannon on a pylon, recoil spring round the barrel, drum on top"""
    G_, T_ = g('gun'), g('steel'); o = [box('cr', (0, -.10, 0), (.115, .62, .135), G_, .012), box('cr2', (0, -.02, .078), (.085, .34, .03), G_, .006), box('crb', (0, -.43, -.005), (.09, .06, .10), T_, .01), lathe('cb', [(.052, .20), (.052, .30), (.040, .32), (.030, .34), (.027, 1.02), (.040, 1.03), (.043, 1.05), (.043, 1.15), (.036, 1.17), (.020, 1.17), (.018, 1.05)], G_, 28)]
    o.append(path_tube('spr', [(.041 * math.cos(a), .33 + a * .0052, .041 * math.sin(a)) for a in [q * math.pi / 7 for q in range(155)]], .0065, T_, 6)); o += [lathe('mb', [(.044, 1.075 + q * .028), (.047, 1.078 + q * .028), (.047, 1.084 + q * .028), (.044, 1.087 + q * .028)], T_, 24) for q in range(3)]
    d = lathe('mag', [(.01, -.055), (.150, -.055), (.160, -.045), (.160, .045), (.150, .055), (.01, .055)], G_, 48, 'X'); xform(d, Matrix.Translation((0, .02, .235))); o.append(d); o += [box('mrib', (0, .02 + .105 * math.cos(a), .235 + .105 * math.sin(a)), (.120, .018, .018), T_, .004) for a in [q * math.pi / 4 for q in range(8)]] + [lathe('mcap', [(.001, .068), (.035, .066), (.04, .055)], T_, 20, 'X')]; xform(o[-1], Matrix.Translation((0, .02, .235)))
    o += [tube('cc', (.057, -.22, .01), (.105, -.22, .01), .013, T_, 10), path_tube('feedp', curve([(-.05, -.40, -.02), (-.09, -.46, -.05), (-.10, -.40, -.12)]), .011, g('rubber'), 8)]
    for k in range(6): o += [ball('rv', (s * .058, -.36 + k * .10, .045), .007, T_, 8, 5) for s in (-1, 1)]
    h = z - foot; o += [strut('py', (0, .10, -h - .01), (0, .10, -.05), .20, .055, g('strut')), strut('py', (0, -.30, -h - .11), (0, -.30, -.05), .12, .045, g('strut')), box('pf', (0, -.08, -h + .004), (.11, .62, .018), T_, .006)]
    for q in o: xform(q, Matrix.Translation((x, y, z)))
    MUZ.append((x, y + 1.19, z)); return o
if S['guns']:
    gxo, gz, gyo = S['guns']; k = {'dr1': (.74, .92, .74), 'albatros': (1.5, 1.42, 1.5)}.get(which, (1, 1, 1)); gb = {'albatros': .22}.get(which, gyo - .42)
    for x in {'se5a': (-gxo,), 'albatros': (-.175,), 'spad': (), 'd7': ()}.get(which, (-gxo, gxo)): parts += gun(x, gb, max(gz, top_z(abs(x), gyo - .5) + .045 * k[2] + (.02 if which == 'albatros' else 0)), .95, k)
if S.get('hump'): parts.append(loft('hump', [(.95, .20, .10, .1, .40, 2.4), (.7, .27, .22, .1, .42, 2.6), (.2, .30, .27, .1, .42, 2.8), (-.12, .30, .25, .1, .42, 2.8)], g('cowl'), 48))
W0 = S['wings'][0]; topw = lambda x: W0['z'] + abs(x) * W0['dz'] + .115 * W0['chord']   # crest of the top wing
if which == 'se5a': z = W0['z'] + .30; parts += lewis(0, .45, z) + [bar('lm', (0, .35, z - .05), (0, .35, z - .24), .05, .03, g('steel'))]
if which == 'camel':
    for x in (-.62, .62): z = topw(x) + .135; parts += lewis(x, .50, z, .86) + [bar('lm', (x, y_, z - .06), (x, y_ + d_, topw(x) - .05), .035, .025, g('steel'), 10) for y_, d_ in ((.56, .10), (.56, -.04), (.25, .0))] + [box('lf', (x, .52, topw(x) - .004), (.09, .30, .014), g('steel'), .004)]
if which == 'spad': # 37 mm gun lying in the engine vee, muzzle through the propeller hub, breech in front of the pilot
    parts += [lathe('can', [(.050, 1.9), (.050, 2.20), (.056, 2.21), (.056, 2.27), (.050, 2.28), (.034, 2.28), (.030, 2.20), (.030, 2.0)], g('gun'), 32), lathe('bore', [(.001, 2.12), (.031, 2.12)], g('dark'), 24)]; MUZ.append((0, 2.30, 0))
    zt_ = top_z(0, .15); parts += [loft('bf', [(.95, .05, .02, .1, zt_ - .04, 2.2), (.78, .105, .075, .1, zt_ - .03, 2.4), (.45, .120, .110, .1, zt_ - .02, 2.6), (.22, .115, .110, .1, zt_ - .02, 2.8)], g('cowl'), 48), box('br', (0, .10, zt_ + .035), (.150, .26, .125), g('gun'), .014), box('bw', (.02, .02, zt_ + .10), (.09, .07, .05), g('steel'), .008), tube('bh', (.075, .06, zt_ + .05), (.150, .06, zt_ + .05), .013, g('steel'), 12), bar('bl', (.145, .06, zt_ + .05), (.145, -.01, zt_ + .13), .024, .014, g('steel'), 10), ball('bk', (.145, -.015, zt_ + .137), .019, g('rubber'), 14, 10), tube('rc', (-.05, .22, zt_ + .115), (-.05, .62, zt_ + .10), .020, g('steel'), 16)]
    parts += [ball('rv', (s * .076, .0 + q * .05, zt_ + .075), .006, g('steel'), 8, 5) for s in (-1, 1) for q in range(5)]
if which == 'd7':
    w = S['wings'][-1]
    for x in (-1.55, 1.55): ft = w['z'] + abs(x) * w['dz'] + .15 * w['chord']; parts += cannon(x, .14, ft + .13, ft)
# ---- rear gunner and rockets ----
if S.get('gunner'):
    ty = S['gunner']; zr = top_z(0, ty) + .035; zg = zr + .40; A_ = Matrix.Translation((0, ty, 0)) @ Matrix.Rotation(math.pi, 4, 'Z'); tp, gp = (0, ty, zr), (0, ty, zg); st_, bl_ = g('steel'), g('gun'); tur, tg = [], []
    parts.append(lathe('ringb', [(.330, -.10), (.405, -.10), (.412, -.02), (.400, .0), (.345, .0), (.330, -.02)], g('side'), 72, 'Z')); xform(parts[-1], Matrix.Translation((0, ty, zr)))
    tur += [path_tube('ring', [(.372 * math.cos(a), .372 * math.sin(a), zr + .016) for a in [k * math.pi / 32 for k in range(65)]], .017, st_, 12)] + [box('tooth', (.392 * math.cos(a), .392 * math.sin(a), zr + .016), (.014, .014, .012), st_) for a in [k * math.pi / 36 for k in range(72)]]
    hoop = [Vector((.372 * math.cos(a), .372 * math.sin(a) * .98, zr + .02 + (zg - zr - .075) * math.sin(a) ** .55 if 0 < a < math.pi else zr + .02)) for a in [k * math.pi / 28 for k in range(29)]]; tur.append(path_tube('hoop', hoop, .0145, bl_, 12)); tur.append(path_tube('hoop2', [p * .985 - Vector((0, 0, .085 * math.sin(k * math.pi / 28) - .002)) for k, p in enumerate(hoop)], .009, bl_, 10))
    for s in (-1, 1): tur += [path_tube('stay', [(s * .20, .30, zg - .09), (s * .33, .12, zr + .10), (s * .355, -.05, zr + .02)], .010, st_, 10), tube('spr', (s * .345, .05, zr + .03), (s * .29, .22, zr + .20), .017, st_, 14)]
    tor, hd = person([(-.045, .185, -.055), (.045, .185, -.055)], (.27, -.03, -.27), .185); place(tor + hd, Matrix.Translation((0, -.115, zg + .03))); tur += tor + hd
    n0 = len(MUZ)
    for x in (-.075, .075): tg += lewis(x, .42, zg, .78, .92)
    del MUZ[n0:]; tg += [box('yoke', (0, .40, zg - .055), (.21, .05, .035), st_, .006), box('yoke2', (0, .24, zg - .045), (.19, .03, .025), st_, .005), tube('piv', (0, .40, zg - .06), (0, .372, zg - .085), .022, st_, 14), bar('spade', (-.055, .085, zg - .0), (.055, .085, zg - .0), .022, .022, g('wood'), 12)] + [path_tube('grip', [(s * .040, .10, zg + .0), (s * .045, .072, zg + .01), (s * .045, .070, zg - .06)], .012, g('wood'), 12) for s in (-1, 1)] + [path_tube('rsight', [(.032 * math.cos(a), .92, zg + .085 + .032 * math.sin(a)) for a in [k * math.pi / 10 for k in range(21)]], .0032, st_, 6), tube('rsp', (0, .92, zg - .02), (0, .92, zg + .055), .0045, st_, 6), box('rsb', (0, .92, zg), (.16, .02, .012), st_, .003)]
    place(tur + tg, A_); moving['turret'] = [(o, tp) for o in tur]; moving['tguns'] = [(o, gp) for o in tg]; print('EXPORT turret pivot game', (0, round(zr, 3), -ty), 'guns', (0, round(zg, 3), -ty), 'gun muzzles local x +-.075, z', round(.42 + (.78 + .10) * .92, 3))
    w = S['wings'][-1]
    for s in (-1, 1):
        for x in (1.75, 2.0, 2.25):
            z = w['z'] + x * w['dz'] - .115; yc = w['y'] + .10; X_ = s * x; o = [lathe('rk', [(.001, .60), (.012, .575), (.028, .50), (.040, .40), (.046, .36), (.046, -.22), (.040, -.25), (.026, -.27), (.020, -.27), (.018, -.20)], g('disc'), 20), lathe('rb', [(.0475, .20), (.0475, .24)], g('brass'), 28), lathe('rb2', [(.0475, -.12), (.0475, -.09)], g('scarf'), 28), bar('rail', (0, -.42, .072), (0, .46, .072), .02, .03, g('steel'), 8)]
            o += [xform(plate('fin', [(-.26, .040), (-.10, .040), (-.20, .115), (-.28, .115)], .005, g('steel'), 'YZ', 0, 0), Matrix.Rotation(a, 4, 'Y')) for a in (.785, 2.356, 3.927, 5.498)] + [box('clip', (0, y_, .052), (.03, .035, .035), g('steel'), .003) for y_ in (.28, -.12)] + [strut('hang', (0, y_, .072), (0, y_, .150), .06, .022, g('strut'), 10) for y_ in (.32, -.22)]
            for q in o: xform(q, Matrix.Translation((X_, yc, z)))
            parts += o; MUZ.append((X_, yc + .62, z))
print('EXPORT muzzles game', [(round(x, 3), round(z, 3), round(-y, 3)) for x, y, z in MUZ])
print('EXPORT tips', [(w['span'] / 2, round(w['z'] + w['span'] / 2 * w['dz'], 3), 'root z', round(w['z'], 3)) for w in S['wings']])

# ---- nose ----
nose = S['nose']
if S['rotary']:
    r, y1, y0 = S['cowl']; parts.append(lathe('cowl', [(r * .60, y1 - .015), (r * .66, y1 + .02), (r * .80, y1 + .012), (r * .93, y1 - .05), (r, y1 - .16), (r * 1.01, y0), (r * .97, y0), (r * .96, y1 - .17), (r * .88, y1 - .08), (r * .66, y1 - .03), (r * .60, y1 - .015)], g('cowl'), 80)); mod(parts[-1], 'BEVEL', width=.02, segments=3, limit_method='ANGLE', angle_limit=math.radians(14)); parts[-1].data.shade_smooth()
    parts += [lathe('band', [(r * 1.008, y0 + .012), (r * 1.020, y0 + .016), (r * 1.020, y0 + .044), (r * 1.008, y0 + .048)], g('steel'), 80), box('buckle', (0, y0 + .03, -r * 1.03), (.09, .035, .022), g('steel'), .005)]
    parts += [lathe('crank', [(.02, y1 - .02), (.10, y1 - .03), (.13, y1 - .12), (.13, y1 - .42), (.02, y1 - .42)], g('alu'), 36), lathe('fire', [(.01, y0 + .06), (r * .96, y0 + .06)], g('dark'), 48)]
    for k in range(9):
        a = 2 * math.pi * k / 9 + math.pi / 2; T = Matrix.Rotation(-a + math.pi / 2, 4, 'Y') @ Matrix.Identity(4); fins = [(.045, .12)]
        for q in range(13): h = .148 + q * .0195; fins += [(.048, h), (.070, h + .003), (.070, h + .008), (.048, h + .011)]
        c = lathe('cyl', fins + [(.05, .41), (.036, .425), (.02, .43)], g('steel'), 18, 'Z', True); xform(c, Matrix.Translation((0, y1 - .27, 0)) @ Matrix.Rotation(-a, 4, 'Y') @ Matrix.Rotation(math.pi / 2, 4, 'Y')); parts.append(c)
        d = Vector((math.cos(a), 0, math.sin(a))); parts.append(tube('push', d * .13 + Vector((0, y1 - .16, 0)), d * .40 + Vector((0, y1 - .20, 0)), .008, g('brass'), 8)); parts.append(path_tube('intake', [d * .12 + Vector((0, y1 - .38, 0)), d * .26 + Vector((0, y1 - .40, 0)), d * .40 + Vector((0, y1 - .34, 0))], .017, g('alu'), 10)); parts.append(tube('rock', d * .415 + Vector((-.03 * d.z, y1 - .22, .03 * d.x)), d * .415 + Vector((.03 * d.z, y1 - .22, -.03 * d.x)), .009, g('steel'), 8))
elif S['eng'] == 'round':
    parts.append(lathe('radr', [(.46, 1.80), (.47, 1.90), (.44, 1.96), (.36, 1.95), (.34, 1.90)], g('cowl'), 72)); parts.append(lathe('radc', [(.03, 1.915), (.36, 1.915)], g('rad'), 32))
    for k in range(-7, 8): x = k * .046; h = math.sqrt(max(0, .345 ** 2 - x * x)); parts.append(bar('shut', (x, 1.925, -h), (x, 1.925, h), .012, .03, g('steel'), 4))
elif S['eng'] in ('box', 'car'):
    y = S['fus'][0][0]; w, hu, hd = S['fus'][0][1:4]; parts.append(loft('radf', [(y - .02, w + .015, hu + .02, hd + .02, 0, 6), (y + .05, w + .01, hu + .015, hd + .015, 0, 6), (y + .07, w - .02, hu - .02, hd - .02, 0, 6)], g('cowl' if S['eng'] == 'car' else 'alu'), 72)); z0 = -.05 if S['eng'] == 'car' else -hd + .06
    parts.append(box('radc', (0, y + .065, (hu - .06 + z0) / 2), (w * 1.72, .03, hu - .06 - z0), g('rad')))
    for k in range(-8, 9): parts.append(box('rf', (k * w * .1, y + .085, (hu - .06 + z0) / 2), (.007, .014, hu - .07 - z0), g('brass' if S['eng'] == 'box' else 'steel')))
    for k in range(5): parts.append(box('rh', (0, y + .088, z0 + (k + .5) * (hu - .06 - z0) / 5), (w * 1.7, .008, .007), g('steel')))
if S.get('exhaust'):
    for s in (-1, 1):
        z = .12; parts.append(path_tube('ex', [(s * .46, 1.45, z), (s * .52, 1.3, z), (s * .53, .4, z - .03), (s * .52, -.6, z - .06), (s * .50, -1.5, z - .08)], .048, g('exh'), 20)); parts += [path_tube('exs', [(s * .36, y, z + .1), (s * .46, y, z + .09), (s * .52, y - .06, z)], .034, g('exh'), 16) for y in (1.35, 1.1, .85, .6)]
if S.get('cyl'):
    for k in range(6): y = 1.45 - k * .2; h = top_z(0, y); parts += [lathe('cy', [(.060, h - .1), (.060, h + .02), (.068, h + .024), (.068, h + .036), (.060, h + .04), (.062, h + .10), (.054, h + .135), (.04, h + .152), (.02, h + .16)], g('steel'), 24, 'Z', True)]; xform(parts[-1], Matrix.Translation((0, y, 0))); parts.append(path_tube('exs', [(.03, y, h + .06), (.14, y, h + .08), (.24, y - .05, h + .03)], .026, g('exh'), 14)); parts += [path_tube('spring', [(-.034 + .014 * math.cos(a), y + .014 * math.sin(a), h + .15 + a * .0028) for a in [q * math.pi / 5 for q in range(41)]], .003, g('steel'), 5), bar('rocker', (-.036, y, h + .205), (.02, y, h + .185), .016, .012, g('brass'), 8), path_tube('lead', [(-.05, y, h + .09), (-.10, y, h + .10), (-.12, y - .08, h + .02)], .005, g('rubber'), 6)]
    parts += [path_tube('exm', [(.24, 1.5, .40), (.27, 1.2, .43), (.27, .6, .44), (.34, .3, .42), (.44, .0, .36)], .045, g('exh'), 20), tube('cam', (0, 1.55, top_z(0, 1.2) + .17), (0, .38, top_z(0, .5) + .17), .022, g('brass'))]
if S.get('spinner'): r = S['spinner']; moving['prop'] = [(lathe('spin', [(.005, 2.02 + .42)] + [(r * math.sin(a * math.pi / 32), 2.02 + .42 * math.cos(a * math.pi / 32)) for a in range(1, 17)] + [(r, 1.99)], g('cowl'), 64, cap=True), (0, nose - .14, 0))]
# laminated propeller with real twist
py = nose + (.02 if not S.get('spinner') else -.14); v = []; Rp = S['prop'] / 2; ns = 40; NP = 20
for s in range(-ns, ns + 1):
    t = s / ns; r = abs(t); ch = (.10 + .135 * math.sin(min(1, r * 1.12) * math.pi * .72)) * math.sqrt(max(.012, 1 - (max(0, r - .80) / .20) ** 2.4)); tw = math.radians(72 - 52 * r ** .6) * (1 if t >= 0 else -1); th = .075 * (1 - r) + .016
    for k in range(NP):
        a = 2 * math.pi * k / NP; a1, a2 = math.cos(a) * ch / 2, math.sin(a) * th / 2; v.append((a1 * math.sin(math.pi / 2 - abs(tw)) * (1 if t >= 0 else -1) - 0, py + a1 * math.sin(abs(tw)) * .8 + a2 * math.cos(tw), t * Rp))
pw = Mat('prop', '8a5a2c', .28, var=0); x = pw.xyz(); st = pw.math('SINE', pw.math('MULTIPLY', x[1], 190.)); pw.col = pw.mix(pw.map(st, -.2, .2, 0, 1), (.30, .135, .045, 1), (.13, .05, .017, 1)); M['prop'] = pw.done()
moving.setdefault('prop', []).extend([(mesh('prop', v, grid_faces(NP, 2 * ns + 1, True) + [tuple(range(NP)), tuple(range(2 * ns * NP, 2 * ns * NP + NP))], g('prop')), (0, py, 0)), (lathe('hub', [(.01, py + .075), (.085, py + .07), (.085, py - .06), (.05, py - .16)], g('steel'), 40), (0, py, 0))])
for k in range(8): a = k * math.pi / 4; moving['prop'].append((tube('bolt', (.055 * math.cos(a), py + .06, .055 * math.sin(a)), (.055 * math.cos(a), py + .09, .055 * math.sin(a)), .011, g('steel'), 6), (0, py, 0)))

# ---- struts and rigging ----
ws_ = S['wings']; wz = lambda w, x: w['z'] + abs(x) * w['dz'] + .03; fr = lambda w, x, q: w['le'](x) - q * (w['le'](x) - w['te'](x))
def skin(w, x, q, top):
    """height of the wing surface at span x, chord fraction q"""
    a = airfoil(NA, w.get('thick', .085)); a = a[:NA + 1][::-1] if top else a[NA:]; h = float(np.interp(q, [p[0] for p in a], [p[1] for p in a])); return w['z'] + abs(x) * w['dz'] + h * w['chord'] * .97
def wire(a, b, r_=.0075, tb=True):
    a, b = Vector(a), Vector(b); parts.append(tube('wire', a, b, r_, g('wire'), 6)); d = (b - a).normalized()
    if tb and (b - a).length > .8: # turnbuckle and end lug
        c = a + d * .17; parts.append(strut('tb', c - d * .055, c + d * .055, .030, .030, g('brass'), 10)); parts.append(strut('lug', a - d * .01, a + d * .07, .034, .014, g('steel'), 8)); parts.append(strut('lug', b + d * .01, b - d * .07, .034, .014, g('steel'), 8))
def foot(p, up):
    """steel socket and bolts where a strut meets a wing"""
    x, y, z = p; parts.append(box('foot', (x, y, z), (.062, .125, .012), g('steel'), .004)); parts.append(box('shoe', (x, y, z + up * .022), (.046, .078, .040), g('steel'), .006))
    for q in (-.047, .047): parts.append(tube('fb', (x, y + q, z), (x, y + q, z + up * .015), .0085, g('brass'), 6))
for s in (-1, 1):
    for x, k in S['struts']:
        for lo, up in zip(ws_[1:], ws_[:-1]):
            xl, xu = s * min(x, lo['span'] / 2 - .45), s * x; A = lambda q: (xl, fr(lo, xl, q), skin(lo, xl, q, True) + .004); B = lambda q: (xu, fr(up, xu, q), skin(up, xu, q, False) - .004)
            pr = {'pair': [(.14, .14), (.68, .68)], 'thin': [(.14, .14), (.68, .68)], 'vee': [(.42, .14), (.46, .68)], 'enn': [(.14, .12), (.66, .60), (.66, .14)], 'single': [(.42, .42)]}[k]; pit = (Vector(A(pr[0][0])), Vector(B(pr[0][1])))
            for a, b in pr: B_ = B(b); parts.append(strut('st', A(a), B_, .26 if k == 'single' else .105 if k != 'thin' else .07, .038 if k != 'single' else .032, g('strut'))); foot(A(a), 1); foot(B_, -1)
    lo, up = ws_[-1], ws_[0]
    for q in (.18, .66):
        xb = s * .34; parts.append(strut('cab', (xb, fr(ws_[-1], 0, q) + (.25 if len(ws_) == 2 else .2), top_z(.3, .2) - .06), (s * S['cab'], fr(up, .6, q), wz(up, .5)), .078, .034, g('strut' if which in ('camel', 'se5a', 'spad', 'bristol') else 'steel')))
    if not S.get('nowire'):
        X = S['struts'][-1][0]
        for q in (.15, .67): wire((s * .4, fr(lo, .4, q), wz(lo, .4)), (s * X, fr(up, X, q), wz(up, X))); wire((s * .5, fr(up, .5, q), wz(up, .5)), (s * X, fr(lo, X, q), wz(lo, X))); 
        wire((s * X, fr(lo, X, .15), wz(lo, X)), (s * X, fr(up, X, .67), wz(up, X))); wire((s * X, fr(lo, X, .67), wz(lo, X)), (s * X, fr(up, X, .15), wz(up, X)))
        wire((s * .05, S['fus'][-1][0] + .5, .5), (s * .9, S['fus'][-1][0] + .55, .12))
    # undercarriage
    gz_ = S['gear']; ax = .78; gyy = .62 if S['rotary'] else .82
    def belly(x, y, up=.045): # point just inside the hull underside
        q = min(S['fus'], key=lambda q: abs(q[0] - y)); x = min(x, q[1] * .8); return (s * x, y, q[4] - q[3] * (1 - (x / q[1]) ** q[5]) ** (1 / q[5]) + up)
    parts += [strut('gf', belly(.33, gyy + .45), (s * (ax - .12), gyy, gz_), .085, .038, g('strut')), strut('gr', belly(.33, gyy - .45), (s * (ax - .12), gyy, gz_), .085, .038, g('strut'))]
    w = lathe('tyre', [(.27, -.035)] + [(.31 + .045 * math.cos(a), .048 * math.sin(a)) for a in [(-2.2 + k * 4.4 / 15) for k in range(16)]] + [(.27, .035)], g('rubber'), 56, 'X'); d = lathe('disc', [(.01, .075), (.09, .062), (.18, .045), (.27, .026), (.283, .012), (.283, -.012), (.27, -.026), (.18, -.045), (.09, -.062), (.01, -.075)], g('disc'), 56, 'X'); h = tube('hub', (-.09, 0, 0), (.09, 0, 0), .03, g('steel'), 20)
    for o in (w, d, h): xform(o, Matrix.Translation((s * ax, gyy, gz_))); parts.append(o)
    wire(belly(.27, gyy + .4, .01), (-s * (ax - .14), gyy, gz_))
parts.append(tube('axle', (-ax, gyy, gz_), (ax, gyy, gz_), .024, g('steel'), 14)); parts.append(strut('spread', (-ax + .13, gyy + .07, gz_ + .02), (ax - .13, gyy + .07, gz_ + .02), .05, .03, g('strut')))
for s in (-1, 1): # bungee cord springing, wheel nuts, valve stems
    for k in range(6): q = path_tube('bungee', [(0, .052 * math.cos(a), .044 * math.sin(a)) for a in [h * math.pi / 7 for h in range(15)]], .010, g('scarf'), 6); xform(q, Matrix.Translation((s * (ax - .155 + k * .017), gyy, gz_ + .012))); parts.append(q)
    parts.append(tube('nut', (s * (ax + .085), gyy, gz_), (s * (ax + .108), gyy, gz_), .022, g('steel'), 6)); parts.append(tube('valve', (s * (ax + .03), gyy, gz_ + .245), (s * (ax + .052), gyy, gz_ + .245), .007, g('brass'), 8))
# cooling louvres, filler caps, step, pitot
def side_x(y, z): q = min(S['fus'], key=lambda q: abs(q[0] - y)); h = q[2] if z > q[4] else q[3]; return q[1] * max(0, 1 - min(1, abs(z - q[4]) / h) ** q[5]) ** (1 / q[5])
if not S['rotary']:
    for s in (-1, 1):
        for k in range(8):
            y = .95 + k * .075; v = []
            for z in (-.10, -.05, 0, .05, .10): e = 1 - (abs(z) / .10) ** 4 * .85; X = side_x(y, z); v += [(s * (X - .004), y, z), (s * (X + .020 * e), y, z), (s * (X + .012 * e), y + .032, z), (s * (X - .004), y + .058, z)]
            parts.append(mesh('louv', v, [(a * 4 + b, a * 4 + b + 1, a * 4 + b + 5, a * 4 + b + 4) for a in range(4) for b in range(3)] + [(0, 1, 2, 3), (16, 17, 18, 19)], g('side')))
if not S.get('hump') and not S.get('cyl') and which != 'spad':
    for x_, y_ in ((.14, .12), (-.10, .62)): z = top_z(x_, y_); q = lathe('cap', [(.012, .030), (.030, .028), (.034, .018), (.034, -.005), (.044, -.006), (.044, -.014)], g('brass'), 24, 'Z'); xform(q, Matrix.Translation((x_, y_, z))); parts.append(q)
X = side_x(cy - .25, -.2); parts.append(path_tube('step', [(-X + .01, cy - .18, -.22), (-X - .06, cy - .18, -.24), (-X - .06, cy - .32, -.24), (-X + .01, cy - .32, -.22)], .010, g('steel'), 8))
q = pit[0].lerp(pit[1], .62) + Vector((0, .10 if S['struts'][-1][1] != 'single' else .16, 0)); parts += [box('clamp', (q[0], q[1] - .07, q[2]), (.055, .10, .03), g('steel'), .005), box('clamp', (q[0], q[1] - .07, q[2] - .07), (.055, .10, .02), g('steel'), .004), tube('pitot', (q[0], q[1] - .16, q[2]), (q[0], q[1] + .16, q[2]), .008, g('brass'), 8), tube('pitot2', (q[0] + .02, q[1] - .16, q[2]), (q[0] + .02, q[1] + .10, q[2]), .006, g('brass'), 8)]
# aileron horns and cables
for wi, w in enumerate(ws_):
    if w.get('ail'):
        for s in (-1, 1):
            xm = s * (w['ail'][0] + .35); y = fr(w, xm, .78); z = wz(w, xm); moving['aileron_' + ('R' if s > 0 else 'L') + ('2' if wi else '')].append((plate('horn', [(y - .05, z - .13), (y - .02, z - .135), (y + .035, z), (y - .02, z + .11), (y - .05, z + .105), (y - .06, z)], .009, g('steel'), 'YZ', xm, .003), None)); wire((xm, y - .03, z - .13), (xm, fr(ws_[-1], xm, .5), wz(ws_[-1], xm)) if w is not ws_[-1] else (xm, fr(w, xm, .42), z - .02), .005, False)
if S.get('axlewing'): parts.append(loft('aw', [(gyy + .22, .60, .012, .012, gz_, 6), (gyy + .1, .62, .05, .035, gz_, 6), (gyy - .1, .62, .035, .03, gz_, 6), (gyy - .32, .60, .008, .008, gz_, 6)], g('disc'), 48))

# ---- tail ----
yt = S['fus'][-1][0]; zt = S['fus'][-1][4]
T = { # stabiliser half outline (x,y rel.), elevator half outline, fin (y,z), rudder (y,z)
 'camel': ([(0, .95), (.5, .80), (1.05, .45), (1.22, .12), (0, .12)], [(.06, .10), (1.24, .10), (1.22, -.12), (.95, -.36), (.4, -.40), (.06, -.22)], [(.85, .05), (.45, .42), (.1, .62), (.02, .60), (.02, .05)], [(0, .70), (-.22, .72), (-.48, .52), (-.55, .2), (-.45, -.12), (-.2, -.26), (0, -.2)]),
 'se5': ([(0, 1.0), (.6, .95), (1.55, .55), (1.62, .12), (0, .12)], [(.06, .10), (1.64, .10), (1.62, -.1), (1.4, -.38), (.4, -.42), (.06, -.25)], [(.95, .05), (.5, .5), (.1, .78), (.02, .78), (.02, .05)], [(0, .82), (-.2, .84), (-.45, .7), (-.55, .3), (-.48, -.1), (-.25, -.42), (0, -.42)]),
 'spad': ([(0, 1.15), (.5, 1.0), (1.35, .3), (1.5, .12), (0, .12)], [(.06, .10), (1.52, .10), (1.5, -.12), (1.2, -.42), (.3, -.45), (.06, -.3)], [(1.05, .05), (.6, .4), (.15, .72), (.02, .75), (.02, .05)], [(0, .78), (-.15, .82), (-.45, .66), (-.62, .25), (-.52, -.1), (-.2, -.22), (0, -.2)]),
 'fokker': ([(0, .85), (.15, .82), (1.25, .10), (0, .10)], [(.06, .08), (1.35, .08), (1.42, .15), (1.36, -.16), (1.0, -.38), (.4, -.40), (.06, -.24)], [(.12, .02), (.06, .08), (.02, .08), (.02, .02)], [(.05, .05), (.12, .35), (.06, .62), (-.18, .76), (-.45, .68), (-.62, .4), (-.58, .1), (-.4, -.12), (-.05, -.16)]),
 'fokker7': ([(0, .95), (.2, .92), (1.4, .12), (0, .12)], [(.06, .10), (1.5, .10), (1.6, .2), (1.55, -.14), (1.1, -.40), (.4, -.42), (.06, -.26)], [(.75, .05), (.35, .34), (.08, .52), (.02, .52), (.02, .05)], [(0, .54), (.14, .62), (.1, .80), (-.12, .9), (-.42, .78), (-.56, .45), (-.52, .1), (-.35, -.14), (0, -.18)]),
 'albatros': ([(0, 1.25), (.5, 1.15), (1.15, .75), (1.5, .3), (1.52, .12), (0, .12)], [(.0, .10), (1.54, .10), (1.5, -.1), (1.1, -.36), (.5, -.46), (.0, -.46)], [(1.25, .05), (.8, .4), (.35, .72), (.02, .80), (.02, .05)], [(0, .82), (-.2, .80), (-.48, .58), (-.6, .25), (-.52, -.05), (-.2, -.3), (0, -.34)])}[S['tail']]
tc = {'bristol': ('4b4229', 'c9b88e'), 'camel': ('5a5130', 'cdbf98'), 'se5a': ('4f5434', 'd2c6a2'), 'spad': ('4d5b38', 'd9c78f'), 'dr1': ('a01812', '9a1a12'), 'albatros': ('1d2a55', '1d2a55'), 'd7': ('b99a1e', 'b99a1e')}[which]
tm = Mat('tail', tc[0], .6, var=.1); x = tm.xyz(); c2 = tm.n('ShaderNodeRGB'); c2.outputs[0].default_value = (*[srgb(q) for q in hexc(tc[1])], 1); tm.col = tm.mix(tm.math('GREATER_THAN', tm.normal_z()[2], -.3), c2.outputs[0], tm.col); sn = tm.math('ABSOLUTE', tm.math('SINE', tm.math('MULTIPLY', x[0], math.pi / .28))); tm.addheight(tm.math('MULTIPLY', tm.math('POWER', sn, .6), -.008)); tm.addheight(tm.math('MULTIPLY', tm.math('SMOOTH_MIN', sn, .16, .05), -.016)); tm.col = tm.mulv(tm.col, tm.map(sn, 0, .12, .86, 1)); M['tail'] = tm.done()
def rudder_mat():
    m = Mat('rud', tc[0], .6, var=0); x = m.xyz(); u = m.math('MULTIPLY_ADD', x[1], 1 / 1.6, -yt / 1.6 + .75); v = m.math('MULTIPLY_ADD', x[2], 1 / 1.6, .3); ry, rz = np.meshgrid((np.arange(768) + .5) / 768 * 1.6 - 1.2, (np.arange(768) + .5) / 768 * 1.6 - .48); rz = rz - zt
    im = np.ones((768, 768, 3), np.float32) * hexc(tc[0]); im *= (.93 + .14 * fbm(ry * 3, rz * 3, 4, 2))[..., None]
    if which in ('camel', 'se5a', 'spad', 'bristol'):
        cs = ('1f3568', 'e9e4d4', 'a8261d'); w = .20; im = over(im, edge(ry - .0), hexc(cs[0])); im = over(im, edge(ry + w), hexc(cs[1])); im = over(im, edge(ry + 2 * w - .02), hexc(cs[2]))
    else:
        if which == 'dr1': im = over(im, np.ones_like(ry), hexc('e8e2d2'))
        if which == 'd7': im = over(im, np.ones_like(ry), hexc('e4dfcf'))
        im = cross(im, ry, rz, -.24, .30, .25 if which != 'albatros' else .22, 'patee' if which != 'd7' else 'balken', .07)
    hh = every(rz, .17, .05); m.addheight(m.htex(himage('rudh', -.007 * np.sin(np.clip(hh / .085, 0, 1) * math.pi / 2) ** .7 + .0016 * np.clip((.016 - hh) / .003, 0, 1) + .002 * (fbm(ry * 8, rz * 8, 3, 6) - .5)), u, v)); im = im * (1 - .15 * ln(np.abs(hh - .017), .004))[..., None]
    m.col = m.tex(image('rudim', im), u, v); M['rud'] = m.done(); return m.m
rm = rudder_mat(); sta, ele, fin, rud = T; mir = lambda h: smooth_outline([(x, y) for x, y in h] + [(-x, y) for x, y in reversed(h) if x > .001], 1); at = lambda o, p: (xform(o, Matrix.Translation(p)), o)[1]
parts.append(at(plate('stab', mir(sta), .058, g('tail'), bevel=.028, seg=5), (0, yt, zt)))
for s in (-1, 1): moving.setdefault('elevator', []).append((at(plate('elev', smooth_outline([(s * x, y) for x, y in ele], 3), .044, g('tail'), bevel=.021, seg=4), (0, yt, zt)), (0, yt + .10, zt)))
parts.append(at(plate('fin', smooth_outline(fin, 2), .054, g('tail') if which not in ('dr1', 'd7') else rm, 'YZ', bevel=.026, seg=5), (0, yt, zt))); moving['rudder'] = [(at(plate('rudder', smooth_outline(rud, 3), .044, rm, 'YZ', bevel=.021, seg=4), (0, yt - .015, zt)), (0, yt, zt))]
for s in (-1, 1):
    for u in (-1, 1): moving['elevator'].append((plate('eh', [(yt + .03, zt), (yt + .10, zt), (yt + .075, zt + u * .13), (yt + .055, zt + u * .13)], .009, g('steel'), 'YZ', s * .30, .003), (0, yt + .10, zt))); wire((s * .30, yt + .07, zt + u * .125), (s * side_x(yt + 1.9, .05), yt + 1.9, .05 + u * .06), .005, False)
    moving['rudder'].append((bar('rh', (0, yt - .03, zt + .12), (s * .15, yt - .03, zt + .12), .03, .012, g('steel'), 10), (0, yt, zt))); wire((s * .145, yt - .03, zt + .12), (s * side_x(yt + 2.1, .12), yt + 2.1, .12), .005, False)
    for q in (.16, .42): parts.append(tube('hinge', (s * (q + .35), yt + .085, zt), (s * (q + .41), yt + .085, zt), .026, g('steel'), 12))
parts += [bar('skid', (0, yt + .35, zt - .1), (0, yt + .0, zt - .42), .05, .04, g('wood')), bar('sk2', (0, yt + .12, zt - .05), (0, yt + .05, zt - .36), .03, .03, g('steel'))]

# ---- assemble, bake, optimise, export ----
wires = [o for o in parts if o.name.startswith('wire')]; body = join(parts, 'body'); objs = [body]
for k, l in moving.items(): p = l[0][1]; o = join([q[0] for q in l], k); origin(o, p); objs.append(o)
for o in objs:
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.0004); bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=.0004); bm.to_mesh(o.data); bm.free()
mats = list(M.values()); wing_ids = [m for m in mats]
for o in objs[1:]:  # paint coordinates are world-space, moving parts have shifted origins
    pass
bpy.context.view_layer.update()
for o in objs[1:]:
    p = o.location.copy(); origin_ = p; o.data.transform(Matrix.Translation(p)); o.location = (0, 0, 0); o['pivot'] = p
def hinge_mat(k): x = hinge[k].normalized(); z = Vector((0, 0, 1)); y = z.cross(x).normalized(); return Matrix((x, y, x.cross(y))).transposed().to_4x4()
if os.environ.get('QUICK'): # shape check only: node materials, no bake or export. QUICK=pilot,guns,... picks views
    for o in objs[1:]:
        if o.name in hinge: p = Vector(o['pivot']); R_ = hinge_mat(o.name); o.data.transform(Matrix.Translation(p) @ R_ @ Matrix.Rotation(.25 if '_L' in o.name else -.25, 4, 'X') @ R_.inverted() @ Matrix.Translation(-p))
    ty = S.get('gunner', 0); VW = dict(nose=((0, .1, .35), 5.2, -48, 24), back=((0, -.7, .4), 3.6, 145, 30), pilot=((0, px + .05, pz + .03), 1.35, -48, 22), pilot2=((0, px, pz + .02), 1.35, 150, 28), belly=((0, .1, -.4), 4.6, -40, -28), belly2=((0, -.2, -.4), 3.6, 160, -20), ail=((-2.6, -.2, .3), 4.2, 160, 14), guns=((0, .7, .6), 3.0, -35, 25), muz=((0, 2.0, 0), 2.6, -30, 12), rkt=((-1.9, .3, -.5), 3.0, -35, -14), wingun=((-1.6, .4, -.2), 2.4, -40, 20), gunner=((0, ty, 1.0), 1.9, 140, 18), gunner2=((0, ty, 1.0), 1.9, -60, 25), whole=((0, -.8, 0), 11.5, -40, 20))
    for v_ in os.environ['QUICK'].split(','): preview(f'{which}_q_{v_}.png', *VW[v_], (960, 600))
    print('EXPORT quick', sum(tris(o) for o in objs), {o.name: tris(o) for o in objs}); sys.exit()
atlas = bake_atlas(objs, mats, which, 3072)
for o in objs[1:]:
    p = Vector(o['pivot']); del o['pivot']; origin(o, p)
    if o.name in hinge: R_ = hinge_mat(o.name); o.data.transform(R_.inverted()); o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = R_.to_quaternion()
    print('EXPORT node', o.name, 'game pivot', tuple(round(q, 3) for q in (p[0], p[2], -p[1])))
for o in objs: 
    if o is not body: o.parent = body
preview(which + '_a.png', (0, -.4, .1), 9.5, -38, 14); preview(which + '_d.png', (0, -.7, .4), 3.6, 145, 30)
nmap = save_normal(atlas, which + '_n.webp'); export(objs, which + '.glb')
lod = body.copy(); lod.data = body.data.copy(); bpy.context.collection.objects.link(lod); lods = [lod]
for o in objs[1:]:
    c = o.copy(); c.data = o.data.copy(); mb = o.matrix_basis.copy(); c.parent = None; bpy.context.collection.objects.link(c)
    if o.name.startswith('prop'): bpy.data.objects.remove(c)
    else: c.data.transform(mb); c.matrix_basis = Matrix.Identity(4); lods.append(c)
l = join(lods, 'lod'); mod(l, 'DECIMATE', ratio=min(1, 9000 / tris(l))); t_ = atlas.node_tree; t_.links.new(nmap.outputs[0], next(n for n in t_.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Normal']); export([l], which + '_lod.glb', 60)
