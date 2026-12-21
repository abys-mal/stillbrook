import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { chapterKey, maxVerse, verseKey } from '../../src/bible/reference';
import { fromSources } from '../../src/progress/sources';
import catalog from '../../src/resources/content-manifest.json';
import { themes } from '../../src/resources/collections';
import { chaptersOf, emptyResources, pausePlan, scheduleDay, toPassage, validPassage, type Enrollment } from '../../src/resources/model';
import { plans } from '../../src/resources/plans';
import { dailyQuestions, isCorrect, questions } from '../../src/resources/quizzes';
import { eligiblePlanEvents, proofFor } from '../../src/resources/service';

const clock = new Date('2027-08-20T14:00:00.000Z');
const baseline: Enrollment = {id:'test', definition:'acts-28', start:'2027-08-01', createdAt:'2027-08-01T10:00:00.000Z',
  pausedOn:null, pauseDays:0, completed:[]};
const local = (file: string) => new URL('../../public/' + file, import.meta.url);

test('preset schedules cover full canonical chapters and theme passages are valid', () => {
  expect(plans).toHaveLength(catalog.datasets.plans.count);
  expect(themes).toHaveLength(catalog.datasets.collections.count);
  expect(new Set(themes.map((item) => item.id)).size).toBe(themes.length);
  for (const item of [...plans.flatMap((item) => item.days), ...themes.map((item) => item.passages)]) {
    expect(item.length).toBeGreaterThan(0);
    expect(item.every(validPassage)).toBe(true);
  }
  for (const [id, dayCount, chapterCount] of [
    ['bible-year',365,1189],['chronological-year',365,1189],['nt-90',90,260],['psalms-30',30,150],['proverbs-31',31,31],['jonah-four',4,4],
  ] as const) {
    const plan = plans.find((item) => item.id === id)!;
    const chapters = plan.days.flat(1).flatMap(chaptersOf).map(chapterKey);
    expect(plan.days).toHaveLength(dayCount);
    expect(chapters).toHaveLength(chapterCount);
    expect(new Set(chapters).size).toBe(chapterCount);
  }
  expect(toPassage('Psalm 117').last.verse).toBe(2);
  expect(() => toPassage('Psalm 222')).toThrow();
});

test('plan pauses shift the schedule and proof gates a single reward per preset', () => {
  const pause = pausePlan(baseline, '2027-08-04');
  expect(scheduleDay(pause, '2027-08-12', 28)).toBe(3);
  expect(scheduleDay(pausePlan(pause, '2027-08-09'), '2027-08-09', 28)).toBe(3);
  const data = emptyResources();
  data.enrollments.test = baseline;
  const manual = {...data, enrollments:{test:{...baseline, completed:Array.from({ length:28 }, (_, index) => index)}}};
  expect(eligiblePlanEvents(manual, [], clock)).toBeNull();
  const facts = Array.from({length: 28}, (_, day) => ({
    chapter:'ACT.' + (day+1), day:'2027-08-17', at:'2027-08-17T14:00:00.000Z',
  }));
  expect(proofFor(baseline, facts.slice(1), '2027-08-20').filter(Boolean)).toHaveLength(27);
  expect(proofFor({...baseline, createdAt:'2027-08-18T12:00:00.000Z'}, facts, '2027-08-20').some(Boolean)).toBe(false);
  expect(eligiblePlanEvents({...data, enrollments:{test:pause}}, facts, clock)).toBeNull();
  const finished = eligiblePlanEvents(data, facts, clock)!;
  const reward = fromSources({chapters:{}, memory:[], resources:finished.events});
  expect(reward).toMatchObject([{ id:'resource:plan-completed:acts-28', kind:'plan-completed', key:'acts-28' }]);
  expect(eligiblePlanEvents(finished, facts, clock)).toBeNull();
  expect(fromSources({chapters:{}, memory:[], resources:{ bad:{...Object.values(finished.events)[0], id:'bad'} }})).toEqual([]);
});

test('quiz bank is bilingual with valid answers and references, with a stable mixed daily challenge', () => {
  expect(new Set(questions.map((item) => item.id)).size).toBe(questions.length);
  expect(questions).toHaveLength(catalog.datasets.quizzes.legacy);
  expect(new Set(questions.map((item) => item.kind)).size).toBe(6);
  const web = JSON.parse(gunzipSync(readFileSync(local('bible/web.pack'))).toString('utf8'));
  const cuv = JSON.parse(gunzipSync(readFileSync(local('bible/cuvs.pack'))).toString('utf8'));
  function verse(edition: typeof web, refs: (typeof questions)[number]['refs']) {
    return refs.flatMap((range) => range.first.book === range.last.book
      ? edition[range.first.book].slice(range.first.chapter - 1, range.last.chapter).flatMap((chapter: string[][], index: number) => {
        const chapterNo = range.first.chapter + index;
        const start = chapterNo === range.first.chapter ? range.first.verse : 1;
        const end = chapterNo === range.last.chapter ? range.last.verse : maxVerse(range.last.book, chapterNo);
        return chapter.filter((row) => Number(String(row[0]).split('-')[0]) >= start && Number(String(row[0]).split('-')[0]) <= end)
          .map((row) => row[1]);
      }) : []).join(' ');
  }
  for (const item of questions) {
    expect(item.refs.every(validPassage), item.id).toBe(true);
    expect(verse(web, item.refs), item.refs.map((range) => verseKey(range.first)).join(';')).not.toBe('');
    expect([item.prompt, item.explanation, ...item.options].every((row) => row.every((text) => text.trim())), item.id).toBe(true);
    expect(item.answer.every((index) => index >= 0 && index < item.options.length), item.id).toBe(true);
    expect(isCorrect(item, item.answer)).toBe(true);
    expect(isCorrect(item, [])).toBe(false);
    if (item.kind === 'missing') {
      const answer = item.options[item.answer[0]];
      expect(verse(web,item.refs).toLowerCase(), item.id).toContain(answer[0].toLowerCase());
      expect(verse(cuv,item.refs), item.id).toContain(answer[1]);
    }
  }
  const day = '2027-08-20';
  const daily = dailyQuestions(day);
  expect(daily).toHaveLength(5);
  expect(new Set(daily.map((item) => item.kind)).size).toBe(5);
  expect(dailyQuestions(day)).toEqual(daily);
  expect(dailyQuestions('2027-08-21').map((item) => item.id)).not.toEqual(daily.map((item) => item.id));
  const recent = new Set(daily.map(({ id }) => id));
  expect(dailyQuestions(day, questions, recent).every(({ id }) => !recent.has(id))).toBe(true);
});

test('published hymn files match the pinned manifest and paired text identifiers', () => {
  const manifest = JSON.parse(readFileSync(local('resources/hymns.manifest.json'),'utf8'));
  const { hymns } = JSON.parse(readFileSync(local('resources/hymns.json'),'utf8'));
  expect(manifest.version).toBe(1);
  expect(hymns.filter((h: {language: string}) => h.language === 'en')).toHaveLength(manifest.counts.en);
  expect(hymns.filter((h: {language: string}) => h.language !== 'en')).toHaveLength(manifest.counts.zh);
  expect(new Set(hymns.map((h: {id: string}) => h.id)).size).toBe(hymns.length);
  for (const [file, hash] of Object.entries(manifest.files)) {
    expect(createHash('sha256').update(readFileSync(local('resources/' + file))).digest('hex'), file).toBe(hash);
  }
  for (const hymn of hymns) {
    expect(hymn.source).toMatch(/^https:\/\//);
    expect(hymn.rights.toLowerCase()).toContain('public domain');
    expect(hymn.verses.length).toBeGreaterThan(1);
    if (hymn.related) expect(hymns.find((item: {id: string}) => item.id === hymn.related)?.related).toBe(hymn.id);
  }
});
