"""Build local, corpus-subset Noto assets from the official Google Fonts sources."""

import gzip
import hashlib
import json
import pathlib
import subprocess
from fontTools import __version__ as fonttools_version, subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

root = pathlib.Path(__file__).resolve().parents[1]
cache = root / '.cache' / 'creator'
output = root / 'public' / 'creator' / 'fonts'
cache.mkdir(parents=True, exist_ok=True)
output.mkdir(parents=True, exist_ok=True)
base = 'https://raw.githubusercontent.com/google/fonts/'
families = {
    'sc': ('notosanssc', 'NotoSansSC%5Bwght%5D.ttf', 'Stillbrook Scripture SC', ['cuvs']),
    'tc': ('notosanstc', 'NotoSansTC%5Bwght%5D.ttf', 'Stillbrook Scripture TC', ['cuvt']),
    'serif': ('lora', 'Lora%5Bwght%5D.ttf', 'Stillbrook Display Serif', []),
    'sans': ('sourcesans3', 'SourceSans3%5Bwght%5D.ttf', 'Stillbrook Display Sans', []),
}

# Exact Google Fonts git revisions and SHA-256 for the original font and its OFL notice.
pins = {
    'sc': ('2894aab31764f10f29c421bdfd2340d3b382d384',
           'a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da',
           '1c05c68c34f9708415aada51f17e1b0092d2cea709bf4a94cd38114f9e73d7d9'),
    'tc': ('b950a7257470b900078f2bf3223823a8602de7e1',
           '864727d210d54f2537bbe23b3a839436c3992af72de9322af5270897246bd44f',
           '1c05c68c34f9708415aada51f17e1b0092d2cea709bf4a94cd38114f9e73d7d9'),
    'serif': ('b4c417dfee46b06751f094f0362b2d7a7e8c5eb3',
              '822a6621ccbe8d97d20ac88c1c41f5615c9c2c202eaa75f272cd452aac6475a7',
              '1d9a970809ac804b582a6ce7f0ebc4e7fefcbfd7ff6299cad35ee656a21be716'),
    'sans': ('4591e3457ab8be6d70167aa6818922b91e78ab2d',
             '042fe2cc0b933e328410d7acbd0aa6a1873dca5aef81875f4bc214b08825c7b9',
             '09746787287a289323b0ec3cff4d1a4a801331b82b7207c1e186f5d26619a392'),
}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verified_file(path, url, expected):
    if not path.exists():
        temporary = cache / (path.name + '.download')
        subprocess.run(['curl.exe', '-fsSL', '--retry', '2', url, '-o', str(temporary)], check=True)
        if digest(temporary) != expected:
            raise ValueError('Unexpected upstream bytes for ' + url)
        temporary.replace(path)
    if digest(path) != expected:
        raise ValueError('Unexpected local bytes for ' + path.name)


records = []
for key, (folder, filename, name, packs) in families.items():
    commit, original_sha, ofl_sha = pins[key]
    upstream = base + commit + '/ofl/' + folder + '/'
    source = cache / (folder + '-original.ttf')
    notice = output / (key + '-OFL.txt')
    verified_file(source, upstream + filename, original_sha)
    verified_file(notice, upstream + 'OFL.txt', ofl_sha)
    font = instantiateVariableFont(TTFont(source), {'wght': 400})
    font.recalcTimestamp = False
    contents = set(range(32, 0x450))
    contents.update(range(0x2000, 0x206f))
    contents.update(range(0x3000, 0x3040))
    for pack in packs:
        with gzip.open(root / 'public' / 'bible' / (pack+'.pack'), 'rt', encoding='utf-8') as file:
            contents.update(map(ord, file.read()))
    contents.update(map(ord, (root/'src/content/bible-catalog.json').read_text(encoding='utf-8')))
    sub = subset.Subsetter()
    sub.populate(unicodes=contents)
    sub.subset(font)
    names = font['name']
    for record in list(names.names):
        replacements = {1: name, 2: 'Regular', 3: name + ' 1.0', 4: name,
                        6: name.replace(' ', ''), 16: name, 17: 'Regular'}
        if record.nameID in replacements:
            names.setName(replacements[record.nameID], record.nameID, record.platformID, record.platEncID, record.langID)
    target = output / (key + '.ttf')
    font.save(target)
    records.append({
        'family': name, 'file': target.name, 'sha256': digest(target),
        'license': 'OFL-1.1', 'notice': notice.name, 'noticeSha256': ofl_sha,
        'copyright': names.getDebugName(0), 'sourceFont': upstream + filename,
        'sourceSha256': original_sha, 'sourceNotice': upstream + 'OFL.txt',
    })
    print(key, target.stat().st_size)

manifest = output.parent / 'font-provenance.json'
manifest.write_text(json.dumps({'version': 1, 'fontTools': fonttools_version, 'fonts': records},
                               ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
