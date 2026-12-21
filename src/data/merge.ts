import { emptyMemory, type MemoryState, type Schedule } from '../memory/model';
import { emptyResources, type QuizSession, type ResourceData, type ResourceEvent } from '../resources/model';
import { freezeLimit, type ProgressState } from '../progress/model';
import { fromSources } from '../progress/sources';
import { checksum, stable, type Core, type Personal, type Rows } from './format';

const union = <T>(left: readonly T[], right: readonly T[]) => [...new Set([...left, ...right])];
const keep = <T>(local: Rows<T>, incoming: Rows<T>) => ({ ...incoming, ...local });
const when = (item: unknown, field: string) => String((item as Rows | null)?.[field] ?? '');
const latest = <T>(local: Rows<T>, incoming: Rows<T>, field: string) => {
  const next = { ...local };
  for (const [id, row] of Object.entries(incoming)) {
    if (!next[id] || when(row, field) > when(next[id], field)) next[id] = row;
  }
  return next;
};
type Count = { copies: number };
async function preserve<T extends { id: string }>(local: Rows<T>, incoming: Rows<T>, count: Count, merge?: (now: T, next: T) => T | undefined) {
  const result = { ...local };
  const renamed: Rows<string> = {};
  for (const [id, row] of Object.entries(incoming)) {
    const prior = result[id];
    if (!prior) { result[id] = row; continue; }
    if (stable(prior) === stable(row)) continue;
    const combined = merge?.(prior, row);
    if (combined) { result[id] = combined; continue; }
    const copy = id.split('-import-')[0].slice(0, 116) + '-import-' + (await checksum(stable({ ...row, id: undefined }))).slice(0, 24);
    renamed[id] = copy;
    if (!result[copy]) { result[copy] = { ...row, id: copy }; count.copies++; }
  }
  return { result, renamed };
}

function chapterFacts(rows: Core['bible']) {
  return Object.fromEntries(Object.entries(rows).filter(([id]) => id.startsWith('qualification:') || id.startsWith('listen:')));
}

async function mergeBible(local: Core['bible'], incoming: Core['bible'], count: Count) {
  const next = latest(local, incoming, 'at');
  for (const [id, row] of Object.entries(incoming)) {
    if (!id.startsWith('annotation:') || !local[id]) continue;
    const a = local[id] as Rows;
    const b = row as Rows;
    if (stable(a) === stable(b)) continue;
    next[id] = { ...a, bookmarked: !!a.bookmarked || !!b.bookmarked, note: a.note || b.note, color: a.color || b.color };
    if (a.note && b.note && a.note !== b.note || a.color && b.color && a.color !== b.color) {
      const copy = id.split('~')[0] + '~' + (await checksum(stable(row))).slice(0, 20);
      if (!next[copy]) { next[copy] = row; count.copies++; }
    }
  }
  // A reading position is a device preference during a merge.
  if (local.position) next.position = local.position;
  return next;
}

async function mergeMemory(local: MemoryState | null, incoming: MemoryState | null, count: Count): Promise<MemoryState | null> {
  if (!local || !incoming) return local ?? incoming;
  const a = local ?? emptyMemory(), b = incoming ?? emptyMemory();
  const collections = await preserve(a.collections, b.collections, count, (old, added) =>
    old.name === added.name ? { ...old, cards: union(old.cards, added.cards) } : undefined);
  const schedules = latest(a.schedules, b.schedules, 'reviewedAt');
  for (const [id, candidate] of Object.entries(b.schedules)) {
    const held: Schedule | undefined = a.schedules[id];
    if (held && candidate.reviewedAt === held.reviewedAt && candidate.attempts > held.attempts) schedules[id] = candidate;
  }
  return { ...a, cards: keep(a.cards, b.cards), collections: collections.result, schedules,
    ...(a.practiceEvidence || b.practiceEvidence ? { practiceEvidence: latest(a.practiceEvidence ?? {}, b.practiceEvidence ?? {}, 'at') } : {}),
    sessions: { guided: a.sessions.guided ?? b.sessions.guided, practice: a.sessions.practice ?? b.sessions.practice } };
}

// An outbox event with the same ID can predate that device's own reconciliation.
function preserveAcceptedProof(local: Core, incoming: Core, merged: Core) {
  const accepted = keep(local.progress?.activities ?? {}, incoming.progress?.activities ?? {});
  for (const [id, event] of Object.entries(incoming.memoryEvents)) {
    const credit = accepted['memory:' + id];
    const current = merged.memoryEvents[id];
    if (credit && 'session' in credit && current && (current.localDay !== credit.day || current.sessionId !== credit.session) &&
      event.localDay === credit.day && event.sessionId === credit.session) merged.memoryEvents[id] = event;
  }
  const events = merged.resources?.events;
  if (!events) return;
  for (const [id, event] of Object.entries(incoming.resources?.events ?? {})) {
    const credit = accepted[id];
    if (credit && events[id]?.day !== credit.day && event.day === credit.day) events[id] = event;
  }
}

function reconcileLedger(local: ProgressState | null, incoming: ProgressState | null, core: Core) {
  if (!local || !incoming) return local ?? incoming;
  const a = local, b = incoming;
  const proof = new Map(fromSources({ chapters: core.bible, memory: Object.values(core.memoryEvents), resources: core.resources?.events }).map((event) => [event.id, event]));
  const withheld = keep(a.withheld, b.withheld);
  const activities = keep(a.activities, b.activities);
  for (const id of Object.keys(activities)) if (!proof.has(id) || withheld[id]) delete activities[id];
  const freezes = { ...a.freezes };
  for (const [id, item] of Object.entries(b.freezes)) {
    if (item.units < 0 && !freezes[id]) freezes[id] = item;
  }
  let stock = Object.values(freezes).reduce((balance, entry) => balance + entry.units, 0);
  for (const [id, item] of Object.entries(b.freezes).sort(([, x], [, y]) => x.day.localeCompare(y.day) || x.id.localeCompare(y.id))) {
    if (freezes[id]) continue;
    const units = Math.min(item.units, Math.max(0, freezeLimit - stock));
    freezes[id] = { ...item, units };
    stock += units;
  }
  const latestClock = a.highWaterMs >= b.highWaterMs ? a : b;
  return {
    ...a, started: a.started < b.started ? a.started : b.started,
    closedThrough: a.closedThrough > b.closedThrough ? a.closedThrough : b.closedThrough,
    highWaterMs: latestClock.highWaterMs, offset: latestClock.offset,
    holdDay: [a.holdDay, b.holdDay].filter(Boolean).sort().at(-1) ?? null, activities, withheld, freezes,
    targets: keep(a.targets, b.targets), reminders: keep(a.reminders, b.reminders),
  };
}

function dailyRank(session: QuizSession, event?: ResourceEvent) {
  const answered = session.answers.length;
  const valid = session.items.length === 5 && new Set(session.items).size === 5 && answered <= 5 &&
    session.answers.every((answer) => answer.length > 0 && answer.every((value) => Number.isInteger(value) && value >= 0 && value <= 100));
  if (!valid) return -1;
  const completed = answered === 5;
  return answered + (completed && event?.at === session.finishedAt && event ? 6 : 0);
}

function reconcileDaily(local: ResourceData, incoming: ResourceData, restoring = false) {
  const daily = { ...incoming.daily };
  const events = keep(local.events, incoming.events);
  for (const [day, current] of Object.entries(local.daily)) {
    const other = daily[day];
    const id = 'resource:daily-quiz:' + day;
    const localEvent = local.events[id], incomingEvent = incoming.events[id];
    const currentRank = dailyRank(current, localEvent);
    if (!other) {
      if (!restoring || currentRank >= 5) daily[day] = current;
      continue;
    }
    const otherRank = dailyRank(other, incomingEvent);
    // Keep an entire attempt. A completion with its award outranks one finished outside its civil day.
    // Equally advanced divergent attempts use a direction-independent tie-breaker.
    const preferLocal = currentRank > otherRank || currentRank === otherRank && stable(current) < stable(other);
    if (preferLocal) daily[day] = current;
    const preferredEvent = preferLocal ? localEvent : incomingEvent;
    if (preferredEvent?.at === daily[day].finishedAt && preferredEvent) events[id] = preferredEvent;
  }
  return { daily, events };
}

async function mergeResources(local: ResourceData | null, incoming: ResourceData | null, media: Rows<string>, addedMedia: Rows<string>, count: Count) {
  const a = local ?? emptyResources(), b = incoming ?? emptyResources();
  const supplement = { ...a.hymns };
  const renamed: Rows<string> = {};
  const outputMedia = { ...media };
  for (const [id, hymn] of Object.entries(b.hymns)) {
    const matches = !supplement[id] || (stable(supplement[id]) === stable(hymn) && ['audio', 'score'].every((kind) =>
      !media[id + ':' + kind] || !addedMedia[id + ':' + kind] || media[id + ':' + kind] === addedMedia[id + ':' + kind]));
    const identity = { ...hymn, id: undefined, audio: addedMedia[id + ':audio'], score: addedMedia[id + ':score'] };
    const target = matches ? id : id.split('-import-')[0] + '-import-' + (await checksum(stable(identity))).slice(0, 24);
    renamed[id] = target;
    if (!matches && !supplement[target]) count.copies++;
    supplement[target] ??= { ...hymn, id: target };
    for (const kind of ['audio', 'score']) {
      const bytes = addedMedia[id + ':' + kind];
      if (bytes) outputMedia[target + ':' + kind] ??= bytes;
    }
  }
  const translate = (id: string) => renamed[id] ?? id;
  const incomingLists = Object.fromEntries(Object.entries(b.playlists).map(([id, value]) => [id, { ...value, hymns: value.hymns.map(translate) }]));
  const playlists = await preserve(a.playlists, incomingLists, count, (old, added) => old.title === added.title
    ? { ...old, hymns: union(old.hymns, added.hymns) } : undefined);
  const collections = await preserve(a.collections, b.collections, count);
  const enrollments = await preserve(a.enrollments, b.enrollments, count, (old, added) =>
    stable({ ...old, completed: undefined, pausedOn: undefined, pauseDays: undefined }) ===
    stable({ ...added, completed: undefined, pausedOn: undefined, pauseDays: undefined }) ?
      { ...old, completed: union(old.completed, added.completed).sort((x, y) => x - y) } : undefined);
  return {
    resources: { ...a, hymns: supplement, favorites: union(a.favorites, b.favorites.map(translate)), playlists: playlists.result,
      collections: collections.result, enrollments: enrollments.result, practice: a.practice ?? b.practice, ...reconcileDaily(a, b) },
    resourceMedia: outputMedia,
  };
}

export async function combine<Background>(local: Personal<Background>, incoming: Personal<Background>, mode: 'restore' | 'merge', includesMedia: boolean) {
  const a = local.core, b = incoming.core;
  const count = { copies: 0 };
  let result: Personal<Background>;
  if (mode === 'restore') {
    const media = includesMedia ? b.resourceMedia : Object.fromEntries(Object.entries(a.resourceMedia).filter(([key]) => b.resources?.hymns[key.split(':')[0]]));
    const quiz = reconcileDaily(a.resources ?? emptyResources(), b.resources ?? emptyResources(), true);
    const resources = b.resources || Object.keys(quiz.events).length || Object.keys(quiz.daily).length
      ? { ...(b.resources ?? emptyResources()), ...quiz } : null;
    result = { ...incoming, backgrounds: includesMedia ? incoming.backgrounds : local.backgrounds, core: { ...b,
      bible: { ...b.bible, ...chapterFacts(a.bible) },
      memoryEvents: keep(a.memoryEvents, b.memoryEvents), resources, resourceMedia: media, rewards: keep(a.rewards, b.rewards),
      profile: b.profile.onboarding === 'pending' && a.profile.onboarding !== 'pending' ? { ...b.profile, onboarding: a.profile.onboarding } : b.profile,
    } };
  } else {
    const content = await mergeResources(a.resources, b.resources, a.resourceMedia, b.resourceMedia, count);
    result = { core: { ...a, ...content, bible: await mergeBible(a.bible, b.bible, count),
      memory: await mergeMemory(a.memory, b.memory, count), memoryEvents: keep(a.memoryEvents, b.memoryEvents), rewards: keep(a.rewards, b.rewards) },
      designs: (await preserve(local.designs, incoming.designs, count)).result,
      backgrounds: keep(local.backgrounds, incoming.backgrounds),
      audio: { ...incoming.audio, ...local.audio, positions: keep(local.audio.positions, incoming.audio.positions) },
    };
  }
  preserveAcceptedProof(a, b, result.core);
  result.core.progress = reconcileLedger(a.progress, b.progress, result.core);
  return { data: result, copies: count.copies };
}
