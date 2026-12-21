import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { bundledContentSizes } from './bundled-content-sizes.mjs';

const root = new URL('../public/', import.meta.url);
const json = (value) => JSON.stringify(value, null, 2) + '\n';
const passage = (book, chapter, verse, end = verse) => ({ first: { book, chapter, verse }, last: { book, chapter, verse: end } });
const collections = {
  id: 'quiet-reflection', category: 'collections', title: ['Quiet reflection', '安静默想', '安靜默想'],
  description: ['Three short Scripture collections for quiet reflection.', '三组适合安静默想的经文。', '三組適合安靜默想的經文。'],
  entries: [
    { id: 'quiet-reflection-steadfast', title: ['Steadfast hope', '坚定的盼望', '堅定的盼望'],
      passages: [passage('PSA', 27, 13, 14), passage('ISA', 40, 28, 31), passage('ROM', 15, 13)] },
    { id: 'quiet-reflection-shelter', title: ['A place of shelter', '安身之处', '安身之處'],
      passages: [passage('PSA', 46, 1, 3), passage('PSA', 121, 1, 8), passage('MAT', 11, 28, 30)] },
    { id: 'quiet-reflection-gratitude', title: ['Practicing gratitude', '操练感恩', '操練感恩'],
      passages: [passage('PSA', 103, 1, 5), passage('COL', 3, 12, 17), passage('1TH', 5, 16, 18)] },
  ],
};
const week = {
  id: 'walk-in-peace', category: 'plans', title: ['A week of peace', '平安的一周', '平安的一週'],
  description: ['One short devotional reading each day for seven days.', '每天一段简短灵修经文，共七天。', '每天一段簡短靈修經文，共七天。'],
  entries: [{
    id: 'walk-in-peace-week', title: ['A week of peace', '平安的一周', '平安的一週'],
    description: ['Read and reflect on peace throughout Scripture.', '阅读并默想圣经中关于平安的经文。', '閱讀並默想聖經中關於平安的經文。'],
    days: [passage('PSA', 4, 6, 8), passage('NUM', 6, 24, 26), passage('ISA', 26, 1, 4),
      passage('JHN', 14, 25, 27), passage('ROM', 12, 14, 18), passage('PHP', 4, 4, 9), passage('COL', 3, 12, 17)].map((p) => [p]),
  }],
};
const packs = [];
await mkdir(new URL('packages/', root), { recursive: true });
await mkdir(new URL('data/', root), { recursive: true });
for (const { entries, ...pack } of [collections, week]) {
  const filename = pack.id + '-v1.sbpack';
  const bytes = Buffer.from(json({ id: pack.id, version: 1, schema: 1, entries }));
  await writeFile(new URL('packages/' + filename, root), bytes);
  packs.push({ ...pack, version: 1, language: 'en-zh', compatible: 1, attribution: 'Stillbrook editorial references',
    source: '/data/content-sources.txt', license: 'Original Stillbrook curation. Scripture follows the open edition’s terms.',
    url: '/packages/' + filename, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
}
await writeFile(new URL('packages/catalog.json', root), json({ version: 1, packages: packs }));
await writeFile(new URL('data/content-sources.txt', root), 'Stillbrook optional packs contain original descriptions and Scripture references. They do not include third-party Bible text, media, or fonts.\n');
await writeFile(new URL('data/bundled-sizes.json', root), json(await bundledContentSizes(root)));
