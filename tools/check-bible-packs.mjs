import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const catalog = JSON.parse(await readFile(new URL('src/content/bible-catalog.json', root), 'utf8'));

for (const entry of [...catalog.translations, catalog.crossReferences]) {
  try {
    const file = await readFile(new URL('public/' + entry.file, root));
    const hash = createHash('sha256').update(file).digest('hex');
    if (hash !== entry.sha256 || file.length !== entry.sizeBytes) throw new Error('checksum or size differs');
  } catch (error) {
    console.error('Bible pack could not be verified:', entry.file, error.message);
    console.error('Rebuild the local corpus with python tools/import_bible.py. See docs/BIBLE_CONTENT.md.');
    process.exitCode = 1;
  }
}
