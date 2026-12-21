import { adjacentChapter, chapterKey, compareRef, isRef, maxVerse, parseReference, type Passage, type Ref } from '../bible/reference';
import { observe, shiftDay, validDay } from '../progress/model';
import type { Language } from '../lib/profile';

export type Localized = readonly [string, string, string];
export const localize = (value: Localized, lang: Language) => value[lang === 'en' ? 0 : lang === 'zh-Hans' ? 1 : 2];
export interface Hymn {
  id: string; title: string; author: string; number?: string; language: 'en' | 'zh-Hant' | 'zh-Hans';
  verses: string[]; tags?: string[]; related?: string; source?: string; rights?: string;
  credits?: string[]; score?: string; midi?: string;
  attachments?: Partial<Record<MediaKind, MediaLink>>;
}
export type MediaKind = 'score' | 'audio';
export interface MediaLink { name: string; type: string }
export interface MediaChange { key: string; data: string | null }
export interface PlanDefinition { id: string; title: Localized; description: Localized; days: Passage[][]; reward: boolean }
export interface Enrollment {
  id: string; definition: string; title?: string; days?: Passage[][]; start: string; createdAt: string;
  pausedOn: string | null; pauseDays: number; completed: number[];
}
export interface Collection { id: string; title: string; passages: Passage[] }
export type QuizKind = 'choice' | 'boolean' | 'sequence' | 'matching' | 'missing' | 'identify';
export interface Question {
  id: string; kind: QuizKind; level: 1 | 2 | 3; topic: string;
  prompt: Localized; options: Localized[]; pairs?: Localized[]; answer: number[]; explanation: Localized; refs: Passage[];
}
export interface QuizSession { id: string; day?: string; items: string[]; answers: number[][]; startedAt?: string; finishedAt?: string; timed?: boolean }
export interface ResourceEvent {
  id: string; kind: 'daily-quiz' | 'plan-completed'; key: string; day: string; at: string; offsetMinutes: number;
}
export interface ResourceData {
  version: 1;
  hymns: Record<string, Hymn>;
  favorites: string[];
  playlists: Record<string, { id: string; title: string; hymns: string[] }>;
  lyricsSize: number;
  enrollments: Record<string, Enrollment>;
  collections: Record<string, Collection>;
  daily: Record<string, QuizSession>;
  practice: QuizSession | null;
  events: Record<string, ResourceEvent>;
}
export const emptyResources = (): ResourceData => ({
  version: 1, hymns: {}, favorites: [], playlists: {}, lyricsSize: 22,
  enrollments: {}, collections: {}, daily: {}, practice: null, events: {},
});
export function readResources(value: unknown): ResourceData {
  if (value == null) return emptyResources();
  if (!value || typeof value !== 'object' || (value as ResourceData).version !== 1) throw Error('unsupported-resources-version');
  return value as ResourceData;
}

export function toPassage(value: string): Passage {
  const parsed = parseReference(value);
  if (!parsed) throw Error('invalid-reference: ' + value);
  return parseReference(value, undefined, true) ? parsed : chapterRange(parsed.first);
}
export function chaptersOf(passage: Passage): Ref[] {
  const refs: Ref[] = [];
  for (let ref: Ref | null = { ...passage.first, verse: 1 }; ref && compareRef(ref, passage.last) <= 0; ref = adjacentChapter(ref, 1)) refs.push(ref);
  return refs;
}
export function chapterRange(from: Ref, to: Ref = from): Passage {
  return { first: { ...from, verse: 1 }, last: { ...to, verse: maxVerse(to.book, to.chapter) } };
}
export function splitReading(refs: Ref[], count: number, weights?: number[]): Passage[][] {
  const total = weights?.reduce((a, b) => a + b, 0) ?? refs.length;
  const days: Passage[][] = [];
  let index = 0, consumed = 0;
  for (let day = 1; day <= count; day++) {
    const before = index;
    while (index < refs.length - (count - day) && (index === before || consumed < total * day / count)) {
      consumed += weights?.[index] ?? 1;
      index++;
    }
    const list: Passage[] = [];
    for (const ref of refs.slice(before, index)) {
      const last = list.at(-1);
      if (last?.last.book === ref.book && last.last.chapter + 1 === ref.chapter) last.last = chapterRange(ref).last;
      else list.push(chapterRange(ref));
    }
    days.push(list);
  }
  return days;
}
export function scheduleDay(plan: Enrollment, date: string, dayCount: number) {
  const reference = plan.pausedOn ?? date;
  return Math.min(dayCount - 1, Math.floor((Date.parse(reference) - Date.parse(plan.start)) / 86_400_000) - plan.pauseDays);
}
export function pausePlan(plan: Enrollment, date: string): Enrollment {
  if (!plan.pausedOn) return { ...plan, pausedOn: date };
  const paused = Math.floor((Date.parse(date) - Date.parse(plan.pausedOn > plan.start ? plan.pausedOn : plan.start)) / 86_400_000);
  return { ...plan, pausedOn: null, pauseDays: plan.pauseDays + Math.max(0, paused) };
}
export function usableDay(date: string) { return validDay(date) && date >= '1900-01-01' && date <= '2200-12-31'; }
export function dueDate(plan: Enrollment, index: number) { return shiftDay(plan.start, plan.pauseDays + index); }
export function readingProof(days: Passage[][], completed: ReadonlySet<string>) {
  return days.map((list) => list.every((passage) => chaptersOf(passage).every((chapter) => completed.has(chapterKey(chapter)))));
}
export function recordEvent(code: ResourceEvent['kind'], key: string, now: Date): ResourceEvent {
  const { day, offset } = observe(now);
  return { id: 'resource:' + code + ':' + key, kind: code, key, day, at: now.toISOString(), offsetMinutes: offset };
}
export function validPassage(value: unknown): value is Passage {
  if (value === null || typeof value !== 'object') return false;
  const item = value as Passage;
  return isRef(item.first) && isRef(item.last) && compareRef(item.first, item.last) <= 0;
}
