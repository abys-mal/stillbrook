"""Build the checked-in hymn package from pinned publisher exports."""
import argparse
import hashlib
import html
import json
import re
import urllib.request
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache/resources"
OUTPUT = ROOT / "public/resources"
SOURCES = {
    "historical-1911.pdf": ("https://upload.wikimedia.org/wikipedia/commons/d/d2/NLC416-08jh010671-25186_%E8%81%96%E6%AD%8C%E5%AF%B6%E9%9B%86.pdf", "f0d2068b4efdae22fcbf39318b6f8f4abd66330ce2b167b0a715b4ffe0c7cb2c"),
    "OpenHymnal2026.11-abc.zip": ("https://openhymnal.org/OpenHymnal2026.11-abc.zip", "e6d204b9db6e04c79c9d5932de43c89d6d9bca40eb7b644bcf83438f7d46a0ce"),
    "OpenHymnal2026.11-midi.zip": ("https://openhymnal.org/OpenHymnal2026.11-midi.zip", "53b12405e45c074b67460765131b7a0913e42a46b3ff6cf656fbb695f7e22a0c"),
    "OpenHymnal2026.11-gif.zip": ("https://openhymnal.org/OpenHymnal2026.11-gif.zip", "b8fabbd8f6794f5f063df1aa03a7359ccca7ba54a6959cf0007c76b7ce1651b5"),
    "openhymnal-lyrics.html": ("https://openhymnal.org/alllyrics.html", "e2fc3aec810a716e4804cca1ee2c50719d46bd254a316728a57cc751c1ab8701"),
    "cyber-13363.html": ("https://hymnary.org/hymn/CYBER/13363", "b56c35c9ad9a86809eb24f4d6f0346e410aecd6e05ba597d8b4d6349b2ee2d13"),
}
CLASSICS = ("Amazing Grace", "Be Thou My Vision", "Holy Holy Holy", "Blessed Assurance",
            "It Is Well With My Soul", "What a Friend We Have in Jesus", "Rock of Ages",
            "Abide With Me", "Jesus Loves Me", "Nearer My God to Thee", "A Mighty Fortress Is Our God",
            "Praise My Soul the King of Heaven", "Joy to the World", "Silent Night",
            "Christ the Lord Is Risen Today", "Hark the Herald Angels Sing", "O Come All Ye Faithful",
            "All Creatures of Our God and King", "All Hail the Power of Jesus Name",
            "Come Thou Fount", "When I Survey the Wondrous Cross", "Jesus Shall Reign",
            "O Sacred Head Now Wounded", "Praise to the Lord the Almighty", "The Churchs One Foundation",
            "Crown Him with Many Crowns", "At the Lambs High Feast", "Be Still My Soul",
            "Fairest Lord Jesus", "Guide Me O Thou Great Jehovah", "For the Beauty of the Earth")
QUOTAS = {"PRAISE": 28, "CROSS": 29, "CHRISTMAS": 14, "EASTER": 14, "PRAYER": 13,
          "ADVENT": 9, "LENT": 9, "TRUST": 12, "REDEEMER": 11, "CONSECRATION": 9, "THANKSGIVING": 8, "OTHER": 30}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def source(name, download):
    url, expected = SOURCES[name]
    path = CACHE / name
    if not path.exists() and download:
        request = urllib.request.Request(url, headers={"User-Agent": "Stillbrook resource import (local development)"})
        with urllib.request.urlopen(request, timeout=45) as response:
            path.write_bytes(response.read(33 * 1024 * 1024))
    if digest(path.read_bytes()) != expected:
        raise ValueError(f"Source checksum mismatch: {name}")
    return path


def plain(fragment):
    text = html.unescape(re.sub(r"<[^>]+>", "", fragment))
    return re.sub(r"[\t \r\n]+", " ", text).strip()


def title_key(text):
    text = re.split(r"\s*\(also known", text, flags=re.I)[0]
    return re.sub(r"[^a-z0-9]", "", text.lower())


def title_block(text):
    for match in re.finditer(r"<h3>(.*?)</h3>(.*?)<hr\s*/?>", text, re.S | re.I):
        title, body = match.groups()
        verses = [plain(verse) for verse in re.findall(r"<p[^>]*>(.*?)</p>", body, re.S | re.I)
                  if not verse.lstrip().startswith("<i>")]
        yield title_key(plain(title)), body, [v for v in verses if v]


def category(raw):
    for key in QUOTAS:
        if key in raw:
            return key
    return "OTHER"


def export(download):
    CACHE.mkdir(parents=True, exist_ok=True)
    paths = {name: source(name, download) for name in SOURCES}
    groups = defaultdict(list)
    for key, body, verses in title_block(paths["openhymnal-lyrics.html"].read_text(encoding="utf-8")):
        groups[key].append((body, verses))
    selected, assets = [], {}
    counts, titles = Counter(), set()
    classic_keys = tuple(title_key(title) for title in CLASSICS)
    with (zipfile.ZipFile(paths["OpenHymnal2026.11-abc.zip"]) as abc,
          zipfile.ZipFile(paths["OpenHymnal2026.11-gif.zip"]) as scores,
          zipfile.ZipFile(paths["OpenHymnal2026.11-midi.zip"]) as midi):
        candidates = []
        for name in abc.namelist():
            if not re.fullmatch(r"\d{3}\.[\w.-]+\.abc", name):
                continue
            text = abc.read(name).decode("utf-8", "replace")
            title = re.search(r"^T:\s*([^\r\n]+)", text, re.M)
            if not title:
                continue
            title = title.group(1).strip()
            key = title_key(title)
            credits = [line.strip() for line in re.findall(r"^C:[ \t]*(.*)$", text, re.M)]
            notices = [line for line in credits if "copyright" in line.lower()]
            historic = [line for line in credits if line not in notices]
            if (not notices or any(not re.match(r"copyright:\s*public domain\b", line, re.I) for line in notices)
                    or any(int(year) > 1930 for line in historic for year in re.findall(r"\b(?:18|19|20)\d\d\b", line))
                    or "\ufffd" in title or not historic or not groups[key]):
                continue
            # Match the exact score to the words edition, including duplicate title variants.
            choices = [(body, verses) for body, verses in groups[key] if "copyright: public domain" in body.lower()]
            tune = next((re.search(r"Music: '([^']+)'", line).group(1) for line in historic
                         if re.search(r"Music: '([^']+)'", line)), "")
            matched = [(body, verses) for body, verses in choices if tune and title_key(tune) in title_key(plain(body))]
            if len(matched) == 1:
                verses = matched[0][1]
            elif len(choices) == 1 and len(groups[key]) == 1:
                verses = choices[0][1]
            else:
                continue
            if len(verses) < 2 or sum(map(len, verses)) < 120 or any("\ufffd" in v for v in verses):
                continue
            raw_category = re.search(r"^%OHCATEGORY (.+)$", text, re.M)
            group = category(raw_category.group(1) if raw_category else "")
            topics = (re.search(r"^%OHTOPICS (.+)$", text, re.M))
            tags = sorted(set(re.sub(r"\s*\[.*", "", x) for x in re.findall(r"\{([^}]+)\}", topics.group(1)))) if topics else []
            author = next((line.removeprefix("Words:").strip() for line in historic if line.startswith("Words:")), "")
            if not author:
                continue
            score_name = name.removesuffix(".abc")
            priority = any(key.startswith(k) for k in classic_keys)
            candidates.append((not priority, group, key, score_name, title, author, verses, tags, credits))
        for less_known, group, key, name, title, author, verses, tags, credits in sorted(candidates):
            if key in titles or (less_known and counts[group] >= QUOTAS[group]):
                continue
            hymn_id = "oh-" + name.split(".", 1)[0] + "-" + key
            item = {"id": hymn_id, "title": title, "author": author, "number": name.split(".", 1)[0],
                    "language": "en", "verses": verses, "tags": tags, "source": "https://openhymnal.org/alllyrics.html",
                    "rights": "Public domain in the United States (Open Hymnal Project per-score declaration)",
                    "credits": credits}
            if not less_known or sum("score" in row for row in selected) < 30:
                data = scores.read(name + ".gif")
                if not data.startswith((b"GIF89a", b"GIF87a")):
                    raise ValueError(name + " has invalid GIF header")
                asset = "scores/" + hymn_id + ".gif"
                assets[asset] = data
                item["score"] = "/resources/" + asset
            data = midi.read(name + ".mid")
            if not data.startswith(b"MThd"):
                raise ValueError(name + " has invalid MIDI header")
            asset = "midi/" + hymn_id + ".mid"
            assets[asset] = data
            item["midi"] = "/resources/" + asset
            selected.append(item)
            titles.add(key)
            counts[group] += 1

    chinese_raw = paths["cyber-13363.html"].read_text(encoding="utf-8")
    lyrics = re.search(r'id="text">(.*?)</div>', chinese_raw, re.S)
    text_info = re.search(r'Text Information(.*?)Tune Information', chinese_raw, re.S)
    if not lyrics or not text_info or "Public Domain" not in text_info.group(1) or "Chinese" not in text_info.group(1):
        raise ValueError("Chinese hymn text rights or source changed")
    verses = ["\n".join(plain(line).replace("\ue02d", "") for line in re.split(r"<br\s*/?>", verse) if plain(line))
              for verse in re.split(r"<p>", lyrics.group(1))[1:]]
    chinese = {"id": "cyber-13363", "title": "讚美天上君王歌", "author": "Henry F. Lyte",
               "number": "13363", "language": "zh-Hant", "verses": verses,
               "source": SOURCES["cyber-13363.html"][0], "rights": "Public Domain (Hymnary text record for The Cyber Hymnal #13363)",
               "credits": ["The Cyber Hymnal #13363 · Hymnary.org"]}
    english = next((hymn for hymn in selected if title_key(hymn["title"]).startswith("praisemysoulthekingofheaven")), None)
    if english:
        english["related"], chinese["related"] = chinese["id"], english["id"]
    selected.append(chinese)
    transcription = ROOT / "tools/content/historical-chinese-hymns.json"
    selected.extend(json.loads(transcription.read_text(encoding="utf-8")))
    selected.sort(key=lambda hymn: hymn["id"])
    if len(selected) < 100 or len(verses) != 4:
        raise ValueError(f"Unexpected hymn package size: {len(selected)}, Chinese stanzas {len(verses)}, English themes {counts}")
    assets["hymns.json"] = (json.dumps({"version": 1, "hymns": selected}, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
    for relative, data in assets.items():
        path = OUTPUT / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    manifest = {"version": 1, "pack": "stillbrook-hymns-2026-11", "counts": {
        "en": sum(h["language"] == "en" for h in selected), "zh": sum(h["language"].startswith("zh-") for h in selected), "score": sum("score" in h for h in selected), "midi": sum("midi" in h for h in selected)},
        "sources": SOURCES, "files": {name: digest(data) for name, data in sorted(assets.items())}}
    (OUTPUT / "hymns.manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest["counts"]), counts)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--download", action="store_true", help="Download missing pinned sources into .cache/resources")
    export(parser.parse_args().download)
