"""Import pinned publisher USFX and OpenBible links into deterministic gzip packs."""

import argparse
import collections
import gzip
import hashlib
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET
from urllib.request import urlopen
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
BOOKS = '''
GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA
PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL
MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS
1PE 2PE 1JN 2JN 3JN JUD REV
'''.split()
OSIS = '''
Gen Exod Lev Num Deut Josh Judg Ruth 1Sam 2Sam 1Kgs 2Kgs 1Chr 2Chr Ezra Neh Esth
Job Ps Prov Eccl Song Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jonah Mic Nah Hab
Zeph Hag Zech Mal Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Thess
2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev
'''.split()
OSIS_TO_USFM = dict(zip(OSIS, BOOKS, strict=True))
SOURCES = {
    'kjv': ('eng-kjv', 'King James Version', 'en', 'CrossWire Bible Society / eBible.org',
            'Historical KJV text is public domain in the US. Rights in the Authorized Version in the UK are vested in the Crown.',
            '1769 standardized text, 2026-11-15 source',
            '0f0df18d7fe9f6f9c27c5028b8af656971941fa8d34a5473830c5d2c40df6fdd'),
    'web': ('engwebp', 'World English Bible', 'en', 'eBible.org',
            'Public domain. World English Bible is a trademark of eBible.org.',
            '2020 stable text, 2026-11-24 source',
            '21e3b4fb18cc6627e8f9251ee4273f1182e3540bc5cf78c84ac74eddeb5a72d2'),
    'bsb': ('engbsb', 'Berean Standard Bible', 'en', 'BSB Publishing, LLC / eBible.org',
            'Public domain dedication by BSB Publishing, LLC.', '2026-10-30 source',
            '439b3e585d5f0b62933212cf59f9e11c9f98d05fcd57014d3e20749afcebfc40'),
    'cuvs': ('cmn-cu89s', '新标点和合本', 'zh-Hans', 'eBible.org',
             'eBible.org labels this archive public domain. Redistribution rights for the exact edition are unresolved.', '2026-11-10 source',
             '3491c5c358fafc4e6785e542b6fae1bd0ab9dc7cf7d8e0cf0e90f9584f368a17'),
    'cuvt': ('cmn-cu89t', '新標點和合本', 'zh-Hant', 'eBible.org',
             'eBible.org labels this archive public domain. Redistribution rights for the exact edition are unresolved.', '2026-11-09 source',
             '512410390f721e3bb0d6c096213b196609e45508c98c7d5e2710fab2607c7a01'),
}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def checked(path, digest, url, download):
    if download and not path.exists():
        with urlopen(url, timeout=60) as response:
            data = response.read(16_000_001)
        if sha(data) != digest:
            raise ValueError(f'Upstream snapshot differs from the pinned checksum: {url}')
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_suffix('.download')
        temporary.write_bytes(data)
        temporary.replace(path)
    data = path.read_bytes()
    if sha(data) != digest:
        raise ValueError(f'Source checksum changed: {path}')
    return len(data)


def clean(text):
    # USFX wraps words and inline markup across XML lines. Retain ideographic spaces.
    return re.sub(r'[ \t\r\n]+', ' ', text).strip(' \t\r\n')


def footnote(node):
    parts = [node.text or '']
    for child in node:
        if child.tag != 'fr':
            parts.append(''.join(child.itertext()))
        parts.append(child.tail or '')
    return clean(''.join(parts))


def import_book(root):
    chapters = {}
    chapter = None
    verse = None
    text = []
    notes = []
    headings = []
    paragraph = False
    break_next = False

    def append(value):
        if verse is not None and value:
            text.append(value)

    def visit(node):
        nonlocal chapter, verse, text, notes, headings, paragraph, break_next
        tag = node.tag
        if tag == 'c':
            chapter = node.attrib['id']
            if chapter in chapters or not chapter.isdecimal():
                raise ValueError(f'Invalid chapter {chapter}')
            chapters[chapter] = []
            return
        if tag == 'v':
            if verse is not None or chapter is None:
                raise ValueError((root.attrib, chapter, verse, node.attrib, 'Unclosed USFX verse or missing chapter'))
            verse = node.attrib['id']
            if not re.fullmatch(r'\d+(?:-\d+)?', verse):
                raise ValueError(f'Unsupported verse label {verse}')
            if node.attrib['bcv'] != f"{root.attrib['id']}.{chapter}.{verse.split('-')[0]}":
                raise ValueError(f'Inconsistent source verse reference {node.attrib}')
            text, notes = [], []
            paragraph, break_next = break_next, False
            return
        if tag == 've':
            if verse is None:
                raise ValueError('Unmatched verse close')
            if any(row[0] == verse for row in chapters[chapter]):
                raise ValueError(f'Duplicate verse {chapter}:{verse}')
            value = clean(''.join(text))
            chapters[chapter].append([verse, value, notes, headings, int(paragraph)])
            verse, headings = None, []
            return
        if tag == 'f':
            note = footnote(node)
            if verse is not None and note:
                notes.append(note)
            return
        if tag in {'x', 'id', 'h', 'toc', 'ide'}:
            return
        if (tag in {'s', 'd'} or (tag == 'p' and node.get('style') == 'r')) and verse is None and not any(item.tag in {'v', 've', 'c'} for item in node.iter()):
            if chapter is not None and verse is None:
                heading = clean(''.join(node.itertext()))
                if heading:
                    headings.append(heading)
            return
        if tag in {'p', 'b'}:
            if verse is None:
                break_next = True
            else:
                append(' ')
        append(node.text)
        for child in node:
            visit(child)
            append(child.tail)

    visit(root)
    if verse is not None:
        raise ValueError('Book ended inside a verse')
    if list(chapters) != [str(number) for number in range(1, len(chapters) + 1)]:
        raise ValueError(f'Chapters are missing or out of order in {root.attrib}')
    for number, rows in chapters.items():
        previous = 0
        for label, *_ in rows:
            first, _, last = label.partition('-')
            if int(first) <= previous or int(last or first) < int(first):
                raise ValueError(f'Invalid verse sequence in {root.attrib}: {number}:{label}')
            previous = int(last or first)
        if not rows:
            raise ValueError(f'Empty chapter: {root.attrib}: {number}')
    return list(chapters.values())


def write_pack(directory, name, data):
    payload = json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode()
    packed = gzip.compress(payload, compresslevel=9, mtime=0)
    path = directory / f'{name}.pack'
    path.write_bytes(packed)
    return dict(file=f'bible/{path.name}', sha256=sha(packed), sizeBytes=len(packed))


def compact(ref):
    book, chapter, verse = ref.split('.')
    return f'{OSIS_TO_USFM[book]}.{int(chapter)}.{int(verse)}'


def extract_cross_references(archive, valid):
    rows = collections.defaultdict(list)
    with ZipFile(archive) as source:
        lines = source.read('cross_references.txt').decode('utf-8-sig').splitlines()
    removed = 0
    for line in lines[1:]:
        origin, destination, votes = line.split('\t')[:3]
        first, *end = map(compact, destination.split('-'))
        origin = compact(origin)
        if origin not in valid or first not in valid or (end and end[0] not in valid):
            removed += 1
            continue
        rows[origin].append((int(votes), first, end[0] if end else None))
    ordered = {key: [[first, end] if end else [first] for _, first, end in sorted(values, reverse=True)]
               for key, values in rows.items()}
    return ordered, len(lines) - 1 - removed, removed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--download', action='store_true', help='retrieve missing pinned archives')
    parser.add_argument('--sources', type=Path, default=ROOT / '.cache/bible-sources')
    parser.add_argument('--catalog', type=Path, default=ROOT / 'src/content/bible-catalog.json')
    parser.add_argument('--output', type=Path, default=ROOT / 'public/bible')
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    metadata = []
    all_data = {}
    names = {}
    for key, (source_id, title, lang, credit, rights, version, digest) in SOURCES.items():
        archive = args.sources / f'{source_id}_usfx.zip'
        url = f'https://ebible.org/Scriptures/{archive.name}'
        size = checked(archive, digest, url, args.download)
        with ZipFile(archive) as source:
            if 'Public Domain' not in source.read('copr.htm').decode('utf-8-sig'):
                raise ValueError(f'Missing public-domain notice in {source_id}')
            root = ET.fromstring(source.read(f'{source_id}_usfx.xml'))
            by_id = {book.attrib['id']: book for book in root.findall('book')}
            data = {book: import_book(by_id[book]) for book in BOOKS}
            name_rows = ET.fromstring(source.read('BookNames.xml'))
            names[key] = {node.attrib['code']: [node.attrib['short'], node.attrib['abbr']]
                          for node in name_rows if node.attrib['code'] in BOOKS}
        chapters = sum(map(len, data.values()))
        if len(data) != 66 or chapters != 1189:
            raise ValueError(f'Incomplete canon: {source_id}')
        all_data[key] = data
        units = [row for book in data.values() for chapter in book for row in chapter]
        item = dict(id=key, title=title, language=lang, attribution=credit, license=rights,
                    version=version, sourceUrl=url,
                    rightsUrl=f'https://ebible.org/details.php?id={source_id}',
                    sourceSha256=digest, sourceSizeBytes=size, books=66, chapters=chapters,
                    verses=len(units), footnotes=sum(len(row[2]) for row in units),
                    compatibility='Stillbrook 2 pack schema 1, 66-book canon')
        item.update(write_pack(args.output, key, data))
        metadata.append(item)

    verses = set()
    limits = {}
    boundaries = {}
    for book in BOOKS:
        counts = [len(data[book]) for data in all_data.values()]
        if len(set(counts)) != 1:
            raise ValueError(f'Chapter number mismatch for {book}: {counts}')
        limits[book] = []
        for index, group in enumerate(zip(*(data[book] for data in all_data.values()), strict=True), 1):
            numbers = set()
            for rows in group:
                for label, *_ in rows:
                    first, _, end = label.partition('-')
                    numbers.update(range(int(first), int(end or first) + 1))
            limits[book].append(max(numbers))
            verses.update(f'{book}.{index}.{number}' for number in numbers)
            maxima = {edition: int(rows[-1][0].split('-')[-1])
                      for edition, rows in zip(all_data, group, strict=True)}
            if len(set(maxima.values())) != 1:
                boundaries[f'{book}.{index}'] = maxima

    archive = args.sources / 'cross-references.zip'
    digest = '650cafbdfe06458e78c67f33ce57cd11162de867f5842240846863e96bcd62f2'
    url = 'https://a.openbible.info/data/cross-references.zip'
    size = checked(archive, digest, url, args.download)
    links, count, removed = extract_cross_references(archive, verses)
    links_meta = dict(id='openbible-cross-references', title='Bible Cross References',
                      attribution='OpenBible.info', license='CC BY 4.0',
                      licenseUrl='https://creativecommons.org/licenses/by/4.0/',
                      rightsUrl='https://www.openbible.info/labs/cross-references/',
                      sourceUrl=url,
                      sourceSha256=digest, sourceSizeBytes=size, version='2026-11-23',
                      links=count, excluded=removed,
                      compatibility='Stillbrook 2 pack schema 1, normalized references, ranked by source votes')
    links_meta.update(write_pack(args.output, 'cross-references', links))
    books = [dict(id=book, names={locale: names[edition][book][0] for locale, edition in
                  [('en', 'kjv'), ('zh-Hans', 'cuvs'), ('zh-Hant', 'cuvt')]},
                  aliases=list(dict.fromkeys([OSIS[index], names['kjv'][book][1], names['web'][book][1]])),
                  chapters=limits[book]) for index, book in enumerate(BOOKS)]
    catalog = dict(schemaVersion=1, books=books, translations=metadata, crossReferences=links_meta,
                   differingChapterEndings=boundaries)
    args.catalog.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + '\n',
                                             encoding='utf-8', newline='\n')
    for item in metadata:
        print(item['id'], item['verses'], item['footnotes'], 'notes,', item['sizeBytes'], 'bytes')
    print('Differing chapter endings:', json.dumps(boundaries))
    print('Cross-references:', count, 'in canon;', removed, 'excluded')


if __name__ == '__main__':
    main()
