import { readerLink } from '../bible/interaction';
import { annotationsFrom, annotationKey, includesVerse } from '../bible/records';
import { compareRef, formatPassage, type Passage } from '../bible/reference';
import { fold, type SearchHit } from '../bible/search';
import { packages } from '../data/packages.svelte';
import { createBibleRepository } from '../platform/bible';
import { loadMemory } from '../platform/memory';
import { loadResources } from '../platform/resources';
import { themes } from '../resources/collections';
import { loadHymns } from '../resources/hymns';
import { localize, type Localized } from '../resources/model';
import { plans } from '../resources/plans';
import { planDefinition } from '../resources/service';
import type { Language } from './profile';

export const categories = ['scripture', 'hymns', 'collections', 'plans', 'annotations', 'memory'] as const;
export type SearchCategory = (typeof categories)[number];
export interface LocalResult { category: SearchCategory; title: string; href: string; words: string; detail?: string; passage?: Passage }
const resourcePath = (route: string, id: string) => '#/resources/' + route + '/' + encodeURIComponent(id);

export async function localSearchIndex(language: Language) {
  const [hymnal, resources, bible, memory, content] = await Promise.allSettled([
    loadHymns(), loadResources(), createBibleRepository().then((repo) => repo.load()), loadMemory(), packages.initialize(),
  ]);
  const data = resources.status === 'fulfilled' ? resources.value.data : undefined;
  const a = bible.status === 'fulfilled' ? annotationsFrom(bible.value) : [];
  const m = memory.status === 'fulfilled' ? Object.values(memory.value.data.cards) : [];
  const hymns = [...(hymnal.status === 'fulfilled' ? hymnal.value : []), ...Object.values(data?.hymns ?? {})];
  const ref = (range: Passage) => [language, 'en', 'zh-Hans', 'zh-Hant'].map((locale) => formatPassage(range, locale as Language)).join(' ');
  const labelMatch = (title: Localized, route: 'collections' | 'plans', id: string) => ({
    category: route, title: localize(title, language), words: title.join(' '), href: resourcePath(route, id),
  });
  const entries: LocalResult[] = [
    ...hymns.map((hymn): LocalResult => ({ category: 'hymns', title: hymn.title, detail: hymn.author,
      words: [hymn.title, hymn.number, hymn.author, ...(hymn.tags ?? []), ...hymn.verses].join(' '), href: resourcePath('hymnal', hymn.id) })),
    ...[...themes, ...packages.collections].map((entry) => labelMatch(entry.title, 'collections', entry.id)),
    ...Object.values(data?.collections ?? {}).map((entry): LocalResult => ({ category: 'collections', title: entry.title,
      words: entry.title + ' ' + entry.passages.map(ref).join(' '), href: resourcePath('collections', entry.id) })),
    ...[...plans, ...packages.plans].map((entry) => labelMatch(entry.title, 'plans', entry.id)),
    ...Object.values(data?.enrollments ?? {}).map((entry): LocalResult => {
      const definition = planDefinition(entry);
      const name = entry.title ?? (definition ? localize(definition.title, language) : entry.definition);
      return { category: 'plans', title: name, words: name + ' ' + (definition?.title.join(' ') ?? ''), href: resourcePath('plans', entry.id) };
    }),
    ...a.map((item): LocalResult => ({ category: 'annotations', title: formatPassage(item, language), passage: item,
      detail: item.note.slice(0, 120), words: ref(item) + ' ' + item.note, href: readerLink(item, item.storageKey ?? annotationKey(item)) })),
    ...m.map((item): LocalResult => ({ category: 'memory', title: formatPassage(item.passage, language), passage: item.passage,
      detail: item.translation.toUpperCase(), words: ref(item.passage) + ' ' + item.translation, href: '#/memory?card=' + encodeURIComponent(item.id) })),
  ];
  return { entries: entries.map((entry) => ({ ...entry, words: fold(entry.words) })),
    partial: [hymnal, resources, bible, memory, content].some((row) => row.status === 'rejected') };
}

export function rankLocal(entries: readonly LocalResult[], query: string, exact?: Passage, verses: SearchHit[] = []) {
  const needle = fold(query.trim());
  if (!needle) return [];
  const words = needle.split(/\s+/);
  return entries.map((entry) => {
    const label = fold(entry.title);
    const canonical = entry.passage && (exact && compareRef(entry.passage.first, exact.last) <= 0 &&
      compareRef(entry.passage.last, exact.first) >= 0 || verses.some(({ ref }) => includesVerse(entry.passage!, ref)));
    const rank = label === needle ? 10 : canonical ? 9 : label.startsWith(needle) ? 8 : label.includes(needle) ? 7 :
      entry.words.includes(needle) ? 5 : words.every((word) => entry.words.includes(word)) ? 2 : 0;
    return { entry, rank };
  }).filter(({ rank }) => rank > 0).sort((a, b) => b.rank - a.rank).map(({ entry }) => entry);
}

