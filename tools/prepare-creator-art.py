"""Produce the checked-in gallery from curated originals and deterministic textures.

For rebuilding only. The application and its production build use the checked-in pack.
Put the selected source files in .cache/creator. The manifest records their source URLs.
Pass the paths of the two original generated compositions on the command line.
"""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.cache' / 'creator'
PACK = ROOT / 'public' / 'creator'
ARCHIVE = 'https://www.nps.gov/features/yell/slidefile/'
SOURCES = {
    'fall': ARCHIVE + 'scenics/fallcolor/',
    'mountain': ARCHIVE + 'scenics/mvnorthwest/',
    'sylvan': ARCHIVE + 'scenics/mvsoutheast/',
    'snow': ARCHIVE + 'scenics/winterscenes/',
    'weather': ARCHIVE + 'celestialatmospheric/Weather/',
    'sun': ARCHIVE + 'celestialatmospheric/Sunrises%20&%20Sunsets/',
    'river': ARCHIVE + 'water/creeksstreamsrivers/madisonrd/',
    'lake': ARCHIVE + 'water/lakesponds/yelllake/',
    'falls': ARCHIVE + 'water/falls/yellrdbelowlake/',
}

# Asset titles are editorial labels. The source page preserves the archive's titles and credits.
PHOTOS = [
    ('03510', 'still-water', 'Still water', '静水', 'lakes', 'lake'),
    ('03513', 'open-lake', 'Across the lake', '湖光远眺', 'lakes', 'lake'),
    ('07217', 'sage-bank', 'Sagebrush bank', '蒿草湖畔', 'lakes', 'mountain'),
    ('07210', 'electric-peak', 'Electric Peak', '电峰', 'mountains', 'mountain'),
    ('07512', 'blue-ridges', 'Blue ridges', '苍蓝山脊', 'mountains', 'sylvan'),
    ('07214', 'antler-peak', 'Snow on Antler Peak', '鹿角峰雪景', 'mountains', 'mountain'),
    ('06931', 'aspen-path', 'Aspen light', '白杨微光', 'forests', 'fall'),
    ('06938', 'quiet-wood', 'Quiet woodland', '幽静林间', 'forests', 'fall'),
    ('07993', 'winter-grove', 'Winter grove', '冬日林地', 'forests', 'snow'),
    ('06934', 'amber-bank', 'Amber riverbank', '金色河岸', 'rivers', 'fall'),
    ('04058', 'firehole', 'Firehole River', '火洞河', 'rivers', 'river'),
    ('03733', 'osprey-falls', 'Osprey Falls', '鱼鹰瀑布', 'rivers', 'falls'),
    ('13428', 'first-light', 'First light', '晨曦', 'sunsets', 'sun'),
    ('06486', 'ember-sky', 'Hayden Valley sunset', '海登谷晚霞', 'sunsets', 'sun'),
    ('13439', 'violet-channel', 'Violet dusk', '紫色暮光', 'sunsets', 'sun'),
    ('09208', 'slow-clouds', 'Clouds over Pelican Creek', '鹈鹕溪上的云', 'clouds', 'weather'),
    ('02587', 'gold-clouds', 'Golden cloudbank', '金色云层', 'clouds', 'weather'),
    ('02605', 'summer-shower', 'Summer shower', '夏日阵雨', 'clouds', 'weather'),
]
TEXTURES = [
    ('vellum', 'Warm vellum', '暖色纸纹', '#f3ebd6', '#bea184', 'paper'),
    ('linen', 'Sage linen', '鼠尾草色亚麻', '#e9ebda', '#8aab96', 'linen'),
    ('ink', 'Evergreen ink', '常绿墨色', '#334d46', '#152821', 'paper'),
    ('evening', 'Twilight wash', '暮色晕染', '#574962', '#17262b', 'wash'),
    ('mist', 'Morning mist', '薄雾清晨', '#f6f5ea', '#b4c9b8', 'wash'),
    ('sand', 'Sandstone', '砂岩纹理', '#eedbc9', '#bd967d', 'paper'),
    ('tide', 'Tidal silk', '潮汐丝纹', '#b6cacc', '#385c67', 'wash'),
    ('fern', 'Soft fern', '柔和蕨绿', '#c6d3b4', '#6e8a70', 'linen'),
    ('rose', 'Pressed rose', '干玫瑰色', '#ead4cf', '#b68283', 'paper'),
    ('night', 'Blue hour', '蓝调时刻', '#556a78', '#152e44', 'wash'),
]


def rgb(hex_color):
    return np.array(list(bytes.fromhex(hex_color[1:])), dtype=np.float32)


def textured(start, end, style, seed):
    w, h = 1600, 1120
    y, x = np.ogrid[:h, :w]
    y, x = y / h, x / w
    rng = np.random.default_rng(seed)
    field = .55 * x + .45 * y
    if style == 'wash':
        field = .56 * field + .17 * np.sin((x * 1.55 + y * .82 + .19 * np.cos(y * 5)) * np.pi) + .13
    else:
        field = .60 * field + .11 * ((x - .45) ** 2 + (y - .42) ** 2)
    grain = rng.normal(0, 1.18 if style == 'wash' else 2.42, (h, w))
    if style == 'linen':
        grain += 1.35 * np.sin(x * w * np.pi * .43) + 1.9 * np.sin(y * h * np.pi * .39)
    colors = rgb(start) + np.clip(field, 0, 1)[..., None] * (rgb(end) - rgb(start))
    return Image.fromarray(np.uint8(np.clip(colors + grain[..., None], 0, 255)))


def package(rows, picture, art_id, title, zh, group, credit, license_name, **provenance):
    image = ImageOps.exif_transpose(picture).convert('RGB')
    image.thumbnail((2048, 2048), Image.Resampling.LANCZOS)
    image_path = PACK / 'backgrounds' / (art_id + '.webp')
    thumb_path = PACK / 'thumbs' / (art_id + '.webp')
    image.save(image_path, quality=85, method=6)
    ImageOps.fit(image, (320, 200), Image.Resampling.LANCZOS).save(thumb_path, quality=79, method=6)
    rows.append({
        'id': art_id, 'title': title, 'zh': zh, 'group': group,
        'image': '/creator/' + image_path.relative_to(PACK).as_posix(),
        'thumb': '/creator/' + thumb_path.relative_to(PACK).as_posix(),
        'width': image.width, 'height': image.height, 'credit': credit, 'license': license_name,
        'sha256': hashlib.sha256(image_path.read_bytes()).hexdigest(), **provenance,
    })


def photograph(rows, filename, art_id, title, zh, group, credit, source, original):
    with Image.open(CACHE / filename) as image:
        package(rows, image, art_id, title, zh, group, credit, 'Public domain',
                kind='photograph', source=source, original=original)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dune_cross', type=Path)
    parser.add_argument('leaf_light', type=Path)
    args = parser.parse_args()
    for target in ('backgrounds', 'thumbs'):
        (PACK / target).mkdir(parents=True, exist_ok=True)
    credits = {'07993': 'JW Stockert', '02587': 'J Good', '02605': 'E Bovy', '09208': 'R Lake',
               '13428': 'Ed Austin and Herb Jones', '13439': 'Ed Austin and Herb Jones',
               '04058': 'Rosalie LaRue', '03510': '', '03513': '', '03733': ''}
    rows = []
    for archive_id, art_id, title, zh, group, archive in PHOTOS:
        base = SOURCES[archive]
        photograph(rows, archive_id + '.jpg', art_id, title, zh, group, 'NPS Photo' + (' by ' + credits.get(archive_id, 'J Schmidt') if credits.get(archive_id, 'J Schmidt') else ''),
                   base + 'Page.htm', base + 'Images/' + archive_id + '.jpg')
    photograph(rows, 'schoodic-raw.jpg', 'schoodic-shore', 'Schoodic shore', '斯库迪克海岸', 'coast',
               'NPS Photo by Kent Miller', 'https://www.nps.gov/acad/learn/nature/coasts.htm', 'https://www.nps.gov/acad/planyourvisit/images/20140607-Acadia-Day-6-8603-Schoodic-Sunset-and-Others-18.jpg?maxwidth=1300&autorotate=false')
    if (CACHE / 'paradise-original.jpg').exists():
        item = '943ea842-bd86-1631-0e83-cc78296861bb'
        photograph(rows, 'paradise-original.jpg', 'rainier-wildflowers', 'Rainier wildflowers', '雷尼尔山野花', 'meadows',
                   'NPS Photo by Jasmine Horn',
                   'https://www.nps.gov/media/photo/gallery-item.htm?gid=CA4C9908-155D-4519-3E19-303DAEADE22C&id=' + item + '&pg=0',
                   'https://www.nps.gov/npgallery/GetAsset/' + item)
    if (CACHE / 'yosemite-original.jpg').exists():
        photograph(rows, 'yosemite-original.jpg', 'high-meadow', 'Yosemite meadow', '优胜美地草甸', 'meadows', 'Jon Sullivan',
                   'https://commons.wikimedia.org/wiki/File:Yosemite_meadows_2004-09-04.jpg',
                   'https://upload.wikimedia.org/wikipedia/commons/9/91/Yosemite_meadows_2004-09-04.jpg')
    for path, art_id, title, zh, group in [
        (args.dune_cross, 'dune-cross', 'Cross in the dune light', '沙丘微光中的十字架', 'devotional'),
        (args.leaf_light, 'leaf-light', 'Leaf light', '叶影微光', 'textures'),
    ]:
        with Image.open(path) as image:
            package(rows, image, art_id, title, zh, group, 'Generated for Stillbrook with OpenAI ImageGen',
                    'Original Stillbrook background', kind='generated')
    for seed, (art_id, title, zh, start, end, style) in enumerate(TEXTURES):
        image = textured(start, end, style, seed)
        package(rows, image, art_id, title, zh, 'textures', 'Stillbrook', 'Original Stillbrook background', kind='procedural')
    (PACK / 'catalog.json').write_text(json.dumps({'version': 1, 'assets': rows}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Packaged {len(rows)} backgrounds')


if __name__ == '__main__':
    main()
