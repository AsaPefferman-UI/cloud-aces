"""Builds public/sounds/gun_*.wav from CC0 recordings.   python tools/guns.py <folder for the source recordings>
Missing recordings are downloaded from archive.org (sources in public/sounds/CREDITS.md). Needs numpy and scipy.
Each output file is a row of equally long takes. Every take is a crisp shot from a modern recording with the body of a period one under it."""
import json, os, sys, urllib.parse, urllib.request
from math import gcd
import numpy as np
from scipy import signal as sg
from scipy.io import wavfile
SR = 44100
SRC, OUT = sys.argv[1], os.path.join(os.path.dirname(__file__), '..', 'public', 'sounds')
FFL = 'the-free-firearm-sound-effects-library-by-still-north-media/Prepared SFX Library.zip'
FILES = {  # short name: (archive.org item, path in it)
    'ppsh': (FFL, 'Prepared SFX Library/PPSh/P_34P.wav'), 'ak': (FFL, 'Prepared SFX Library/AK-47/C_28P.wav'), 'akauto': (FFL, 'Prepared SFX Library/AK-47/C_27P.wav'),
    'springfield': (FFL, 'Prepared SFX Library/1917/B_24P.wav'), 'mosin': (FFL, 'Prepared SFX Library/Mosin/M_21P.wav'), 'tikka': (FFL, 'Prepared SFX Library/Tikka/W_29P.wav'), 'sks': (FFL, 'Prepared SFX Library/SKS/U_14P.wav'),
    'bursts': ('Red_Library_Guns_Machine', 'R12-18-Machine Gun Bursts.wav'), 'bar': ('SSE_Library_GUNS', 'RIFLE/GUNRif_Browning automatic rifle_CS_USC.wav'),
    'browning50': ('SSE_Library_GUNS', 'AUTOMATIC/GUNAuto_50 cal Browning machine gun_CS_USC.wav'), 'at37': ('SSE_Library_GUNS', 'ARTILLERY/GUNArtl_squad firing 37mm anti tank guns_CS_USC.wav'),
}
def source(name):
    item, path = FILES[name]; f = os.path.join(SRC, name + '.wav')
    if not os.path.exists(f):
        root, _, z = item.partition('/'); url = f'https://archive.org/download/{root}/' + (urllib.parse.quote(z) + '/' + urllib.parse.quote(path, safe='') if z else urllib.parse.quote(path))
        with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=120) as r: open(f, 'wb').write(r.read())
    sr, x = wavfile.read(f); x = x.astype(float) / (np.iinfo(x.dtype).max if x.dtype.kind == 'i' else 1)
    if x.ndim > 1: x = x[:, np.argmax((x ** 2).sum(0))]
    if sr != SR: g = gcd(sr, SR); x = sg.resample_poly(x, SR // g, sr // g)
    return sg.sosfiltfilt(sg.butter(2, 38, 'hp', fs=SR, output='sos'), x)
def cracks(x, gap):
    """start of every separate shot in a clean recording"""
    m, out, i = np.abs(x).max(), [], 0
    hot = np.flatnonzero(np.abs(x) > .3 * m)
    for h in hot:
        if not out or h - out[-1] > gap * SR: out.append(h)
    return [max(0, h - int(.0012 * SR)) for h in out]
def booms(x, after, gap=.45):
    """where a smeared period recording jumps from quiet to loud, skipping the spoken slate"""
    n = SR // 200; e = np.sqrt((x[:len(x) // n * n].reshape(-1, n) ** 2).mean(1)); m, out = np.percentile(e, 98), []
    for i in range(16, len(e) - 10):
        if i / 200 > after and e[i + 1:i + 9].mean() > .45 * m and e[i + 1:i + 9].mean() > 2.6 * e[i - 12:i - 1].mean() and (not out or i / 200 - out[-1] > gap): out.append(i / 200)
    return [int(t * SR) for t in out]
def pitch(x, semis): return sg.resample(x, int(len(x) * 2 ** (-semis / 12)))
def band(x, lo=None, hi=None):
    if lo: x = sg.sosfilt(sg.butter(2, lo, 'hp', fs=SR, output='sos'), x)
    if hi: x = sg.sosfilt(sg.butter(2, hi, 'lp', fs=SR, output='sos'), x)
    return x
def cut(x, at, dur, semis=0):
    n = int(dur * SR); raw = x[at:at + int(n * 2 ** (semis / 12)) + 8]; y = pitch(raw, semis)[:n]; return np.pad(y, (0, n - len(y)))
def even(x, ms=25):
    n = int(ms * SR / 1000); return x / (np.sqrt(np.convolve(x ** 2, np.ones(n) / n, 'valid').max()) + 1e-9)
def decay(n, hold, tau): t = np.arange(n) / SR; return np.where(t < hold, 1, np.exp(-(t - hold) / tau))
def finish(x, drive, fade):
    """squeeze the needle-thin crack so the rest of the shot can be heard, as a period microphone would"""
    x = even(x); hit = x * np.exp(-np.arange(len(x)) / SR / .004); x = np.tanh(x * drive) + .5 * np.tanh(hit * .5); n = int(fade * SR); x[-n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** 2; k = int(.0004 * SR); x[:k] *= np.linspace(0, 1, k); return x / np.abs(x).max() * .92
def build():
    X = {k: source(k) for k in FILES}; C = {k: cracks(X[k], .035 if k == 'ppsh' else .07) for k in ('ppsh', 'ak', 'akauto', 'springfield', 'mosin', 'tikka', 'sks')}
    B = {'bursts': booms(X['bursts'], .2), 'bar': booms(X['bar'], .0, .3), 'browning50': booms(X['browning50'], 2.0), 'at37': booms(X['at37'], 3.2)}
    print({k: len(v) for k, v in {**C, **B}.items()}, {k: [round(i / SR, 2) for i in v[:8]] for k, v in B.items()})
    def auto(name, i, dur, own, semis=0):
        """shot i of a burst; once the next shot would start, cross into the ring-out of the last one"""
        a, z, n, m = cut(X[name], C[name][i], dur, semis), cut(X[name], C[name][-1], dur, semis), int(dur * SR), int(own * SR); w = np.clip((np.arange(n) - m) / (.008 * SR) + 1, 0, 1); return a * (1 - w) + z * w
    def shot(name, i, dur, semis=0): return cut(X[name], C[name][i % len(C[name])], dur, semis)
    def body(name, i, dur, semis=0): return cut(X[name], B[name][i % len(B[name])], dur, semis)
    def mix(dur, crack, under, share, hold, tau): n = int(dur * SR); return even(crack) + share * even(under) * decay(n, hold, tau)
    G = {}
    # twin light guns: a full-auto burst cut into its shots, with a little of a period machine gun behind
    G['light'] = [finish(band(mix(.24, auto('ppsh', 2 + i, .24, .042, 1), body('bursts', i, .24, 2), .22, .01, .03), 160), .8, .08) for i in range(8)]
    # four guns: fuller, from an automatic rifle on full auto
    G['quad'] = [finish(mix(.26, auto('akauto', 1 + i, .26, .085, -1), body('bar', i, .26), .4, .015, .035), .8, .08) for i in range(8)]
    # Vickers and Lewis fired full-power rifle rounds, so these are rifles of that class over a real machine gun
    G['mixed'] = [finish(mix(.34, shot(k, i, .34, s), body('bursts', i + 1, .34, -2), .45, .02, .05), .8, .12) for i, (k, s) in enumerate([('springfield', 0), ('mosin', 0), ('tikka', -.5), ('mosin', -.6), ('springfield', -.7), ('mosin', .5)])]
    # heavy gun: a .50 calibre Browning, sharpened with a rifle crack
    G['heavy'] = [finish(mix(.75, shot(k, i, .75, -4), body('browning50', i, .75, -1), .8, .03, .12), .65, .3) for i, k in enumerate(['mosin', 'springfield', 'mosin', 'tikka'])]
    G['turret'] = [finish(band(mix(.26, shot('sks', i, .26, 1), body('bar', i + 1, .26, 1), .3, .01, .035), 220, 7000), .8, .1) for i in range(5)]
    # 20 mm: a real 37 mm gun kept short under a rifle, both pitched down
    G['auto'] = [finish(mix(.7, shot(k, i, .7, -7 - i % 2), body('at37', i, .7, 0), .75, .02, .1), .6, .3) for i, k in enumerate(['mosin', 'springfield', 'mosin', 'tikka', 'mosin', 'springfield'])]
    # 37 mm: the real thing, pitched down
    G['cannon'] = [finish(mix(2.2, shot(k, i, 2.2, -10), body('at37', b, 2.2, s), 1, .12, .42), .6, .9) for i, (k, b, s) in enumerate([('mosin', 0, -4), ('springfield', 2, -4.5), ('mosin', 2, -3.4)])]
    man = {}
    for k, takes in G.items():
        x = np.concatenate(takes); wavfile.write(os.path.join(OUT, f'gun_{k}.wav'), SR, (x * 32767).astype(np.int16)); man[f'gun_{k}'] = {'takes': len(takes), 'dur': round(len(takes[0]) / SR, 5)}
        t = takes[0]; e = np.cumsum(t ** 2) / (t ** 2).sum(); P = np.abs(np.fft.rfft(t)) ** 2; F = np.fft.rfftfreq(len(t), 1 / SR); print(f'{k:7} {len(takes)} takes, 90% energy {np.searchsorted(e, .9) / SR * 1000:4.0f} ms, centroid {(P * F).sum() / P.sum():5.0f} Hz, 95% below {F[np.searchsorted(np.cumsum(P) / P.sum(), .95)]:5.0f} Hz, rms50 {np.sqrt((t[:2205] ** 2).mean()):.2f}')
    json.dump(man, open(os.path.join(os.path.dirname(__file__), '..', 'src', 'audio', 'guns.json'), 'w'), indent=1)
if __name__ == '__main__': build()
