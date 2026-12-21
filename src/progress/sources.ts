import { listeningQualifies, listenKey } from '../audio/listening';
import { qualificationKey } from '../bible/records';
import { chapterKey, compareRef, isRef, passageKey } from '../bible/reference';
import { translations, type Translation } from '../lib/profile';
import { successfulGrade, type MemoryEvent } from '../memory/model';
import { observe, validDay, type Activity } from './model';

export interface ProgressSources {
  chapters: Record<string, unknown>;
  memory: unknown[];
  resources?: unknown;
}

function timeline(value: unknown, day: unknown, offset: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) || !validDay(day)) return false;
  const date = new Date(value);
  const ms = date.getTime();
  if (!Number.isFinite(ms) || date.toISOString() !== value) return false;
  if (offset !== undefined) {
    return Number.isInteger(offset) && Math.abs(Number(offset)) <= 840 && day === observe(date, Number(offset)).day;
  }
  // Earlier releases recorded the civil day without saving its UTC offset.
  const dayStart = Date.parse(day + 'T00:00:00Z');
  return ms >= dayStart - 14 * 3_600_000 && ms < dayStart + 38 * 3_600_000;
}

export function fromSources({ chapters, memory, resources }: ProgressSources): Activity[] {
  const result: Activity[] = [];
  for (const [key, raw] of Object.entries(chapters)) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    if (entry.method === 'audio-listening') {
      if (isRef(entry.ref) && entry.ref.verse === 1 && typeof entry.localDay === 'string' &&
        timeline(entry.at, entry.localDay, entry.offsetMinutes) && key === listenKey(entry.ref, entry.localDay) &&
        typeof entry.covered === 'number' && typeof entry.seconds === 'number' && typeof entry.duration === 'number' &&
        listeningQualifies(entry.covered, entry.seconds, entry.duration)) {
        result.push({ id: key, at: entry.at, day: entry.localDay, kind: 'chapter-listened', chapter: chapterKey(entry.ref) });
      }
      continue;
    }
    if (!isRef(entry.ref) || entry.ref.verse !== 1 || entry.method !== 'estimated-reading' ||
      !Number.isInteger(entry.activeSeconds) || Number(entry.activeSeconds) < 18 ||
      !timeline(entry.at, entry.localDay, entry.offsetMinutes) || typeof entry.localDay !== 'string' ||
      key !== qualificationKey(entry.ref, entry.localDay)) continue;
    result.push({ id: key, at: entry.at, day: entry.localDay, kind: 'chapter-read', chapter: chapterKey(entry.ref) });
  }
  for (const raw of memory) {
    if (!raw || typeof raw !== 'object') continue;
    const event = raw as MemoryEvent;
    if (event.schemaVersion !== 1 || typeof event.id !== 'string' || typeof event.sessionId !== 'string' ||
      !/^[a-zA-Z0-9-]{1,100}$/.test(event.sessionId) || !timeline(event.occurredAt, event.localDay, event.offsetMinutes)) continue;
    const base = { id: 'memory:' + event.id, at: event.occurredAt, day: event.localDay, session: event.sessionId };
    if (event.type === 'review-session-completed') {
      if (Number.isInteger(event.reviewedCards) && event.reviewedCards! >= 1 && event.reviewedCards! <= 20 &&
        event.id === event.sessionId + ':complete') result.push({ ...base, kind: 'review-session' });
      continue;
    }
    const range = event.passage;
    if (!range || !isRef(range.first) || !isRef(range.last) || compareRef(range.first, range.last) > 0 ||
      !translations.includes(event.translation as Translation) ||
      event.cardId !== event.translation + ':' + passageKey(range) ||
      !successfulGrade(event.grade)) continue;
    const verse = chapterKey(range.first) + '.' + range.first.verse;
    if (event.type === 'verse-learned' && event.id === event.cardId + ':learned') result.push({ ...base, kind: 'verse-learned', verse });
    if (event.type === 'verse-mastered' && event.id === event.cardId + ':mastered') result.push({ ...base, kind: 'verse-mastered', verse });
    if (event.type === 'scheduled-review-completed' && event.id.startsWith(event.sessionId + ':') &&
      /^(?:[0-9]|1[0-9]):review$/.test(event.id.slice(event.sessionId.length + 1))) {
      result.push({ ...base, kind: 'scheduled-review', verse });
    }
  }
  if (resources && typeof resources === 'object') for (const [id, raw] of Object.entries(resources)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    if (item.id !== id || (item.kind !== 'daily-quiz' && item.kind !== 'plan-completed') ||
      typeof item.day !== 'string' || typeof item.key !== 'string' || !timeline(item.at, item.day, item.offsetMinutes) ||
      id !== 'resource:' + item.kind + ':' + item.key ||
      !(item.kind === 'daily-quiz' ? item.key === item.day : /^[a-z0-9-]{1,70}$/.test(item.key))) continue;
    result.push({ id, day: item.day, kind: item.kind, at: item.at, key: item.key });
  }
  return result;
}
