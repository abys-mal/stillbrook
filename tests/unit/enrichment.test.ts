import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { chapterVerses, type Edition } from '../../src/bible/corpus';
import { discoveryIndex, featuredCatalog, featuredEditions, featuredIndex } from '../../src/bible/featured';
import { parseReaderLink, readerLink } from '../../src/bible/interaction';
import { annotationChange, annotationKey, annotationsFrom, type Annotation } from '../../src/bible/records';
import { fromKey, isRef, type Passage } from '../../src/bible/reference';
import { combine } from '../../src/data/merge';
import { empty, encodeBackup, inspectBackup } from '../../src/data/format';
import { translations } from '../../src/lib/profile';
import { evaluateText, practicePhrases, prepareExercise, recallObservation, typingCue } from '../../src/memory/exercise';
import { addCard, emptyMemory, makeCard, makeSession, setSession } from '../../src/memory/model';
import { reschedule, reviewPlan, submitGrade, troublesomePhrase } from '../../src/memory/schedule';

function range(first: string, last = first): Passage {
  return { first: fromKey(first), last: fromKey(last) };
}

describe('featured Scripture', () => {
  test('419 distinct canonical selections fit the Home excerpt budget across all installed translations', () => {
    expect(featuredCatalog.length).toBe(419);
    expect(featuredCatalog.some(({ id }) => id === 'ISA.43.2')).toBe(true);
    expect(new Set(featuredCatalog.map(({ id }) => id)).size).toBe(featuredCatalog.length);
    expect(new Set(featuredCatalog.map(({ theme }) => theme)).size).toBe(15);
    for (const edition of translations) {
      const file = new URL('../../public/bible/' + edition + '.pack', import.meta.url);
      const data: Edition = JSON.parse(gunzipSync(readFileSync(file)).toString());
      for (const { passage, id } of featuredCatalog) {
        expect(isRef(passage.first) && isRef(passage.last), id).toBe(true);
        const lines = chapterVerses(edition, data, passage.first.book, passage.first.chapter);
        const excerpt = lines.filter((row) => row.last >= passage.first.verse && row.first <= passage.last.verse).map(({ text }) => text).join(' ');
        const chinese = edition === 'cuvs' || edition === 'cuvt';
        const size = (excerpt.match(chinese ? /\p{Script=Han}/gu : /\b[\w]+(?:[’'-][\w]+)*\b/g) ?? []).length;
        expect(size, edition + ' ' + id).toBeLessThanOrEqual(chinese ? 105 : 60);
        for (const verse of [passage.first.verse, passage.last.verse]) {
          expect(lines.some((row) => row.first <= verse && row.last >= verse && row.text), edition + ' ' + id).toBe(true);
        }
      }
    }
  });

  test('rotates without repeats across leap day and daylight-saving dates, with independent discovery', () => {
    const cycle = new Set<number>();
    const start = new Date(2028, 0, 1, 12);
    for (let i = 0; i < featuredCatalog.length; i++) {
      const next = new Date(2028, 0, 1 + i, 0, 1);
      const late = new Date(2028, 0, 1 + i, 23, 59);
      const index = featuredIndex(next);
      expect(featuredIndex(late)).toBe(index);
      expect(cycle.has(index)).toBe(false);
      cycle.add(index);
    }
    const daily = featuredIndex(start);
    const another = discoveryIndex(daily, daily, () => 0);
    expect(another).not.toBe(daily);
    expect(discoveryIndex(daily, another, () => .5)).not.toBe(another);
    expect(featuredEditions({ primary: 'cuvt', secondary: 'web', readingMode: 'single' })).toEqual(['cuvt']);
    expect(featuredEditions({ primary: 'cuvt', secondary: 'web', readingMode: 'parallel' })).toEqual(['cuvt', 'web']);
  });
});

describe('guided practice', () => {
  test('uses Chinese phrases and canonical verse breaks, and attributes skipped phrases separately', () => {
    const lines = ['耶和華是我的牧者，我必不致缺乏。', '他使我躺臥在青草地上，領我在可安歇的水邊。'];
    const phrases = practicePhrases(lines, 'zh-Hant');
    expect(phrases.join('')).toBe(lines.join(' '));
    expect(phrases[0]).toBe('耶和華是我的牧者，');
    const result = recallObservation('耶和华是我的牧者。他使我躺卧在青草地上，领我在可安歇的水边。', phrases, 'zh-Hant', 'flexible', .8);
    expect(result.phrases.filter(({ matched }) => !matched).map(({ index }) => index)).toEqual([1]);
    expect(typingCue(phrases[0], '耶和华是我', 'zh-Hant', 'flexible')).toBe(true);
    expect(typingCue(phrases[0], '耶和华风', 'zh-Hant', 'flexible')).toBe(false);
    expect(typingCue('My shepherd', 'MY shep', 'en', 'flexible')).toBe(true);
    expect(evaluateText('I shall lack nothing.', 'i shall lack nothing', 'en', 'flexible').correct).toBe(true);
    const card = makeCard(range('PSA.23.1', 'PSA.23.2'), 'cuvt', new Date(2026, 11, 6, 12));
    const plan = prepareExercise({ card, exercise: 'sequence', difficulty: 'steady' }, lines.join(' '), 'practice', lines);
    expect(plan.pieces.map(({ text }) => text).sort()).toEqual([...phrases].sort());
  });

  test('learns from free practice without changing schedules or sharing evidence across editions', async () => {
    const day = new Date(2026, 11, 6, 12);
    const due = new Date(2026, 11, 7, 12);
    const passage = range('PSA.23.1', 'PSA.23.3');
    const card = makeCard(passage, 'web', day);
    const other = makeCard(passage, 'cuvt', day);
    let state = addCard(addCard(emptyMemory(), card)!.data, other)!.data;
    expect(reviewPlan(state, 1, day).queue[0].exercise).toBe('cumulative');
    state.schedules[card.id] = reschedule(undefined, 4, 'flashcard', day);
    state.schedules[other.id] = reschedule(undefined, 4, 'flashcard', day);
    for (let i = 0; i < 2; i++) {
      const practice = makeSession('practice', [{ card, exercise: 'recall', difficulty: 'steady' }], 'flexible', day);
      const result = submitGrade(setSession(state, practice), 'practice', practice, 2, day, { score: .6,
        phrases: [{ index: 0, matched: true }, { index: 1, matched: false }] })!;
      expect(result.events).toEqual([]);
      expect(result.data.schedules).toEqual(state.schedules);
      state = result.data;
    }
    expect(troublesomePhrase(state.practiceEvidence?.[card.id])).toBe(1);
    const queue = reviewPlan(state, 0, due).queue;
    expect(queue.find(({ card: item }) => item.id === card.id)).toMatchObject({ exercise: 'targeted', focus: 1 });
    expect(queue.find(({ card: item }) => item.id === other.id)?.exercise).not.toBe('targeted');
    const archive = empty();
    archive.core.memory = state;
    const inspected = await inspectBackup(await encodeBackup(archive, false));
    expect(inspected.data.core.memory?.practiceEvidence).toEqual(state.practiceEvidence);
  });
});

test('range recoloring and clearing preserve exact note and bookmark records, including in a merged backup', async () => {
  const original = range('JHN.3.14', 'JHN.3.17');
  const partial = range('JHN.3.15', 'JHN.3.16');
  const noted: Annotation = { ...original, bookmarked: true, note: 'Keep this note', color: 'sage' };
  let records: Record<string, unknown> = { [annotationKey(original)]: noted };
  records = { ...records, ...annotationChange(records, partial, { color: 'rose' }) };
  expect(annotationsFrom(records).filter(({ color }) => color).map((item) => [item.first.verse, item.last.verse, item.color]))
    .toEqual([[14, 14, 'sage'], [15, 16, 'rose'], [17, 17, 'sage']]);
  records = { ...records, ...annotationChange(records, partial, { color: null }) };
  expect(annotationsFrom(records).filter(({ color }) => color)).toHaveLength(2);
  expect(records[annotationKey(original)]).toMatchObject({ note: 'Keep this note', bookmarked: true, color: null });
  expect(parseReaderLink(readerLink(original, annotationKey(original)))).toEqual({ passage: original, actions: true, savedKey: annotationKey(original) });

  const archive = empty();
  archive.core.bible = Object.fromEntries(Object.entries(records).filter(([, item]) => item));
  const merged = await combine(empty(), (await inspectBackup(await encodeBackup(archive, false))).data, 'merge', false);
  expect(annotationsFrom(merged.data.core.bible)).toEqual(annotationsFrom(records));
});

