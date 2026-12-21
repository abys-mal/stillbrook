import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createServer } from 'vite';

const root = new URL('../', import.meta.url);
const vite = await createServer({
  root: fileURLToPath(root), configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, watch: null, ws: false },
});
try {
  const { featuredCatalog } = await vite.ssrLoadModule('/src/bible/featured.ts');
  const { editionPassage } = await vite.ssrLoadModule('/src/bible/passages.ts');
  const { translations } = await vite.ssrLoadModule('/src/lib/profile.ts');
  for (const edition of translations) {
    const source = JSON.parse(gunzipSync(await readFile(new URL('public/bible/' + edition + '.pack', root))));
    const excerpts = Object.fromEntries(featuredCatalog.map(({ id, passage }) => {
      const { text, lines, labels } = editionPassage(passage, edition, 'en', source);
      if (!text) throw Error(edition + ' is missing featured Scripture at ' + id);
      return [id, { text, lines, labels }];
    }));
    const packed = gzipSync(JSON.stringify(excerpts), { level: 9 });
    const path = new URL('public/bible/featured-' + edition + '.pack', root);
    const prior = await readFile(path).catch((error) => { if (error.code !== 'ENOENT') throw error; });
    if (!prior?.equals(packed)) await writeFile(path, packed);
  }
  console.log('Verified and prepared ' + featuredCatalog.length + ' featured passages in ' + translations.length + ' editions.');
} finally {
  await vite.close();
}

