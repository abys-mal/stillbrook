import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const { books } = JSON.parse(read('src/content/bible-catalog.json'));
const { hymns } = JSON.parse(read('public/resources/hymns.json'));
const manifestPath = new URL('../src/audio/manifest.json', import.meta.url);
const chapterCount = books.reduce((sum, book) => sum + book.chapters.length, 0);
const rows = (list) => Object.fromEntries(books.map((book, index) =>
  [book.id, Array.from({ length: book.chapters.length }, (_, chapter) => list.get((index + 1) + ':' + (chapter + 1)) ?? '')]));
const normalize = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const webSource = 'https://www.audiotreasure.com/webindex.htm';
const cuvSource = 'https://bible.fhl.net/new/audio_hb.php';
const hymnSource = 'https://publicdomainaudiobibles.com/Hymns.html';
const choirSource = 'https://www.capitolhillbaptist.org/resources/music/';

if (process.argv.includes('--write')) {
  // Read saved publisher indexes. This script does not obtain any media payload.
  const web = new Map(), cuv = new Map();
  for (const [, path, book, chapter] of read('.cache/audio/audiotreasure.source')
    .matchAll(/data-mp3="(\/content\/WEBD_AT\/(\d+)_[A-Za-z0-9_]+_(\d+)\.mp3)"/g)) {
    const key = Number(book) + ':' + Number(chapter);
    assert(!web.has(key), 'Duplicate WEB chapter: ' + key);
    // The original downloadable archives preserve the filenames actually used by the media host.
    web.set(key, path.replace('Soloman', 'Solomon').replace(/(Thess)_(\d+\.mp3)$/, '$1a_$2'));
  }
  for (const [, book, chapter] of read('.cache/audio/fhl.source')
    .matchAll(/listenhb\.php\?version=0&bid=(\d+)&chap=(\d+)"/g)) {
    const key = Number(book) + ':' + Number(chapter);
    assert(!cuv.has(key), 'Duplicate CUV chapter: ' + key);
    cuv.set(key, '/unv1/' + book + '/' + book + '_' + chapter.padStart(3, '0') + '.mp3');
  }
  // Publisher uses irregular names in Lamentations. A directly verified canonical
  // file for Zechariah 14 is present on AudioTreasure outside its player index.
  for (const [, path, chapter] of read('.cache/audio/audiotreasure.source')
    .matchAll(/data-mp3="(\/content\/WEBD_AT\/25_Lam(?:entations)?(\d+)\.mp3)"/g)) {
    web.set('25:' + Number(chapter), Number(chapter) === 5 ? '/content/WEBD_AT/25_Lam5.mp3' : path);
  }
  web.set('38:14', '/content/WEBD_AT/38_Zechariah_14.mp3');
  // The publisher's one-chapter recordings have no chapter suffix on disk.
  for (const book of [31, 57, 63, 64, 65]) {
    const key = book + ':1';
    const indexed = web.get(key);
    assert(indexed?.endsWith('_01.mp3'), 'Unrecognized one-chapter entry: ' + key);
    web.set(key, indexed.replace(/_01\.mp3$/, '.mp3'));
  }
  const english = rows(web);
  const mandarin = rows(cuv);
  const tracks = [];
  const instrumentals = JSON.parse(read('.cache/audio/hymns.source')).books.flatMap((book) => book.chapters);
  const selected = [
    ['Amazing Grace', 'Amazing Grace'], ['Abide With Me', 'Abide With Me'],
    ['A Mighty Fortress Is Our God', 'A Mighty Fortress Piano'], ['Holy, Holy, Holy', 'Holy Holy Holy'],
    ['Blessed Assurance', 'Blessed Assurance'], ['Rock of Ages', 'Rock of Ages, Cleft for Me'],
    
    ['Crown Him With Many Crowns', 'Crown Him With Many Crowns'], ['How Firm A Foundation', 'How Firm A Foundation'],
    ['Come Thou Fount Of Every Blessing', 'Come, Thou Fount of Every Blessing'],
    ['Jesus Loves Me', 'Jesus Loves Me'],
    ["Joy to the World", "Joy to the World"],
    ["Silent Night", "Silent Night"],
    ["O Sacred Head, Now Wounded", "O Sacred Head, Now Wounded"],
    ["Breathe on Me, Breath of God", "Breathe on Me, Breath of God"],
    ["I Need Thee Every Hour", "I Need Thee Every Hour"],
    ["Praise My Soul The King Of Heaven", "Praise, My Soul, the King of Heaven"],
    ["Be Still My Soul", "Be Still, My Soul"],
    ["The Old Rugged Cross", "The Old Rugged Cross"],
    ["The Church's One Foundation", "The Church's One Foundation"],
    ["What A Friend We Have In Jesus", "What A Friend We Have In Jesus"],
    ["Joyful, Joyful, We Adore Thee", "Joyful, Joyful, We Adore Thee"],
    ["For The Beauty Of The Earth", "For the Beauty of the Earth"],
  ];
  for (const [title, recording] of selected) {
    const hymn = hymns.find((item) => normalize(item.title) === normalize(title));
    const match = instrumentals.find((item) => item.label === recording)
      ?? instrumentals.find((item) => normalize(item.label) === normalize(recording));
    if (!hymn || !match) { console.warn('No exact instrumental match for ' + title); continue; }
    tracks.push({ id: 'instrumental:' + hymn.id, hymnId: hymn.id, kind: 'instrumental',
      url: new URL(match.url, hymnSource).href, credit: 'AudioTreasure',
      source: hymnSource, rights: 'Public-domain recording (AudioTreasure, 2005)' });
  }
  const choir = read('.cache/audio/chbc.source');
  const vocalNames = ['Holy, Holy, Holy', 'Nothing But the Blood', 'O Come, O Come, Emmanuel', 'Praise to the Lord, the Almighty'];
  for (const [, url, html] of choir.matchAll(/<li>\s*<a href="[^"]*url=(https:\/\/account-media\.s3\.amazonaws\.com\/13123\/[^&"]+\.mp3)[^"]*"[^>]*>(.*?)<\/a>/gi)) {
    if (!vocalNames.includes(html) || tracks.some((track) => track.url === url)) continue;
    const hymn = hymns.find((item) => normalize(item.title) === normalize(html));
    if (!hymn || tracks.some((track) => track.id === 'vocal:' + hymn.id)) continue;
    tracks.push({ id: 'vocal:' + hymn.id, hymnId: hymn.id, kind: 'vocal', url,
      credit: 'Capitol Hill Baptist Church', source: choirSource,
      rights: 'Recording offered for free sharing by Capitol Hill Baptist Church. No sale or inclusion in a paid product.' });
  }
  writeFileSync(manifestPath, JSON.stringify({
    version: 1, bible: {
      web: { host: 'https://www.audiotreasure.com', source: webSource, credit: 'David Williams',
        rights: 'Public-domain recording (AudioTreasure, 2000–2001)', paths: english },
      cuv: { host: 'https://media.fhl.net', source: 'https://bible.fhl.net/gbdoc/new/audio.html',
        credit: '信望愛資訊中心 · 丁同蔚、劉儷、朱惠慈、陳昭珊、張耿聞、楊弟兄',
        rights: 'GNU Free Documentation License (FHL rights notice)', speechCleanup: 'gentle-v1', paths: mandarin },
    }, hymns: tracks,
  }, null, 2) + '\n');
}

const manifest = JSON.parse(read('src/audio/manifest.json'));
assert.equal(manifest.version, 1);
for (const [edition, source] of Object.entries(manifest.bible)) {
  assert.equal(Object.keys(source.paths).length, books.length);
  const paths = Object.values(source.paths).flat();
  const tracks = paths.filter(Boolean);
  assert.equal(paths.length, chapterCount);
  assert.equal(tracks.length, new Set(tracks).size, 'Duplicate URL in ' + edition);
  assert.equal(tracks.length, chapterCount, 'Incomplete index for ' + edition);
  assert(tracks.every((path) => /^\/[\w/]+\.mp3$/.test(path)));
  books.forEach((book) => assert.equal(source.paths[book.id].length, book.chapters.length));
  console.log(edition.toUpperCase() + ': ' + tracks.length + '/' + chapterCount + ' indexed chapters');
  for (const [book, chapters] of Object.entries(source.paths)) {
    chapters.forEach((path, index) => { if (!path) console.log('Missing index entry: ' + book + ' ' + (index + 1)); });
  }
}
assert.equal(new Set(manifest.hymns.map((track) => track.id)).size, manifest.hymns.length);
for (const track of manifest.hymns) {
  assert(hymns.some(({ id }) => id === track.hymnId));
  assert(['instrumental', 'vocal'].includes(track.kind));
  assert(new URL(track.url).protocol === 'https:' && track.source && track.credit && track.rights);
}
console.log(manifest.hymns.length + ' matched hymn records');

if (process.argv.includes('--check-archive-index')) {
  const archived = new Set();
  for (const testament of ['ot', 'nt']) {
    const tail = readFileSync(new URL('../.cache/audio/webd-' + testament + '-zip-tail.bin', import.meta.url));
    for (let offset = 0; offset + 46 < tail.length; offset++) {
      if (tail.readUInt32LE(offset) !== 0x02014b50) continue;
      const name = tail.toString('utf8', offset + 46, offset + 46 + tail.readUInt16LE(offset + 28)).split('/').at(-1);
      if (/^\d\d_[\w]+\.mp3$/.test(name)) archived.add(name);
    }
  }
  const indexed = Object.values(manifest.bible.web.paths).flat().map((path) => path.split('/').at(-1));
  assert.equal(archived.size, chapterCount);
  assert.deepEqual(indexed.filter((path) => !archived.has(path)), [], 'WEB filenames missing from the publisher archives');
  console.log(indexed.length + ' WEB filenames matched the archive directories');
}

if (process.argv.includes('--check-urls') || process.argv.includes('--check-book-edges')) {
  const run = promisify(execFile);
  const bookEdges = process.argv.includes('--check-book-edges');
  const samples = bookEdges
    ? Object.fromEntries(books.map((book) => [book.id, [...new Set([1, book.chapters.length])]]))
    : { GEN: [1, 50], PSA: [23, 119, 150], OBA: [1], ZEC: [14], MAT: [1], JHN: [3], PHM: [1], '2JN': [1], '3JN': [1], JUD: [1], REV: [22] };
  const sources = [
    ...Object.values(manifest.bible).flatMap((edition) => Object.entries(samples)
      .flatMap(([book, chapters]) => chapters.map((chapter) => new URL(edition.paths[book][chapter - 1], edition.host).href))),
    ...manifest.hymns.map((track) => track.url),
  ];
  const verify = async (url) => {
    const { stdout } = await run(process.platform === 'win32' ? 'curl.exe' : 'curl',
      ['--fail', '--silent', '--show-error', '--max-time', '15', '--head', '-H', 'Origin: https://stillbrook.example', url]);
    const types = new URL(url).hostname === 'account-media.s3.amazonaws.com'
      ? /^content-type:\s*(?:audio\/|(?:application|binary)\/octet-stream)/im : /^content-type:\s*audio\//im;
    assert.match(stdout, types, url);
    assert.match(stdout, /^content-length:\s*[1-9]\d+/im, url);
    if (!bookEdges) console.log((/^access-control-allow-origin:\s*\*/im.test(stdout) ? 'browser download' : 'stream/native download') + ' ' + url);
  };
  const failed = [];
  for (let offset = 0; offset < sources.length; offset += 6) {
    const batch = sources.slice(offset, offset + 6);
    const results = await Promise.allSettled(batch.map(verify));
    results.forEach((result, index) => {
      if (result.status === 'rejected') failed.push({ url: batch[index], message: result.reason.message });
    });
  }
  for (const item of failed) console.error(item.url, item.message);
  console.log((sources.length - failed.length) + '/' + sources.length + ' media URLs verified');
  if (failed.length) process.exitCode = 1;
}
