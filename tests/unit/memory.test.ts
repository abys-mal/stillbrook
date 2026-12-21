import { expect, test } from 'vitest';
import { fromKey } from '../../src/bible/reference';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { editionPassage } from '../../src/bible/passages';
import { assess, evaluateText, prepareExercise, removedUnits, suggestedGrade } from '../../src/memory/exercise';
import {
  addCard, deleteCollection, emptyDraft, emptyMemory, makeCard, makeSession, removeFromCollection,
  saveCollection, saveDraft, setSession, type Exercise, type Grade, type Question,
} from '../../src/memory/model';
import { addDays, cardStatus, reschedule, reviewPlan, submitGrade } from '../../src/memory/schedule';

const passage = { first: fromKey('PSA.23.1'), last: fromKey('PSA.23.2') };
const january = new Date(2027, 0, 3, 12);
const card = makeCard(passage, 'web', january);
const hiddenAnswer = (job: Question, text: string) => prepareExercise(job, text, 'stable-session:0');

test.each([
  ['web', 'en', 'Psalm 23:1–2'],
  ['cuvs', 'zh-Hans', '诗篇23章1节至2节'],
  ['cuvt', 'zh-Hant', '詩 23：1–2'],
] as const)('all seven exercise plans and answers work in %s', (translation, language, reference) => {
  const bytes = readFileSync(new URL('../../public/bible/' + translation + '.pack', import.meta.url));
  const text = editionPassage(passage, translation, language, JSON.parse(gunzipSync(bytes).toString())).text;
  const fixture = makeCard(passage, translation, january);
  for (const exercise of ['flashcard', 'blanks', 'progressive', 'hints', 'scramble', 'recall', 'reference'] as const) {
    const job: Question = { card: fixture, exercise, difficulty: 'steady' };
    const plan = hiddenAnswer(job, text);
    expect(hiddenAnswer(job, text)).toEqual(plan);
    expect(plan.units.map((unit) => unit.text).join('')).toBe(text);
    if (exercise === 'flashcard') {
      // Flashcards use a self-rating after revealing the text.
      expect(reschedule(undefined, 4, exercise, january).learnedAt).not.toBeNull();
      continue;
    }

    const draft = emptyDraft();
    draft.typed = exercise === 'reference' ? reference : text;
    if (exercise === 'blanks') {
      expect(plan.blankIds.length).toBeGreaterThan(0);
      for (const index of plan.blankIds) {
        draft.blanks[index] = plan.units[index].text;
        if (language !== 'en') expect([...draft.blanks[index]]).toHaveLength(1);
      }
    }
    if (exercise === 'progressive') {
      expect(removedUnits(plan, 3, job.difficulty).size).toBeGreaterThan(removedUnits(plan, 1, job.difficulty).size);
    }
    if (exercise === 'hints') {
      expect(plan.hints.some(({ text }) => text.includes(language === 'en' ? '…' : '·'))).toBe(true);
    }
    if (exercise === 'scramble') {
      expect(plan.pieces.map(({ id }) => id)).not.toEqual(plan.pieces.map(({ id }) => id).sort((a, b) => a - b));
      draft.arrangement = plan.pieces.map(({ id }) => id).sort((a, b) => a - b);
    }

    expect(assess(job, text, plan, draft, 'flexible', language).correct).toBe(true);
    expect(assess(job, text, plan, emptyDraft(), 'flexible', language).correct).toBe(false);
  }
});

test('strictness tolerates appropriate script, punctuation and formatting differences', () => {
  expect(evaluateText('The LORD’s way, in truth.', 'the lords way in truth', 'en', 'flexible').correct).toBe(true);
  expect(evaluateText('The LORD’s way, in truth.', "the lord's  way, in truth.", 'en', 'standard').correct).toBe(true);
  expect(evaluateText('The LORD’s way.', 'the lords way', 'en', 'standard').correct).toBe(false);
  expect(evaluateText('A B', 'a B', 'en', 'exact').correct).toBe(false);
  expect(evaluateText('A B', 'A  B', 'en', 'exact').correct).toBe(false);
  expect(evaluateText('在可安歇的水邊。', '在可安歇的 水边', 'zh-Hant', 'flexible').correct).toBe(true);
  expect(evaluateText('在可安歇的水邊。', '在可安歇的水边。', 'zh-Hant', 'standard').correct).toBe(false);
  expect(evaluateText('the path is clear', 'the road is clear', 'en', 'flexible')).toEqual({
    correct: false, score: .75, missing: ['path'], extra: ['road'],
  });
  expect(evaluateText('青草地上', '青菜地上', 'zh-Hans', 'flexible').missing).toEqual(['草']);
  expect(suggestedGrade({ correct: false, score: .96, missing: ['word'], extra: [] })).toBe(3);
});

test('SM-2 intervals, lapse recovery and mastery use stable calendar days', () => {
  expect(addDays('2028-02-28', 2)).toBe('2028-03-01');
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  let record = reschedule(undefined, 4, 'flashcard', january);
  expect(record).toMatchObject({ interval: 1, repetitions: 1, due: '2027-01-04', ease: 2.5, introducedDay: '2027-01-03' });
  record = reschedule(record, 4, 'blanks', new Date(2027, 0, 4, 12));
  expect(record).toMatchObject({ interval: 6, repetitions: 2, due: '2027-01-10' });
  record = reschedule(record, 4, 'recall', new Date(2027, 0, 10, 12));
  expect(record.interval).toBe(15);
  record = reschedule(record, 4, 'reference', new Date(2027, 0, 25, 12));
  expect(record.interval).toBe(38);
  expect(cardStatus(record)).toBe('mastered');
  expect(record.masteredAt).not.toBeNull();
  const lapse = reschedule(record, 1, 'recall', new Date(2027, 2, 4, 12));
  expect(lapse).toMatchObject({ repetitions: 0, interval: 1, lapses: 1, recallPasses: 0, masteredAt: record.masteredAt });
  expect(lapse.ease).toBeLessThan(record.ease);
  expect(cardStatus(lapse)).toBe('learning');
});

test('due difficult cards are ordered ahead of new cards and daily introductions are limited', () => {
  const another = makeCard(passage, 'cuvt', january);
  const fresh = makeCard({ first: fromKey('JHN.3.16'), last: fromKey('JHN.3.16') }, 'web', january);
  const other = makeCard(passage, 'kjv', january);
  let state = emptyMemory();
  for (const item of [card, another, fresh, other]) state = addCard(state, item)!.data;
  state.schedules[card.id] = reschedule(undefined, 5, 'flashcard', january);
  state.schedules[another.id] = reschedule(undefined, 1, 'flashcard', january);
  expect(reviewPlan(state, 1, january).queue).toEqual([]);
  const tomorrow = reviewPlan(state, 1, new Date(2027, 0, 4, 12));
  expect(tomorrow.due).toBe(2);
  expect(tomorrow.newAvailable).toBe(1);
  expect(tomorrow.queue.map((job) => job.card.id).slice(0, 2)).toEqual([another.id, card.id]);
  expect(tomorrow.queue[0].difficulty).toBe('gentle');
  expect(tomorrow.queue).toHaveLength(3);
});

test('saves translation-specific ranges once and removes memberships without deleting cards', () => {
  let state = saveCollection(emptyMemory(), 'private', '  Morning  readings  ').data;
  state = addCard(state, card, 'private')!.data;
  expect(addCard(state, card, 'private')).toBeNull();
  const chinese = makeCard(passage, 'cuvs', january);
  state = addCard(state, chinese, 'private')!.data;
  expect(chinese.id).not.toBe(card.id);
  expect(Object.keys(state.cards)).toHaveLength(2);
  expect(state.collections.private.cards).toEqual([card.id, chinese.id]);
  expect(() => saveCollection(state, 'other', 'Morning readings')).toThrow('duplicate-collection-name');
  state = removeFromCollection(state, 'private', card.id)!.data;
  state = deleteCollection(state, 'private')!.data;
  expect(Object.keys(state.cards)).toHaveLength(2);
});

test('one grade consumes one cursor and produces stable, guided-only Phase 4 events', () => {
  let state = addCard(emptyMemory(), card)!.data;
  const initial = makeSession('guided', [{ card, exercise: 'flashcard', difficulty: 'gentle' }], 'flexible', january);
  state = setSession(state, initial);
  const graded = submitGrade(state, 'guided', initial, 4, january)!;
  expect(graded.events.map(({ type }) => type)).toEqual(['verse-learned', 'review-session-completed']);
  expect(graded.events[0]).toMatchObject({ id: card.id + ':learned', passage, translation: 'web', schemaVersion: 1 });
  expect(submitGrade(graded.data, 'guided', initial, 5, january)).toBeNull();
  expect(saveDraft(graded.data, 'guided', initial, emptyDraft())).toBeNull();

  const practice = makeSession('practice', [{ card, exercise: 'recall', difficulty: 'steady' }], 'exact', january);
  const unscored = setSession(graded.data, practice);
  const practiceDone = submitGrade(unscored, 'practice', practice, 5, january)!;
  expect(practiceDone.data.schedules).toEqual(graded.data.schedules);
  expect(practiceDone.events).toEqual([]);

  let next = graded.data;
  let lastTypes: string[] = [];
  for (const [day, exercise, grade] of [
    [4, 'blanks', 4], [10, 'recall', 4], [25, 'reference', 4],
  ] as [number, Exercise, Grade][]) {
    const now = new Date(2027, 0, day, 12);
    const due = makeSession('guided', [{ card, exercise, difficulty: 'challenge' }], 'flexible', now);
    const completed = submitGrade(setSession(next, due), 'guided', due, grade, now)!;
    next = completed.data;
    lastTypes = completed.events.map(({ type }) => type);
  }
  expect(lastTypes).toEqual(['scheduled-review-completed', 'verse-mastered', 'review-session-completed']);
});

test('reference recall needs a verse, with shorthand for books that have one chapter', () => {
  const verse = { first: fromKey('PSA.23.1'), last: fromKey('PSA.23.1') };
  const job: Question = { card: makeCard(verse, 'cuvt', january), exercise: 'reference', difficulty: 'steady' };
  const plan = hiddenAnswer(job, '耶和華是我的牧者。');
  expect(assess(job, '', plan, { ...emptyDraft(), typed: '詩篇23章' }, 'exact', 'zh-Hant')).toMatchObject({ correct: false, reference: { book: true, chapter: true, range: false } });
  expect(assess(job, '', plan, { ...emptyDraft(), typed: '诗篇23章1节' }, 'exact', 'zh-Hant').correct).toBe(true);

  const jude = { first: fromKey('JUD.1.5'), last: fromKey('JUD.1.5') };
  const shorthand: Question = { ...job, card: makeCard(jude, 'web', january) };
  expect(assess(shorthand, '', plan, { ...emptyDraft(), typed: 'Jude 5' }, 'standard', 'en').correct).toBe(true);
});

test('repeated correct reviews restore challenging exercises after a run of lapses', () => {
  const state = addCard(emptyMemory(), card)!.data;
  let date = january;

  function gradeNext(grade: Grade) {
    const [job] = reviewPlan(state, 1, date).queue;
    const record = reschedule(state.schedules[card.id], grade, job.exercise, date);
    state.schedules[card.id] = record;
    date = new Date(record.due + 'T12:00:00');
    return { job, record };
  }

  gradeNext(1);
  gradeNext(1);
  expect(gradeNext(1).record.ease).toBe(1.3);

  for (let attempt = 0; attempt < 3; attempt++) {
    expect(gradeNext(4).job.difficulty).toBe('gentle');
  }

  const recovered = gradeNext(1);
  expect(recovered.job.difficulty).toBe('challenge');
  expect(recovered.record).toMatchObject({ ease: 1.3, repetitions: 0, interval: 1 });
  expect(reviewPlan(state, 1, date).queue[0].difficulty).toBe('gentle');
});
