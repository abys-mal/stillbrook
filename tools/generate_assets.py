"""Render the Stillbrook landscape and local-only validation fixtures."""
from array import array
from io import BytesIO
from math import exp, pi, sin
from pathlib import Path
from random import Random
import wave

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / 'public'
ICONS = PUBLIC / 'icons'
ICONS.mkdir(parents=True, exist_ok=True)
SAMPLES = PUBLIC / 'samples'
SAMPLES.mkdir(parents=True, exist_ok=True)


def curve(start, *sections):
    result = [start]
    for first, second, end in sections:
        x, y = result[-1]
        for step in range(1, 31):
            t = step / 30
            s = 1 - t
            result.append((
                s**3*x + 3*s*s*t*first[0] + 3*s*t*t*second[0] + t**3*end[0],
                s**3*y + 3*s*s*t*first[1] + 3*s*t*t*second[1] + t**3*end[1],
            ))
    return result


def landscape():
    """A hand-composed, stippled woodcut study of a river bend."""
    size = (960, 560)
    art = Image.new('RGBA', size)
    draw = ImageDraw.Draw(art)
    back = curve((18, 291), ((185, 335), (244, 187), (378, 225)),
                 ((486, 255), (539, 178), (659, 217)), ((765, 272), (807, 233), (960, 205)))
    front = curve((0, 397), ((152, 382), (194, 292), (309, 319)),
                  ((399, 356), (495, 297), (575, 305)), ((678, 316), (852, 412), (960, 320)))
    bank = curve((0, 460), ((142, 462), (231, 421), (342, 418)),
                 ((495, 437), (604, 359), (714, 376)), ((806, 391), (900, 435), (960, 420)))
    draw.ellipse((570, 72, 702, 204), fill=(228, 215, 165, 135))
    draw.polygon(back + [(960, 560), (0, 560)], fill=(163, 186, 159, 89))
    draw.polygon(front + [(960, 560), (0, 560)], fill=(47, 89, 72, 220))
    draw.polygon(bank + [(960, 560), (0, 560)], fill=(33, 65, 53, 250))
    for points in (back, front, bank):
        draw.line(points, fill=(209, 222, 182, 108), width=2)
    for i in range(11):
        y = i * 11
        points = curve((145 - i*9, 549+y), ((499, 409+y), (814, 488+y), (849, 437+y)),
                       ((888, 396+y), (742, 391+y), (602, 389+y)))
        draw.line(points, fill=(175, 211, 182, max(20, 137-i*10)), width=2)
    rng = Random(23)
    for _ in range(15000):
        x, y = rng.randrange(size[0]), rng.randrange(size[1])
        if art.getpixel((x, y))[3] > 80:
            shade = 252 if rng.random() > .48 else 28
            old = art.getpixel((x, y))
            art.putpixel((x, y), tuple(round(c*.91 + shade*.09) for c in old[:3]) + (old[3],))
    art.save(ICONS / 'river-study.png', optimize=True)


def audio_sample():
    rate = 16000
    signal = array('h')
    for index in range(rate * 3):
        t = index / rate
        value = 0.0
        for frequency, start in [(293.66, 0), (440, .39), (587.33, .79)]:
            elapsed = t - start
            if elapsed > 0:
                value += sin(2*pi*frequency*elapsed) * min(elapsed*40, 1) * exp(-elapsed*2.5)
        signal.append(round(value * 3100 * min((3-t)*6, 1)))
    with wave.open(str(SAMPLES / 'three-tones.wav'), 'wb') as local:
        local.setparams((1, 2, rate, 0, 'NONE', 'not compressed'))
        local.writeframes(signal.tobytes())


def pdf_sample():
    page = b'BT /F1 24 Tf 32 98 Td (Stillbrook) Tj /F1 12 Tf 0 -29 Td (Offline PDF rendering sample) Tj ET'
    objects = [
        b'<< /Type /Catalog /Pages 2 0 R >>',
        b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 160] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        b'<< /Length %d >>\nstream\n' % len(page) + page + b'\nendstream',
    ]
    pdf = BytesIO()
    pdf.write(b'%PDF-1.4\n')
    offsets = [0]
    for index, item in enumerate(objects, start=1):
        offsets.append(pdf.tell())
        pdf.write(b'%d 0 obj\n' % index + item + b'\nendobj\n')
    start = pdf.tell()
    pdf.write(b'xref\n0 6\n0000000000 65535 f \n')
    for offset in offsets[1:]:
        pdf.write(b'%010d 00000 n \n' % offset)
    pdf.write(b'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % start)
    (SAMPLES / 'document.pdf').write_bytes(pdf.getvalue())


landscape()
audio_sample()
pdf_sample()
