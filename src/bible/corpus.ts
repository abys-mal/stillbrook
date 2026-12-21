import { publicAsset } from "../lib/public-asset";
import type { Translation } from '../lib/profile';
import { canonicalAnchor, type Ref } from './reference';

export type SourceVerse = [label: string, text: string, notes: string[], headings: string[], paragraph: 0 | 1];
export type Edition = Record<string, SourceVerse[][]>;
export interface Verse {
  first: number;
  last: number;
  source: Ref;
  label: string;
  text: string;
  footnotes: string[];
  headings: string[];
  paragraph: boolean;
}
export interface AlignedVerses { first: number; last: number; cells: Verse[][] }

const editions = new Map<Translation, Promise<Edition>>();

export async function readPack<T>(name: string): Promise<T> {
  const response = await fetch(publicAsset('bible/' + name + '.pack'));
  if (!response.ok || !response.body) throw new Error('Bible pack unavailable: ' + name);
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json() as Promise<T>;
}

export function loadEdition(id: Translation): Promise<Edition> {
  const existing = editions.get(id);
  if (existing) return existing;
  const pending = readPack<Edition>(id).catch((error) => {
    editions.delete(id);
    throw error;
  });
  editions.set(id, pending);
  return pending;
}

function toVerse(book: string, chapter: number, row: SourceVerse): Verse {
  const [label, text, footnotes, headings, paragraph] = row;
  const [first, last = first] = label.split('-').map(Number);
  return { first, last, source: { book, chapter, verse: first }, label, text, footnotes, headings, paragraph: !!paragraph };
}

export function chapterVerses(edition: Translation, data: Edition, book: string, chapter: number): Verse[] {
  const local = (data[book]?.[chapter - 1] ?? []).map((row) => toVerse(book, chapter, row));
  const chinese = edition === 'cuvs' || edition === 'cuvt';
  function movePart(sourceChapter: number, sourceVerse: number, target: number, splitAt: (text: string) => number, initial: boolean) {
    const source = data[book]?.[sourceChapter - 1]?.find((row) => row[0] === String(sourceVerse));
    if (!source) return;
    const original = toVerse(book, sourceChapter, source);
    const split = splitAt(original.text);
    if (split < 1) return;
    const text = (initial ? original.text.slice(0, split) : original.text.slice(split)).trim();
    const cell = { ...original, first: target, last: target, text, headings: initial ? [] : original.headings };
    const sameSource = local.findIndex((v) => v.source.chapter === sourceChapter && v.source.verse === sourceVerse);
    if (sameSource < 0) local.push(cell);
    else if (!initial) local[sameSource] = cell;
    else {
      local[sameSource] = { ...original, text: original.text.slice(split).trim() };
      local.push(cell);
    }
  }

  if (book === 'JHN' && chinese && (chapter === 7 || chapter === 8)) {
    movePart(8, 1, chapter === 7 ? 53 : 1, (text) => text.indexOf('；') + 1, chapter === 7);
  }
  if (book === 'ROM' && edition === 'web') {
    if (chapter === 14) return local.filter((item) => item.first <= 23);
    if (chapter === 16) {
      const moved = (data.ROM[13] ?? []).filter((row) => Number(row[0]) >= 24).map((row) => {
        const original = toVerse(book, 14, row);
        const anchor = canonicalAnchor(edition, original.source).verse;
        return { ...original, first: anchor, last: anchor };
      });
      const placeholder = local.find((item) => item.first === 25 && !item.text);
      if (placeholder && moved[0]) moved[0].footnotes = [...moved[0].footnotes, ...placeholder.footnotes];
      return [...local.filter((item) => item.first < 25), ...moved];
    }
  }
  if (book === 'REV' && (chapter === 12 || chapter === 13)) {
    if (edition === 'web' || edition === 'kjv') {
      movePart(13, 1, chapter === 12 ? 18 : 1,
        (text) => edition === 'web' ? text.indexOf('.') + 1 : text.indexOf(', and saw') + 1, chapter === 12);
    }
    if (edition === 'bsb' && chapter === 12) {
      const last = local.find((verse) => verse.first === 17);
      const split = last?.text.lastIndexOf('. And ') ?? -1;
      if (last && split > 0) {
        local.push({ ...last, first: 18, last: 18, text: last.text.slice(split + 2), headings: [] });
        last.text = last.text.slice(0, split + 1);
      }
    }
  }
  if (chinese && (book === '3JN' || (book === 'ROM' && chapter === 16))) {
    return local.map((item) => {
      const anchor = canonicalAnchor(edition, item.source);
      return anchor.verse !== item.first ? { ...item, first: anchor.verse, last: anchor.verse } : item;
    });
  }
  return local;
}

export function alignVerses(columns: Verse[][], verseCount = 0): AlignedVerses[] {
  const units = columns.flatMap((verses, column) => verses.map((verse) => ({ verse, column })))
    .sort((a, b) => a.verse.first - b.verse.first || a.column - b.column);
  const groups: AlignedVerses[] = [];
  for (const { verse, column } of units) {
    let group = groups.at(-1);
    if (!group || verse.first > group.last) {
      group = { first: verse.first, last: verse.last, cells: columns.map(() => []) };
      groups.push(group);
    }
    group.last = Math.max(group.last, verse.last);
    group.cells[column].push(verse);
  }
  if (!columns.length || !verseCount) return groups;
  const complete: AlignedVerses[] = [];
  let next = 1;
  function gap(end: number) {
    while (next < end) {
      complete.push({ first: next, last: next, cells: columns.map(() => []) });
      next++;
    }
  }
  for (const group of groups) {
    gap(group.first);
    complete.push(group);
    next = group.last + 1;
  }
  gap(verseCount + 1);
  return complete;
}

export type CrossReferenceIndex = Record<string, string[][]>;
let crossReferences: Promise<CrossReferenceIndex> | undefined;
export function loadCrossReferences() {
  return crossReferences ??= readPack<CrossReferenceIndex>('cross-references').catch((error) => {
    crossReferences = undefined;
    throw error;
  });
}
