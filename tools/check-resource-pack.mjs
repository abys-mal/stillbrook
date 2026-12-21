import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const path = fileURLToPath(new URL('../public/resources/', import.meta.url));
const read = (file) => readFileSync(join(path, file));
const manifest = JSON.parse(read('hymns.manifest.json'));
const pack = JSON.parse(read('hymns.json'));
if (manifest.version !== 1 || pack.version !== 1) throw Error('Unsupported hymn resource format');
const all = ['hymns.json', ...['midi', 'scores'].flatMap((dir) => readdirSync(join(path, dir)).map((file) => dir + '/' + file))].sort();
if (JSON.stringify(all) !== JSON.stringify(Object.keys(manifest.files).sort())) throw Error('Unexpected or missing hymn package files');
for (const name of all) {
  if (!/^(?:hymns\.json|(?:scores|midi)\/[a-z0-9-]+\.(?:gif|mid))$/.test(name)) throw Error('Invalid resource path: ' + name);
  const bytes = read(name);
  if (createHash('sha256').update(bytes).digest('hex') !== manifest.files[name]) throw Error('Hymn checksum mismatch: ' + name);
}
const ids = new Set();
for (const item of pack.hymns) {
  if (!/^[-a-z0-9]+$/.test(item.id) || ids.has(item.id) || typeof item.title !== 'string' ||
      !Array.isArray(item.verses) || item.verses.some((stanza) => typeof stanza !== 'string' || !stanza.trim()) ||
      !/^https:\/\//.test(item.source) || !/public domain/i.test(item.rights)) throw Error('Invalid hymn record: ' + item.id);
  ids.add(item.id);
  for (const kind of ['score', 'midi']) {
    if (item[kind] && (!item[kind].startsWith('/resources/') || !manifest.files[item[kind].slice(11)])) {
      throw Error('Unknown hymn attachment: ' + item[kind]);
    }
  }
}
for (const item of pack.hymns) {
  if (item.related && pack.hymns.find((candidate) => candidate.id === item.related)?.related !== item.id) throw Error('Broken hymn pairing: ' + item.id);
}
const counts = Object.fromEntries(Object.keys(manifest.counts).map((key) => [key, pack.hymns.filter((item) =>
  key === 'en' ? item.language === 'en' : key === 'zh' ? item.language.startsWith('zh-') : !!item[key]).length]));
if (Object.keys(counts).some((key) => counts[key] !== manifest.counts[key])) throw Error('Manifest counts do not match the package');
