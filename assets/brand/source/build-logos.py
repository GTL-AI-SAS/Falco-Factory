"""Builds every Samy Studio, Falco and Fox logo file from one set of paths.

Run from the repository root: python3 assets/brand/source/build-logos.py
Needs: fonttools, brotli, pillow and rsvg-convert. The wordmarks are outlines, so no font is needed to display them.
"""
import io, pathlib, subprocess
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[3]
BRAND = ROOT / 'assets/brand'
UI = ROOT / 'ui/assets'
BLACK, WHITE, MINT, BLUE, ORANGE = '#090B0F', '#F3F4F6', '#68E2C3', '#5BB0FF', '#FF9544'

SAMY_FALCON = 'M177 145L91 121C67 113 54 98 56 77C59 49 88 31 124 31C168 31 200 52 213 99C203 85 190 79 174 82L146 89C160 84 168 78 172 70C158 62 142 59 127 61C107 63 96 71 96 82C96 90 104 95 116 98L150 107C166 112 175 126 177 145ZM162 47C170 50 177 55 183 62C174 61 166 57 162 47Z'
SAMY_FOX = 'M90 128L163 148.4C187 155 201 166 200 185C199 210 168 226 132 226C104 226 86 218 72 208C58 208 46 204 30 195C46 185 57 177 64 167C68 155 69 144 67 129C79 137 87 148 91 161C97 158 103 156.500 111 157C111.500 166 111 174 107 181C103 187 97 190 89 192C102 196 114 197 128 195C149 193 161 186 161 177C161 169 153 164 141 161L123 156.300C109 152 98 142 90 128ZM70 186L88 176C87 183 81 187 70 186Z'
FALCO_HEAD = 'M54 86H120C134 86 142 96 154 103C169 111 181 119 190 136C179 129 166 127 152 132L82 157L106 135L139 123C147 120 154 115 158 110L145 106L127 109C100 110 72 104 54 86Z M81 160L154 134L101 188L68 198Z'
FOX_HEAD = 'M50 154C68 142 84 131 101 124C107 113 111 99 113 66C127 77 138 89 146 104C153 95 162 88 174 83C174 98 177 111 185 125C193 139 197 152 197 170C188 152 172 141 153 140C137 139 123 145 109 152C90 161 69 162 50 154ZM112 134L138 122C135 131 127 136 112 134Z M76 169C97 170 112 165 126 158C145 148 163 149 178 161L186 188L164 180L160 204L142 188L124 194C112 186 94 180 76 169Z'
RING = 'M78 36A100 100 0 1 0 178 36'

def path(d, fill): return f'<path fill="{fill}" fill-rule="evenodd" d="{d}"/>'
def samy(top=WHITE, bottom=MINT): return path(SAMY_FALCON, top) + path(SAMY_FOX, bottom)
def ringed(head, ring, fill=WHITE): return f'<path fill="none" stroke="{ring}" stroke-width="17" d="{RING}"/>' + path(head, fill)
MARKS = {
    'samy': (samy, lambda c: samy(c, c), MINT, 'SAMY'),
    'falco': (lambda ink=WHITE: ringed(FALCO_HEAD, BLUE, ink), lambda c: ringed(FALCO_HEAD, c, c), BLUE, 'FALCO'),
    'fox': (lambda ink=WHITE: ringed(FOX_HEAD, ORANGE, ink), lambda c: ringed(FOX_HEAD, c, c), ORANGE, 'FOX'),
}
ACCENT_LETTER = {'SAMY': 3, 'FALCO': 3, 'FOX': 2}

_fonts = {}
def font(weight):
    if weight not in _fonts:
        base = TTFont(ROOT / 'ui/inter.woff2')
        axes = {axis.axisTag: axis.defaultValue for axis in base['fvar'].axes}
        axes['wght'] = weight
        if 'opsz' in axes: axes['opsz'] = max(a.maxValue for a in base['fvar'].axes if a.axisTag == 'opsz')
        _fonts[weight] = instantiateVariableFont(base, axes)
    return _fonts[weight]

def text(value, x, baseline, cap, ink, weight=800, tracking=-0.02, accent=None, accent_ink=None):
    """Outlined text with the given cap height. Returns (svg, right edge)."""
    face = font(weight); glyphs = face.getGlyphSet(); cmap = face.getBestCmap()
    scale = cap / face['OS/2'].sCapHeight; em = face['head'].unitsPerEm; out = []
    for index, char in enumerate(value):
        name = cmap[ord(char)]; pen = SVGPathPen(glyphs, ntos=lambda n: f'{n:.2f}'.rstrip('0').rstrip('.'))
        glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, x, baseline)))
        out.append(f'<path fill="{accent_ink if index == accent else ink}" d="{pen.getCommands()}"/>')
        x += (glyphs[name].width + tracking * em) * scale
    return ''.join(out), x - tracking * em * scale

def svg(width, height, body, title, background=''):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width:g} {height:g}" role="img" aria-label="{title}"><title>{title}</title>{background}{body}</svg>\n'

def horizontal(key, ink=WHITE, top=None):
    mark, _, accent, name = MARKS[key]
    body = mark(ink)
    word, right = text(name, 262, 156 if key == 'samy' else 180, 96 if key == 'samy' else 100, ink, accent=ACCENT_LETTER[name], accent_ink=accent)
    if key == 'samy':
        sub, sub_right = text('STUDIO', 265, 207, 27, ink, weight=600, tracking=0.0)
        tracking = (right - 265 - (sub_right - 265)) / 5 / 27 * font(600)['OS/2'].sCapHeight / font(600)['head'].unitsPerEm
        sub, _ = text('STUDIO', 265, 207, 27, ink, weight=600, tracking=tracking)
        word += sub
    return svg(right + 14, 256, body + word, f'{name.title()} Studio' if key == 'samy' else name.title())

def app_icon(key, background=BLACK):
    mark = MARKS[key][0]
    return svg(256, 256, f'<g transform="translate(128 128) scale({.98 if key == "samy" else .9}) translate({-121 if key == "samy" else -128} {-128.5 if key == "samy" else -135})">{mark()}</g>',
               f'{key.title()} icon', f'<rect width="256" height="256" rx="58" fill="{background}"/>')

def png(source, width, background=None):
    data = subprocess.run(['rsvg-convert', '-w', str(width), *(['-b', background] if background else [])], input=source.encode(), capture_output=True, check=True).stdout
    return Image.open(io.BytesIO(data)).convert('RGBA')

def save(target, content):
    target.parent.mkdir(parents=True, exist_ok=True)
    content.save(target) if isinstance(content, Image.Image) else target.write_text(content, encoding='utf8')

def ico(target, source, sizes):
    images = [png(source, size) for size in sizes]
    images[-1].save(target, format='ICO', sizes=[(size, size) for size in sizes], append_images=images[:-1])

if __name__ == '__main__':
    for key, (mark, mono, _, name) in MARKS.items():
        title = f'{name.title()} emblem'
        folder = BRAND / key
        save(folder / f'{key}-emblem.svg', svg(256, 256, mark(), title))
        save(folder / f'{key}-emblem-light.svg', svg(256, 256, mark(BLACK), title))
        save(folder / f'{key}-emblem-white.svg', svg(256, 256, mono(WHITE), title))
        save(folder / f'{key}-emblem-black.svg', svg(256, 256, mono(BLACK), title))
        save(folder / f'{key}-logo-dark.svg', horizontal(key))
        save(folder / f'{key}-logo-light.svg', horizontal(key, BLACK))
        save(folder / f'{key}-app-icon.svg', app_icon(key))
        save(folder / f'{key}-emblem-1024.png', png(svg(256, 256, mark(), title), 1024))
        save(folder / f'{key}-logo-dark.png', png(horizontal(key), 1600))
        save(folder / f'{key}-app-icon-1024.png', png(app_icon(key), 1024))
        save(UI / f'{key}-emblem.svg', svg(256, 256, mark(), title))
        save(UI / f'{key}-app-icon.svg', app_icon(key))
    save(UI / 'samy-logo.svg', horizontal('samy'))
    save(UI / 'apple-touch-icon.png', png(app_icon('samy').replace('rx="58"', 'rx="0"'), 180))
    save(UI / 'favicon-32.png', png(app_icon('samy'), 32))
    ico(UI / 'favicon.ico', app_icon('samy'), [16, 32, 48])
    ico(UI / 'samy-studio.ico', app_icon('samy'), [16, 24, 32, 48, 64, 128, 256])
