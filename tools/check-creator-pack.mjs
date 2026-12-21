import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const root = new URL('../public/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('creator/catalog.json', root), 'utf8'));
const { version, assets } = manifest;
assert.equal(version, 1);
assert(assets.length >= 30, 'The default creator gallery contains at least 30 backgrounds');
assert.equal(new Set(assets.map(({ id }) => id)).size, assets.length);
const groups = new Set(['lakes', 'mountains', 'forests', 'meadows', 'rivers', 'sunsets', 'coast', 'clouds', 'textures', 'devotional']);
const missingGroups = new Set(groups);
const knownKinds = new Set(['photograph', 'generated', 'procedural']);
for (const asset of assets) {
  const { id, title, zh, group, kind, width, height, credit, license, source, original, image, thumb, sha256 } = asset;
  assert(/^[a-z][a-z0-9-]+$/.test(id));
  assert(title && zh && groups.has(group) && knownKinds.has(kind) && credit && license, id);
  missingGroups.delete(group);
  assert(Number.isInteger(width) && width >= 710 && Number.isInteger(height) && height >= 710, id);
  if (kind === 'photograph') {
    assert.equal(license, 'Public domain', id);
    assert(new URL(source).protocol === 'https:' && new URL(original).protocol === 'https:', id);
  }
  assert.equal(image, '/creator/backgrounds/' + id + '.webp');
  assert.equal(thumb, '/creator/thumbs/' + id + '.webp');
  const [full, preview] = await Promise.all([readFile(new URL(image.slice(1), root)), readFile(new URL(thumb.slice(1), root))]);
  for (const bytes of [full, preview]) {
    assert(bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP', id);
  }
  assert.equal(createHash('sha256').update(full).digest('hex'), sha256, id);
  assert(full.length <= 1024 * 1024 && preview.length <= 100 * 1024, id);
}
assert(missingGroups.size === 0, 'Each gallery group contains an asset');
for (const id of ['still-water', 'vellum', 'linen', 'ink', 'evening', 'mist'])
  assert(assets.some((asset) => asset.id === id), 'Missing template background ' + id);
const fonts = JSON.parse(await readFile(new URL('creator/font-provenance.json', root), 'utf8'));
assert.equal(fonts.version, 1);
assert.deepEqual(fonts.fonts.map(({ file }) => file).sort(), ['sans.ttf', 'sc.ttf', 'serif.ttf', 'tc.ttf']);
for (const font of fonts.fonts) {
  assert(font.family.startsWith('Stillbrook ') && font.copyright);
  assert.equal(font.license, 'OFL-1.1');
  assert.equal(font.notice, font.file.replace('.ttf', '-OFL.txt'));
  for (const [file, digest] of [[font.file, font.sha256], [font.notice, font.noticeSha256]]) {
    const bytes = await readFile(new URL('creator/fonts/' + file, root));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, file);
  }
}
console.log('Verified ' + assets.length + ' offline verse image backgrounds and four font notices');
