import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { beforeAll, expect, test, vi } from 'vitest';
import catalog from '../../src/content/bible-catalog.json';
import { alignVerses, chapterVerses, type Edition } from '../../src/bible/corpus';
import { books, fromKey, isRef, parseReference, verseKey } from '../../src/bible/reference';
import { annotationKey, annotationsFrom, localDay, manualKey, progressFrom, qualificationKey, ReadingSession } from '../../src/bible/records';
import { searchCorpus } from '../../src/bible/search';
import { topics } from '../../src/bible/topics';
import type { Translation } from '../../src/lib/profile';

const data = new Map<Translation, Edition>();

beforeAll(async () => {
  for (const item of catalog.translations) {
    const file = await readFile(new URL('../../public/' + item.file, import.meta.url));
    expect(createHash('sha256').update(file).digest('hex')).toBe(item.sha256);
    data.set(item.id as Translation, JSON.parse(gunzipSync(file).toString()));
  }
});

test('all five checksum-pinned source snapshots cover 66 books and 1,189 chapters with valid navigation limits', () => {
  expect(data.size).toBe(5);
  for (const [id, bible] of data) {
    expect(Object.keys(bible)).toEqual(books.map(({ id }) => id));
    const entries = Object.values(bible).flat();
    expect(entries).toHaveLength(1189);
    expect(entries.flat().length).toBe(catalog.translations.find((item) => item.id === id)?.verses);
    expect(entries.flat().some((verse) => verse[2].length > 0)).toBe(true);
    expect(bible.GEN[0][0][1]).not.toBe('');
    expect(bible.REV.at(-1)?.at(-1)?.[0]).toBe('21');
  }
  for (const topic of topics) expect(topic.passages.every((key) => isRef(fromKey(key)))).toBe(true);
});

test('parses English and both Chinese scripts, exact chapter limits, and chapter-spanning ranges', () => {
  for (const value of ['John 3:16', 'Jn.3.16', '约翰福音３章１６节', '約 3：16']) {
    expect(verseKey(parseReference(value)!.first)).toBe('JHN.3.16');
  }
  expect(verseKey(parseReference('John 3:16–4:2')!.last)).toBe('JHN.4.2');
  expect(verseKey(parseReference('Jude 5')!.first)).toBe('JUD.1.5');
  expect(parseReference('John 3:999')).toBeNull();
  expect(parseReference('Matthew 2:7-1')).toBeNull();
  expect(verseKey(parseReference('Romans 14:24', 'web')!.first)).toBe('ROM.16.25');
});

test('aligns Chinese combined verses and verified regional numbering without dropping text', () => {
  const web = data.get('web')!;
  const cuv = data.get('cuvt')!;
  const bsb = data.get('bsb')!;
  const alignment = alignVerses([chapterVerses('web', web, 'GEN', 24), chapterVerses('cuvt', cuv, 'GEN', 24)]);
  const bridge = alignment.find((row) => row.first === 29)!;
  expect(bridge.last).toBe(30);
  expect(bridge.cells.map((cell) => cell.length)).toEqual([2, 1]);
  const moved = chapterVerses('web', web, 'ROM', 16).find((row) => row.first === 25)!;
  expect(moved.source).toEqual(fromKey('ROM.14.24'));
  expect(moved.footnotes.some((note) => note.includes('Romans 14:24'))).toBe(true);
  const a = chapterVerses('cuvt', cuv, 'JHN', 7).at(-1)!;
  const b = chapterVerses('cuvt', cuv, 'JHN', 8)[0];
  expect(a.first).toBe(53);
  expect(a.text + b.text).toBe(cuv.JHN[7][0][1]);
  expect(chapterVerses('bsb', bsb, 'REV', 12).at(-1)?.first).toBe(18);
  expect(chapterVerses('cuvt', cuv, '3JN', 1).slice(-2).map((row) => row.first)).toEqual([14, 14]);
});

test('keeps localized search text separate and searches full packed editions with word and phrase boundaries', async () => {
  const load = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const file = await readFile(new URL('../../public' + String(input), import.meta.url));
    return new Response(new Uint8Array(file));
  });
  try {
    const base = { book: '', testament: '' as const, offset: 0, concordance: false };
    const quote = await searchCorpus({ ...base, text: '"still waters"', editions: ['web'] });
    expect(quote.hits.some((hit) => verseKey(hit.ref) === 'PSA.23.2' && hit.spans.length > 0)).toBe(true);
    const keywords = await searchCorpus({ ...base, text: 'rod comfort', editions: ['web'], book: 'PSA' });
    expect(keywords.hits.some((hit) => verseKey(hit.ref) === 'PSA.23.4')).toBe(true);
    const simplified = await searchCorpus({ ...base, text: '水边', editions: ['cuvt'], book: 'PSA' });
    expect(simplified.hits.some((hit) => verseKey(hit.ref) === 'PSA.23.2' && hit.text.includes('水邊'))).toBe(true);
    const concord = await searchCorpus({ ...base, text: 'god', editions: ['bsb'], testament: 'new', concordance: true });
    expect(concord.occurrences).toBeGreaterThanOrEqual(concord.total);
    expect(concord.hits[0].spans.length).toBeGreaterThan(0);
  } finally {
    load.mockRestore();
  }
}, 30_000);

test('reading completion needs time, engagement, coverage and the last verse', () => {
  const session = new ReadingSession(10, 75);
  session.interact(0);
  for (let t = 0; t <= 25_000; t += 1_000) expect(session.sample(t, true, [10])).toBeNull();
  for (let t = 26_000; t <= 60_000; t += 1_000) expect(session.sample(t, false, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toBeNull();
  expect(session.sample(61_000, true, [1, 2, 3, 4, 5, 6, 7])).toBeNull();
  expect(session.sample(62_000, true, [7, 8, 9, 10])).toBeGreaterThanOrEqual(session.requiredSeconds);
  expect(session.sample(63_000, true, [10])).toBeNull();
});

test('annotation ranges and reading completion are global reference data', () => {
  const first = fromKey('JHN.3.16'), last = fromKey('JHN.4.2');
  const item = { first, last, color: 'sage', bookmarked: true, note: 'saved' } as const;
  expect(annotationKey(item)).toBe('annotation:JHN.3.16-JHN.4.2');
  expect(annotationsFrom({ [annotationKey(item)]: item, 'annotation:bad': false })).toEqual([item]);
  expect(localDay(new Date(2026, 10, 28, 22, 0))).toBe('2026-11-28');
  const manual = manualKey(first), estimate = qualificationKey(first, '2026-11-28');
  expect(progressFrom({ [manual]: { at: '2026-11-27T12:00:00Z', read: true } }, first)).toBe('manual');
  expect(progressFrom({
    [manual]: { at: '2026-11-28T12:00:00Z', read: false }, [estimate]: { at: '2026-11-28T11:00:00Z' },
  }, first)).toBe('unread');
});
