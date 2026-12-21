import { adjacentChapter, chapterKey, compareRef, isRef, maxVerse, passageKey, type Passage, type Ref } from './reference';
import type { Translation } from '../lib/profile';
import type { BibleRecords } from '../platform/bible';

export const highlightColors = ['gold', 'sage', 'rose', 'blue'] as const;
export type Highlight = (typeof highlightColors)[number];
export type AnnotationEdit = { note: string; expectedNote: string } | { bookmarked: boolean } | { color: Highlight | null };
export interface Annotation extends Passage { bookmarked: boolean; color: Highlight | null; note: string; storageKey?: string }
export interface ReadingVisit { ref: Ref; at: string }
export interface ManualReading { at: string; read: boolean }
export interface ReadingQualification {
  ref: Ref; at: string; localDay: string; offsetMinutes?: number; activeSeconds: number; method: 'estimated-reading';
}

// Future memory, audio and image handlers can consume this selection without owning the reader.
export interface PassagePayload { passage: Passage; translation: Translation; reference: string; text: string; lines: string[]; labels: string[] }

export const annotationKey = (passage: Passage) => 'annotation:' + passageKey(passage);
export const historyKey = (ref: Ref) => 'history:' + chapterKey(ref);
export const manualKey = (ref: Ref) => 'manual:' + chapterKey(ref);
export function qualificationKey(ref: Ref, day: string) { return 'qualification:' + chapterKey(ref) + ':' + day; }
export function localDay(date: Date) {
  const number = (value: number) => String(value).padStart(2, '0');
  return date.getFullYear() + '-' + number(date.getMonth() + 1) + '-' + number(date.getDate());
}

export function annotationsFrom(records: BibleRecords): Annotation[] {
  return Object.entries(records).filter(([key]) => key.startsWith('annotation:')).flatMap(([key, value]) => {
    if (!value || typeof value !== 'object') return [];
    const item = value as Annotation;
    return isRef(item.first) && isRef(item.last) && compareRef(item.first, item.last) <= 0 &&
      typeof item.bookmarked === 'boolean' && typeof item.note === 'string' &&
      (item.color === null || highlightColors.includes(item.color)) ? [key.includes('~') ? { ...item, storageKey: key } : item] : [];
  }).sort((a, b) => compareRef(a.first, b.first) || compareRef(a.last, b.last));
}

function adjacentVerse(ref: Ref, direction: -1 | 1): Ref | null {
  const verse = ref.verse + direction;
  if (verse > 0 && verse <= maxVerse(ref.book, ref.chapter)) return { ...ref, verse };
  const chapter = adjacentChapter(ref, direction);
  return chapter && { ...chapter, verse: direction === 1 ? 1 : maxVerse(chapter.book, chapter.chapter) };
}

export function annotationChange(records: BibleRecords, passage: Passage, change: Partial<Pick<Annotation, 'note' | 'bookmarked' | 'color'>>, savedKey?: string) {
  const updates: BibleRecords = {};
  const put = (key: string, range: Passage, patch: typeof change) => {
    const old = (Object.hasOwn(updates, key) ? updates[key] : records[key]) as Annotation | null | undefined;
    const next: Annotation = { first: range.first, last: range.last, note: old?.note ?? '',
      bookmarked: old?.bookmarked ?? false, color: old?.color ?? null, ...patch };
    updates[key] = next.note.trim() || next.bookmarked || next.color ? next : null;
  };
  if (change.color !== undefined) {
    const remnants: { range: Passage; color: Highlight }[] = [];
    for (const item of annotationsFrom(records)) {
      if (!item.color || compareRef(item.last, passage.first) < 0 || compareRef(item.first, passage.last) > 0) continue;
      put(item.storageKey ?? annotationKey(item), item, { color: null });
      if (compareRef(item.first, passage.first) < 0) {
        const last = adjacentVerse(passage.first, -1);
        if (last) remnants.push({ range: { first: item.first, last }, color: item.color });
      }
      if (compareRef(item.last, passage.last) > 0) {
        const first = adjacentVerse(passage.last, 1);
        if (first) remnants.push({ range: { first, last: item.last }, color: item.color });
      }
    }
    for (const { range, color } of remnants.reverse()) put(annotationKey(range), range, { color });
  }
  put(savedKey ?? annotationKey(passage), passage, change);
  return updates;
}

export function historyFrom(records: BibleRecords): ReadingVisit[] {
  return Object.entries(records).filter(([key]) => key.startsWith('history:')).flatMap(([key, value]) => {
    if (!value || typeof value !== 'object') return [];
    const item = value as ReadingVisit;
    return isRef(item.ref) && typeof item.at === 'string' ? [item] : [];
  }).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30);
}

export function progressFrom(records: BibleRecords, ref: Ref): 'manual' | 'estimated' | 'unread' {
  const manual = records[manualKey(ref)] as ManualReading | null | undefined;
  const latest = Object.entries(records).filter(([key]) => key.startsWith('qualification:' + chapterKey(ref) + ':'))
    .map(([, item]) => (item as ReadingQualification | undefined)?.at ?? '').sort().at(-1);
  if (manual && typeof manual.read === 'boolean' && typeof manual.at === 'string' && (!latest || manual.at >= latest)) {
    return manual.read ? 'manual' : 'unread';
  }
  return latest ? 'estimated' : 'unread';
}

export function includesVerse(annotation: Passage, ref: Ref) {
  return compareRef(annotation.first, ref) <= 0 && compareRef(ref, annotation.last) <= 0;
}

export class ReadingSession {
  private seconds = 0;
  private coverage = new Set<number>();
  private lastInteraction = -Infinity;
  private previous: number | null = null;
  private completed = false;
  readonly requiredSeconds: number;

  constructor(private readonly verseCount: number, equivalentWords: number) {
    this.requiredSeconds = Math.max(18, Math.min(420, Math.ceil(equivalentWords / 3.7)));
  }

  interact(now: number) { this.lastInteraction = now; }

  sample(now: number, active: boolean, visibleVerses: Iterable<number>): number | null {
    const elapsed = this.previous === null ? 0 : Math.max(0, Math.min(2, (now - this.previous) / 1000));
    this.previous = now;
    if (this.completed || !active || now - this.lastInteraction > 90_000) return null;
    const visible = [...visibleVerses];
    if (!visible.length) return null;
    this.seconds += elapsed;
    for (const verse of visible) this.coverage.add(verse);
    if (this.seconds >= this.requiredSeconds && this.coverage.size >= Math.ceil(this.verseCount * .7) && visible.includes(this.verseCount)) {
      this.completed = true;
      return Math.floor(this.seconds);
    }
    return null;
  }
}
