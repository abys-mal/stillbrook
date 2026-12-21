import { expect, test } from 'vitest';
import { fromKey, maxVerse } from '../../src/bible/reference';
import { empty, encodeBackup, inspectBackup } from '../../src/data/format';
import { combine } from '../../src/data/merge';
import { emptyMemory, makeCard, makeSession, setSession, type Grade, type MemoryEvent } from '../../src/memory/model';
import { submitGrade } from '../../src/memory/schedule';
import { reconcile, summarize } from '../../src/progress/ledger';
import { observe } from '../../src/progress/model';
import { fromSources } from '../../src/progress/sources';
import { emptyResources, recordEvent, type QuizSession } from '../../src/resources/model';

const date = new Date('2026-12-09T18:00:00.000Z');
const civil = observe(date);
const refs = Array.from({ length: 30 }, (_, i) => fromKey('PSA.' + (i + 1) + '.1'))
  .flatMap((chapter) => Array.from({ length: maxVerse(chapter.book, chapter.chapter) }, (_, i) => ({ ...chapter, verse: i + 1 })));

test.each([100, 101, 350])('E1-03 preserves the exact practice queue and draft of %i questions through export, restore and merge', async (count) => {
  const data = empty();
  const cards = refs.slice(0, count).map((first) => makeCard({ first, last: first }, 'web', date));
  const practice = makeSession('practice', cards.map((card) => ({ card, exercise: 'recall', difficulty: 'steady' })), 'standard', date);
  Object.assign(practice, { index: count - 1, correct: count - 2,
    draft: { ...practice.draft, typed: 'Keep this draft', stage: 2, checked: true } });
  data.core.memory = setSession({ ...emptyMemory(), cards: Object.fromEntries(cards.map((card) => [card.id, card])) }, practice);
  const inspected = (await inspectBackup(await encodeBackup(data, false))).data;
  expect(inspected.core.memory?.sessions.practice).toEqual(practice);
  for (const mode of ['restore', 'merge'] as const) {
    const transferred = (await combine(empty(), inspected, mode, false)).data;
    expect((await inspectBackup(await encodeBackup(transferred, false))).data.core.memory?.sessions.practice).toEqual(practice);
  }
});

function quiz(items: string[], answers: number[][], done = false) {
  const archive = empty();
  const attempt: QuizSession = { id: 'daily-' + civil.day, day: civil.day, items, answers,
    startedAt: new Date(+date - 9000).toISOString(), ...(done ? { finishedAt: date.toISOString() } : {}) };
  const event = recordEvent('daily-quiz', civil.day, date);
  archive.core.resources = { ...emptyResources(), daily: { [civil.day]: attempt }, events: done ? { [event.id]: event } : {} };
  return archive;
}

test('E1-05 a completed quiz survives both transfer directions and repeated imports with one reward', async () => {
  const items = ['quiz-a', 'quiz-b', 'quiz-c', 'quiz-d', 'quiz-e'];
  const partial = quiz(items, [[0]]);
  const completed = quiz(items, [[0], [1], [2], [0], [1]], true);
  for (const [left, right] of [[partial, completed], [completed, partial]]) {
    const result = (await combine(left, right, 'merge', false)).data;
    expect(result.core.resources?.daily[civil.day]).toEqual(completed.core.resources!.daily[civil.day]);
    const importedAgain = (await combine(result, completed, 'merge', false)).data;
    const facts = fromSources({ chapters: {}, memory: [], resources: importedAgain.core.resources!.events });
    expect(facts).toHaveLength(1);
    const resultProgress = reconcile(null, facts, civil, { autoFreeze: false, targets: { reading: 0, memory: 0 } }, 'test').state;
    expect(summarize(resultProgress, civil.day).totalXp).toBe(15);
  }
  expect((await combine(completed, partial, 'restore', false)).data.core.resources?.daily[civil.day]?.answers).toHaveLength(5);
});

test('E1-05 picks the furthest compatible checkpoint and resolves divergent attempts deterministically', async () => {
  const items = ['quiz-a', 'quiz-b', 'quiz-c', 'quiz-d', 'quiz-e'];
  const short = quiz(items, [[0]]);
  const longer = quiz(items, [[0], [1], [2]]);
  expect((await combine(short, longer, 'merge', false)).data.core.resources?.daily[civil.day]?.answers).toEqual([[0], [1], [2]]);
  for (const other of [quiz(items, [[1], [0], [1]]), quiz([...items].reverse(), [[2], [1], [0]])]) {
    const left = (await combine(longer, other, 'merge', false)).data.core.resources?.daily[civil.day];
    const right = (await combine(other, longer, 'merge', false)).data.core.resources?.daily[civil.day];
    expect(left).toEqual(right);
    expect([longer.core.resources!.daily[civil.day], other.core.resources!.daily[civil.day]]).toContainEqual(left);
  }
});

test('E1-06 a historical first mastery at grade 3 credits 25 XP once per canonical verse', async () => {
  const range = { first: fromKey('PSA.23.1'), last: fromKey('PSA.23.3') };
  let memory = emptyMemory();
  const outbox: MemoryEvent[] = [];
  for (const translation of ['web', 'cuvt'] as const) {
    const card = makeCard(range, translation, date);
    const grades: Grade[] = [4, 4, 4, 3, 4];
    const exercises = ['cumulative', 'recall', 'reference', 'recall', 'recall'] as const;
    for (const [i, grade] of grades.entries()) {
      const now = i ? new Date(memory.schedules[card.id].due + 'T18:00:00Z') : date;
      const session = { ...makeSession('guided', [{ card, exercise: exercises[i], difficulty: 'challenge' }], 'standard', now), id: translation + '-' + i };
      const next = submitGrade(setSession(memory, session), 'guided', { id: session.id, index: 0 }, grade, now)!;
      outbox.push(...next.events);
      memory = next.data;
    }
  }
  const mastery = outbox.filter(({ type }) => type === 'verse-mastered');
  expect(mastery.map(({ grade }) => grade)).toEqual([3, 3]);
  const old = empty(), archive = empty();
  archive.core.memory = memory;
  archive.core.memoryEvents = Object.fromEntries(mastery.map((event) => [event.id, event]));
  const inspected = (await inspectBackup(await encodeBackup(archive, false))).data;
  const merged = (await combine((await combine(old, inspected, 'merge', false)).data, inspected, 'merge', false)).data;
  const facts = fromSources({ chapters: {}, memory: Object.values(merged.core.memoryEvents) });
  expect(facts).toHaveLength(2);
  const after = observe(new Date('2028-12-09T18:00:00.000Z'));
  const preferences = { autoFreeze: false, targets: { reading: 0, memory: 0 } };
  const first = reconcile(null, facts, after, preferences, 'test').state;
  const replay = reconcile(first, facts, after, preferences, 'test').state;
  expect(summarize(replay, after.day)).toMatchObject({ mastered: 1, totalXp: 25 });
});

