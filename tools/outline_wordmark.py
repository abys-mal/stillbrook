"""Make editable logo lockups from the stream symbol and the existing OFL Lora outlines."""
from pathlib import Path
import re

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[1]
icons = root / 'public' / 'icons'
symbol = (icons / 'stillbrook-symbol.svg').read_text(encoding='utf-8')
glyph = re.search(r'<g .*?</g>', symbol, re.S).group()
font = TTFont(root / 'public' / 'creator' / 'fonts' / 'serif.ttf')
names = font.getBestCmap()
source = font.getGlyphSet()
positions = []
x = 0
for letter in 'Stillbrook':
    char = source[names[ord(letter)]]
    pen = SVGPathPen(source)
    char.draw(pen)
    positions.append(f'<path transform="translate({x} 0)" d="{pen.getCommands()}"/>')
    x += char.width - 17
marks = ''.join(positions)
units = font['head'].unitsPerEm
scale = 36 / units
width = round(75 + x * scale + 5)
for variant, color in [('light', '#284c3f'), ('dark', '#fbf4df'), ('mono', '#191b19')]:
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} 64">
  <title>Stillbrook</title>
  {glyph.replace('#284c3f', color)}
  <g fill="{color}" transform="translate(73 45) scale({scale:.6f} {-scale:.6f})">{marks}</g>
</svg>
'''
    (icons / f'stillbrook-wordmark-{variant}.svg').write_text(svg, encoding='utf-8')

