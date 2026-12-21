import { books } from '../bible/reference';
import {
  freezeLimit, levelAt, rewardOdds, shiftDay, streakRewards, toleranceMs, xp,
  type Activity, type Day, type FreezeEntry, type GoalKind, type Observation,
  type ProgressPreferences, type ProgressState, type SavedActivity, type Targets,
} from './model';

interface Daily {
  active: boolean;
  chain: boolean;
  protected: boolean;
  reading: number;
  memory: number;
  xp: number;
}
const blankDay = (): Daily => ({ active: false, chain: false, protected: false, reading: 0, memory: 0, xp: 0 });
const keys: GoalKind[] = ['reading', 'memory'];

export function summarize(state: ProgressState, day: Day) {
  const days = new Map<Day, Daily>();
  const chapters = new Set<string>();
  const listened = new Set<string>();
  const learned = new Set<string>();
  const mastered = new Set<string>();
  const plans = new Set<string>();
  const successes = new Map<string, Day>();
  const chainSuccesses = new Map<string, Day>();
  const credited = new Set<string>();
  let reviews = 0;

  function daily(date: Day) {
    let value = days.get(date);
    if (!value) { value = blankDay(); days.set(date, value); }
    return value;
  }

  const events = Object.values(state.activities)
    .sort((a, b) => a.day.localeCompare(b.day) || a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  for (const item of events) {
    const value = daily(item.day);
    let credit: string;
    switch (item.kind) {
      case 'chapter-read':
      case 'chapter-listened':
        chapters.add(item.chapter);
        if (item.kind === 'chapter-listened') listened.add(item.chapter);
        credit = 'chapter:' + item.chapter + ':' + item.day;
        if (!credited.has(credit)) value.reading++;
        break;
      case 'verse-learned':
        learned.add(item.verse);
        credit = 'learned:' + item.verse;
        if (!credited.has(credit)) {
          value.memory++;
          value.active = true;
          if (item.streak) value.chain = true;
        }
        if (!successes.has(item.session)) successes.set(item.session, item.day);
        if (item.streak && !chainSuccesses.has(item.session)) chainSuccesses.set(item.session, item.day);
        break;
      case 'verse-mastered':
        mastered.add(item.verse);
        credit = 'mastered:' + item.verse;
        break;
      case 'scheduled-review':
        credit = 'review:' + item.verse + ':' + item.day;
        if (!credited.has(credit)) reviews++;
        if (!successes.has(item.session)) successes.set(item.session, item.day);
        if (item.streak && !chainSuccesses.has(item.session)) chainSuccesses.set(item.session, item.day);
        break;
      case 'daily-quiz':
        credit = 'quiz:' + item.day;
        break;
      case 'plan-completed':
        plans.add(item.key);
        credit = 'plan:' + item.key;
        break;
      case 'review-session':
        continue;
    }
    if (item.kind === 'chapter-read' || item.kind === 'chapter-listened' || item.kind === 'daily-quiz') {
      value.active = true;
      if (item.streak) value.chain = true;
    }
    if (!credited.has(credit)) {
      credited.add(credit);
      value.xp += xp[item.kind];
    }
  }

  for (const item of events) {
    if (item.kind !== 'review-session') continue;
    const succeeded = successes.get(item.session);
    if (succeeded && succeeded <= item.day) daily(item.day).active = true;
    const eligible = chainSuccesses.get(item.session);
    if (eligible && eligible <= item.day && item.streak) daily(item.day).chain = true;
  }
  for (const item of Object.values(state.freezes)) {
    if (item.units < 0) daily(item.day).protected = true;
  }
  for (const [date, target] of Object.entries(state.targets)) {
    const value = days.get(date);
    if (!value) continue;
    for (const key of keys) if (target[key] > 0 && value[key] >= target[key]) value.xp += xp.goal;
  }

  const today = days.get(day) ?? blankDay();
  const streak = streaks(days, day);
  const booksRead = books.filter((book) => book.chapters.every((_, index) => chapters.has(book.id + '.' + (index + 1))))
    .map((book) => book.id);
  const totalXp = [...days.values()].reduce((sum, value) => sum + value.xp, 0);
  return {
    days, today, streak, totalXp, level: levelAt(totalXp), chapters: chapters.size, listened: listened.size, listenedKeys: listened, books: booksRead,
    learned: learned.size, mastered: mastered.size, reviews, plans: plans.size,
    freezes: Math.max(0, Object.values(state.freezes).reduce((sum, item) => sum + item.units, 0)),
  };
}

export type ProgressSummary = ReturnType<typeof summarize>;

function streaks(days: Map<Day, Daily>, today: Day) {
  let previous: Day | undefined;
  let run = 0;
  let longest = 0;
  let recent: Day | undefined;
  let asOfToday = 0;
  let activeDays = 0;
  const counts = new Map<Day, number>();
  for (const [day, value] of [...days].sort(([a], [b]) => a.localeCompare(b))) {

    if (value.active) activeDays++;
    if (!value.chain && !value.protected) continue;
    if (previous !== shiftDay(day, -1)) run = 0;
    if (value.chain) run++;
    counts.set(day, run);
    longest = Math.max(longest, run);
    previous = day;
    if (day <= today) { recent = day; asOfToday = run; }
  }
  const current = recent && recent >= shiftDay(today, -1) ? asOfToday : 0;
  return { current, longest, activeDays, counts };
}

function chance(seed: string, day: Day) {
  let hash = 2166136261;
  for (const char of seed + ':' + day) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) % rewardOdds === 0;
}

export function reconcile(
  previous: ProgressState | null, candidates: Activity[], now: Observation, preferences: ProgressPreferences, seed: string,
) {
  const state: ProgressState = previous ? {
    ...previous, activities: { ...previous.activities }, withheld: { ...previous.withheld },
    freezes: { ...previous.freezes }, targets: { ...previous.targets },
  } : {
    version: 1, started: now.day, closedThrough: shiftDay(now.day, -1), highWaterMs: now.ms,
    offset: now.offset, holdDay: null, seed, autoFreeze: preferences.autoFreeze, activities: {},
    withheld: {}, freezes: {}, targets: {}, reminders: {},
  };
  const rollback = now.ms < state.highWaterMs - toleranceMs;
  let changed = !previous;
  for (const item of candidates) {
    if (state.activities[item.id] || state.withheld[item.id]) continue;
    const ms = Date.parse(item.at);
    if (!Number.isFinite(ms)) continue;
    if (rollback) {
      // Keep earlier valid records pending. Withhold records made under the suspect clock.
      if (Math.abs(ms - now.ms) <= toleranceMs) {
        state.withheld[item.id] = true;
        changed = true;
      }
      continue;
    }
    if (ms > now.ms) {
      state.withheld[item.id] = true;
    } else {
      state.activities[item.id] = { ...item, streak: !previous || item.day > state.closedThrough };
    }
    changed = true;
  }
  if (rollback) return { state, changed, rollback };
  if (now.ms - state.highWaterMs >= 60_000) { state.highWaterMs = now.ms; changed = true; }


  const dayInPriorZone = new Date(now.ms - state.offset * 60_000).toISOString().slice(0, 10);
  if (state.offset !== now.offset) {
    if (Math.abs(state.offset - now.offset) >= 120 && now.day > dayInPriorZone) state.holdDay = now.day;
    state.offset = now.offset;
    changed = true;
  }
  if (state.holdDay && now.day > state.holdDay) { state.holdDay = null; changed = true; }
  const limit = shiftDay(now.day, state.holdDay === now.day ? -2 : -1);

  const summary = summarize(state, now.day);
  let stock = Object.values(state.freezes).reduce((sum, item) => sum + item.units, 0);
  function freeze(event: FreezeEntry) {
    if (state.freezes[event.id]) return;
    state.freezes[event.id] = event;
    stock += event.units;
    changed = true;
  }
  function award(id: string, day: Day, units: number) {
    freeze({ id, day, units: Math.max(0, Math.min(units, freezeLimit - stock)) });
  }
  function recordMilestones(day: Day, run: number) {
    if (day < state.started) return;
    for (const reward of streakRewards) {
      if (run >= reward.days) award('freeze:milestone:' + reward.days, day, reward.units);
    }
    if (run >= 7 && chance(state.seed, day)) award('freeze:occasion:' + day, day, 1);
  }

  if (!previous) award('onboarding:first-completion', now.day, 1);
  let run = summary.streak.counts.get(state.closedThrough) ?? 0;
  for (let day = shiftDay(state.closedThrough, 1); day <= limit; day = shiftDay(day, 1)) {
    const activity = summary.days.get(day);
    if (activity?.chain) { run++; recordMilestones(day, run); }
    else if (run > 0 && state.autoFreeze && stock > 0) freeze({ id: 'freeze:use:' + day, day, units: -1 });
    else run = 0;
  }
  if (limit > state.closedThrough) { state.closedThrough = limit; changed = true; }

  if (summary.today.chain && now.day > state.closedThrough) {
    const preceding = state.holdDay === now.day ? summary.streak.counts.get(shiftDay(now.day, -1)) ?? 0 : run;
    recordMilestones(now.day, preceding + 1);
  }
  const targets: Targets = preferences.targets;
  if (!state.targets[now.day] && (summary.today.reading > 0 || summary.today.memory > 0) && now.day >= state.started && now.day > state.closedThrough) {
    state.targets[now.day] = { ...targets };
    changed = true;
  }
  if (state.autoFreeze !== preferences.autoFreeze) {
    state.autoFreeze = preferences.autoFreeze;
    changed = true;
  }
  return { state, changed, rollback };
}
