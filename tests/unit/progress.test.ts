import { expect, test } from 'vitest';
import { qualificationKey } from '../../src/bible/records';
import { makeCard } from '../../src/memory/model';
import { achievements } from '../../src/progress/achievements';
import { reconcile, summarize } from '../../src/progress/ledger';
import { levelAt, observe, shiftDay, type Activity, type Day, type ProgressPreferences, type ProgressState } from '../../src/progress/model';
import { fromSources } from '../../src/progress/sources';

const options: ProgressPreferences = { autoFreeze: true, targets: { reading: 1, memory: 1 } };
const at = (day: Day) => day + 'T12:00:00.000Z';
const reading = (day: Day, chapter = 'JHN.3') => ({
  id: 'qualification:' + chapter + ':' + day, day, at: at(day), kind: 'chapter-read' as const, chapter,
});
const memory = (kind: 'verse-learned' | 'scheduled-review' | 'verse-mastered', day: Day, id: string): Activity => ({
  id, day, at: at(day), kind, verse: 'JHN.3.16', session: 'session',
});
const sync = (day: Day, previous: ProgressState | null, events: Activity[] = [], prefs = options) =>
  reconcile(previous, events, observe(new Date(at(day)), 0), prefs, 'test-108');
const first = '2027-01-04';

test('one unified streak counts each active day once and grants an idempotent starter freeze', () => {
  const read = reading(first);
  const learned = memory('verse-learned', first, 'learn');
  const firstPass = sync(first, null, [read, read, learned]);
  const next = sync(first, firstPass.state, [read, learned]);
  expect(next.changed).toBe(false);
  expect(summarize(next.state, first)).toMatchObject({
    streak: { current: 1, longest: 1, activeDays: 1 }, freezes: 1, totalXp: 50,
    today: { active: true, reading: 1, memory: 1 },
  });
  expect(Object.keys(next.state.freezes)).toEqual(['onboarding:first-completion']);
});

test('midnight grace, freeze consumption, and expiration preserve active-day totals', () => {
  let state = sync(first, null, [reading(first)]).state;
  const tomorrow = '2027-01-05';
  state = sync(tomorrow, state).state;
  expect(summarize(state, tomorrow)).toMatchObject({ freezes: 1, streak: { current: 1 } });
  state = sync('2027-01-06', state).state;
  expect(summarize(state, '2027-01-06')).toMatchObject({ freezes: 0, streak: { current: 1, activeDays: 1 } });
  expect(summarize(state, '2027-01-06').days.get(tomorrow)).toMatchObject({ protected: true, active: false });
  state = sync('2027-01-07', state).state;
  expect(summarize(state, '2027-01-07').streak).toMatchObject({ current: 0, longest: 1, activeDays: 1 });
  state = sync('2027-01-07', state, [reading('2027-01-06')]).state;
  expect(summarize(state, '2027-01-07').streak).toMatchObject({ current: 0, activeDays: 2 });
  expect(Object.keys(state.freezes)).toHaveLength(2);
});

test('an opted-out miss cannot be protected by turning automatic freezes on later', () => {
  const disabled = { ...options, autoFreeze: false };
  let state = sync(first, null, [reading(first)], disabled).state;
  state = sync('2027-01-06', state).state;
  state = sync('2027-01-07', state, [reading('2027-01-07')]).state;
  const view = summarize(state, '2027-01-07');
  expect(view).toMatchObject({ freezes: 1, streak: { current: 1, longest: 1, activeDays: 2 } });
  expect(Object.keys(state.freezes)).toEqual(['onboarding:first-completion']);
});

test('milestone and rare rewards are capped, deterministic and never rerolled', () => {
  let state: ProgressState | null = null;
  for (let i = 0; i < 130; i++) {
    const day = shiftDay(first, i);
    state = sync(day, state, [reading(day)]).state;
  }
  const day = shiftDay(first, 129);
  const view = summarize(state!, day);
  expect(view).toMatchObject({ freezes: 3, streak: { current: 130, longest: 130 } });
  expect(state!.freezes['freeze:milestone:7']).toBeDefined();
  expect(state!.freezes['freeze:milestone:30']).toBeDefined();
  expect(state!.freezes['freeze:milestone:100']).toMatchObject({ units: 0 });
  expect(state!.freezes['freeze:occasion:2027-01-15']).toMatchObject({ day: '2027-01-15' });
  expect(sync(day, state).changed).toBe(false);
  expect(achievements.filter((item) => item.earned(view)).map((item) => item.id)).toEqual([
    'streak-7', 'streak-30', 'streak-100', 'active-100',
  ]);
});

test('chapter, translation-independent Memory and future activity credits deduplicate', () => {
  const chapter = reading(first, 'JUD.1');
  const listened: Activity = { ...chapter, kind: 'chapter-listened', id: 'audio-01' };
  const noGoals = { autoFreeze: true, targets: { reading: 0, memory: 0 } };
  const firstDay = sync(first, null, [
    chapter, listened, memory('verse-learned', first, 'en'), memory('verse-learned', first, 'zh'),
    memory('verse-mastered', first, 'en:mastered'), memory('verse-mastered', first, 'zh:mastered'),
    memory('scheduled-review', first, 'r1'), memory('scheduled-review', first, 'r2'),
  ], noGoals);
  expect(summarize(firstDay.state, first)).toMatchObject({
    totalXp: 60, chapters: 1, books: ['JUD'], learned: 1, mastered: 1, reviews: 1,
  });
  const day = shiftDay(first, 1);
  const plan: Activity = { id: 'plan-first', kind: 'plan-completed', key: 'plan', day, at: at(day) };
  const quiz: Activity = { id: 'quiz-first', kind: 'daily-quiz', key: 'daily', day, at: at(day) };
  const result = summarize(sync(day, firstDay.state, [plan, { ...plan, id: 'plan-repeat' }, quiz, { ...quiz, id: 'quiz-repeat' }], noGoals).state, day);
  expect(result).toMatchObject({ plans: 1, totalXp: 125, level: { level: 2, earned: 25 }, streak: { current: 2 } });
  expect(achievements.find((award) => award.id === 'plan')?.earned(result)).toBe(true);
  expect(achievements.find((award) => award.id === 'first-book')?.earned(result)).toBe(true);
  expect(levelAt(99).level).toBe(1);
  expect(levelAt(100)).toEqual({ level: 2, earned: 0, requirement: 125 });
  expect(levelAt(225).level).toBe(3);
});

test('a scheduled session needs a successful review before it can mark a day active', () => {
  const complete: Activity = { id: 'session:complete', day: first, at: at(first), kind: 'review-session', session: 'session' };
  const initial = sync(first, null, [complete]);
  expect(summarize(initial.state, first).today.active).toBe(false);
  const next = sync(first, initial.state, [memory('scheduled-review', first, 'success')]);
  expect(summarize(next.state, first)).toMatchObject({ totalXp: 5, streak: { current: 1, activeDays: 1 } });
});

test('daily goals lock at the first relevant activity and each reward is earned once', () => {
  const harder = { autoFreeze: true, targets: { reading: 2, memory: 0 } };
  let state = sync(first, null, [reading(first)], harder).state;
  state = sync(first, state, [reading(first)], options).state;
  expect(summarize(state, first).totalXp).toBe(10);
  state = sync(first, state, [reading(first, 'JHN.4')], options).state;
  expect(summarize(state, first).totalXp).toBe(30);
  expect(sync(first, state, [reading(first, 'JHN.4')], options).changed).toBe(false);
  expect(state.targets[first]).toEqual(harder.targets);
});

test('rolling back the clock withholds new records without closing days or enabling rerolls', () => {
  const start = sync('2027-01-06', null, [reading('2027-01-06')]);
  const attempted = reading(first);
  const rolled = sync(first, start.state, [attempted]);
  expect(rolled.rollback).toBe(true);
  expect(rolled.state.closedThrough).toBe(start.state.closedThrough);
  expect(rolled.state.withheld[attempted.id]).toBe(true);
  const restored = sync('2027-01-06', rolled.state, [attempted, reading('2027-01-07')]);
  expect(restored.rollback).toBe(false);
  expect(summarize(restored.state, '2027-01-06')).toMatchObject({ chapters: 1, streak: { activeDays: 1 }, freezes: 1 });
  expect(Object.keys(restored.state.withheld)).toHaveLength(2);
});

test('DST uses calendar days and timezone travel never reopens previously closed dates', () => {
  const eve = observe(new Date('2027-03-13T23:00:00Z'), 480);
  const readingDay = reading(eve.day);
  const next = observe(new Date('2027-03-15T07:05:00Z'), 420);
  let state = reconcile(null, [readingDay], eve, options, 'seed').state;
  state = reconcile(state, [], next, options, 'seed').state;
  expect(next.day).toBe('2027-03-15');
  expect(state.freezes['freeze:use:2027-03-14']).toBeDefined();
  const westward = observe(new Date('2027-03-15T07:30:00Z'), 600);
  expect(westward.day).toBe('2027-03-14');
  const traveled = reconcile(state, [], westward, options, 'seed');
  expect(traveled.rollback).toBe(false);
  expect(traveled.state.closedThrough).toBe('2027-03-14');
  expect(Object.keys(traveled.state.freezes)).toHaveLength(2);
});

test('legacy and offset-aware outbox inputs are validated and failed reviews earn nothing', () => {
  const ref = { book: 'JHN', chapter: 3, verse: 1 };
  const passage = { first: { ...ref, verse: 16 }, last: { ...ref, verse: 17 } };
  const card = makeCard(passage, 'web', new Date(at(first)));
  const common = { schemaVersion: 1, occurredAt: at(first), localDay: first, sessionId: 'session',
    passage, translation: card.translation, cardId: card.id };
  const chapters = {
    [qualificationKey(ref, first)]: { ref, at: at(first), localDay: first, method: 'estimated-reading', activeSeconds: 20 },
    'manual:JHN.3': { ref, at: at(first), read: true },
    [qualificationKey(ref, '2027-01-05')]: { ref, at: at(first), localDay: '2027-01-05',
      offsetMinutes: 300, method: 'estimated-reading', activeSeconds: 60 },
  };
  const events = fromSources({ chapters, memory: [
    { ...common, id: card.id + ':learned', grade: 4, type: 'verse-learned' },
    { ...common, id: 'session:0:review', grade: 1, type: 'scheduled-review-completed' },
    { ...common, id: 'session:1:review', grade: 4, type: 'scheduled-review-completed' },
    { ...common, id: 'wrong-mastered', grade: 4, type: 'verse-mastered' },
    { ...common, id: 'session:complete', reviewedCards: 2, type: 'review-session-completed' },
  ] });
  expect(events.map((item) => item.kind)).toEqual(['chapter-read', 'verse-learned', 'scheduled-review', 'review-session']);
});

test('westward travel preserves all-time activity and eastward travel gives the preceding day a grace period', () => {
  let state = sync(first, null, [reading(first)]).state;
  const eastward = observe(new Date('2027-01-05T14:30:00Z'), -600);
  expect(eastward.day).toBe('2027-01-06');
  state = reconcile(state, [], eastward, options, 'seed').state;
  expect(state.closedThrough).toBe(first);
  expect(Object.keys(state.freezes)).toHaveLength(1);
  state = sync('2027-01-06', state, [reading('2027-01-05')]).state;
  expect(summarize(state, '2027-01-06').streak.longest).toBe(2);

  const third = observe(new Date('2027-01-07T01:00:00Z'), 0);
  const thirdActivity = { ...reading(third.day), at: new Date(third.ms).toISOString() };
  state = reconcile(state, [thirdActivity], third, options, 'seed').state;
  const westward = observe(new Date('2027-01-07T02:00:00Z'), 480);
  expect(westward.day).toBe('2027-01-06');
  state = reconcile(state, [], westward, options, 'seed').state;
  expect(summarize(state, westward.day).streak).toMatchObject({ activeDays: 3, longest: 3 });
});
