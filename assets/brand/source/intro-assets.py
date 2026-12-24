"""Prepares distance fields and particle targets for intro.c. Usage: intro-assets.py <output folder>"""
import importlib.util, pathlib, sys
import cv2, numpy as np
here = pathlib.Path(__file__).parent
spec = importlib.util.spec_from_file_location('logos', here / 'build-logos.py'); L = importlib.util.module_from_spec(spec); spec.loader.exec_module(L)
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(7)

def field(name, body, width, height, size):
    """Signed distance in units of the source drawing, positive inside."""
    big = np.asarray(L.png(L.svg(width, height, body, name), size * 4))[..., 3]
    inside = big > 127
    d = cv2.distanceTransform(inside.astype(np.uint8), cv2.DIST_L2, 5) - cv2.distanceTransform((~inside).astype(np.uint8), cv2.DIST_L2, 5)
    d = cv2.resize(d.astype(np.float32), (size, round(size * height / width)), interpolation=cv2.INTER_AREA) * (width / (size * 4))
    d.tofile(out / f'{name}.sdf'); print(name, d.shape)
    return inside, width / (size * 4)

def points(name, parts, count, cx, cy, scale):
    """Random points inside each part as x, y (y up), part index."""
    rows = []
    for index, (inside, unit, share) in enumerate(parts):
        ys, xs = np.nonzero(inside); pick = rng.integers(0, len(xs), int(count * share))
        rows.append(np.stack([((xs[pick] + rng.random(len(pick))) * unit - cx) * scale, (cy - (ys[pick] + rng.random(len(pick))) * unit) * scale, np.full(len(pick), index)], 1))
    data = np.concatenate(rows).astype(np.float32); rng.shuffle(data); data[:count].tofile(out / f'{name}.pts'); print(name, data[:count].shape)

W = L.WHITE
ring = f'<path fill="none" stroke="{W}" stroke-width="17" d="{L.RING}"/>'
st, sf = field('samy_top', L.path(L.SAMY_FALCON, W), 256, 256, 1024), field('samy_bottom', L.path(L.SAMY_FOX, W), 256, 256, 1024)
rg = field('ring', ring, 256, 256, 1024)
fa, fo = field('falco', L.path(L.FALCO_HEAD, W), 256, 256, 1024), field('fox', L.path(L.FOX_HEAD, W), 256, 256, 1024)
N = 90000
points('falco', [(*rg, .45), (*fa, .56)], N, 128, 135, 1 / 256)
points('fox', [(*rg, .45), (*fo, .56)], N, 128, 135, 1 / 256)
points('top', [(*st, 1.0)], N, 121, 128.5, 1 / 256)
points('bottom', [(*sf, 1.0)], N, 121, 128.5, 1 / 256)
x = 60
for index, char in enumerate('SAMY'):
    glyph, right = L.text(char, x, 200, 150, W); field(f'letter{index}', glyph, 800, 260, 1600)
    x = right + (-0.02 * 150 / .727)
print('word right', x)
probe, right = L.text('STUDIO', 0, 200, 34, W, weight=600, tracking=0)
studio, right2 = L.text('STUDIO', 62, 60, 34, W, weight=600, tracking=(x - 68 - right) / 5 / (34 / .727))
field('studio', studio, 800, 90, 1600); print(right2)
