import catalog from '../content/bible-catalog.json';
import type { Language, Translation } from '../lib/profile';

export const books = catalog.books;
export type Ref = { book: string; chapter: number; verse: number };
export type Passage = { first: Ref; last: Ref };
export const initialPosition: Ref = { book: 'PSA', chapter: 23, verse: 1 };
export const editionLanguage: Record<Translation, Language> = { kjv: 'en', web: 'en', bsb: 'en', cuvs: 'zh-Hans', cuvt: 'zh-Hant' };
const byId = new Map(books.map((book, index) => [book.id, { ...book, index }]));
export const chapterKey = ({ book, chapter }: Ref) => book + '.' + chapter;
export const verseKey = (ref: Ref) => chapterKey(ref) + '.' + ref.verse;
export const passageKey = ({ first, last }: Passage) => verseKey(first) + '-' + (chapterKey(first) === chapterKey(last) ? last.verse : verseKey(last));
export const bookMeta = (id: string) => byId.get(id);
export const testamentOf = (id: string) => (byId.get(id)?.index ?? 0) < 39 ? 'old' : 'new';

export function maxVerse(book: string, chapter: number) {
  if (book === 'ROM' && chapter === 14) return 23;
  if (book === '3JN' && chapter === 1) return 14;
  return byId.get(book)?.chapters[chapter - 1] ?? 0;
}

export function compareRef(a: Ref, b: Ref) {
  return (byId.get(a.book)?.index ?? -1) - (byId.get(b.book)?.index ?? -1) ||
    a.chapter - b.chapter || a.verse - b.verse;
}

export function isRef(value: unknown): value is Ref {
  if (!value || typeof value !== 'object') return false;
  const ref = value as Ref;
  return typeof ref.book === 'string' && Number.isInteger(ref.chapter) && Number.isInteger(ref.verse) &&
    ref.chapter > 0 && ref.verse > 0 && ref.verse <= maxVerse(ref.book, ref.chapter);
}

export function fromKey(value: string): Ref {
  const [book, chapter, verse] = value.split('.');
  return { book, chapter: Number(chapter), verse: Number(verse) };
}

export function formatRef(ref: Ref, lang: Language, withVerse = true): string {
  const name = lang === 'en' && ref.book === 'PSA' ? 'Psalm' : byId.get(ref.book)?.names[lang] ?? ref.book;
  return name + ' ' +
    ref.chapter + (withVerse ? ':' + ref.verse : '');
}

export function formatPassage(passage: Passage, lang: Language): string {
  const first = formatRef(passage.first, lang);
  if (compareRef(passage.first, passage.last) === 0) return first;
  if (chapterKey(passage.first) === chapterKey(passage.last)) return first + '–' + passage.last.verse;
  return first + '–' + (passage.first.book === passage.last.book
    ? passage.last.chapter + ':' + passage.last.verse : formatRef(passage.last, lang));
}

export function adjacentChapter(ref: Ref, direction: -1 | 1): Ref | null {
  const book = byId.get(ref.book);
  if (!book) return null;
  const chapter = ref.chapter + direction;
  if (chapter > 0 && chapter <= book.chapters.length) return { book: ref.book, chapter, verse: 1 };
  const next = books[book.index + direction];
  return next ? { book: next.id, chapter: direction === 1 ? 1 : next.chapters.length, verse: 1 } : null;
}

const extraEnglish: Record<string, string[]> = {
  PSA: ['Psalm', 'Psa'], SNG: ['Song of Songs', 'Canticles', 'Song of Solomon'], JHN: ['Jn', 'Joh', 'Jhn'],
  MRK: ['Mk', 'Mrk'], MAT: ['Mt', 'Mat'], LUK: ['Lk', 'Luk'], GEN: ['Ge', 'Gn'], REV: ['Re', 'Rv'],
  ROM: ['Ro', 'Rm'], PHP: ['Php', 'Pp'], HEB: ['He'], JAS: ['Jm', 'Jam'], JDG: ['Judg', 'Jdg'],
  '1JN': ['1 Jn', '1 Joh'], '2JN': ['2 Jn', '2 Joh'], '3JN': ['3 Jn', '3 Joh'],
};
const hans = '创 出 利 民 申 书 士 得 撒上 撒下 王上 王下 代上 代下 拉 尼 斯 伯 诗 箴 传 歌 赛 耶 哀 结 但 何 珥 摩 俄 拿 弥 鸿 哈 番 该 亚 玛 太 可 路 约 徒 罗 林前 林后 加 弗 腓 西 帖前 帖后 提前 提后 多 门 来 雅 彼前 彼后 约一 约二 约三 犹 启'.split(' ');
const hant = '創 出 利 民 申 書 士 得 撒上 撒下 王上 王下 代上 代下 拉 尼 斯 伯 詩 箴 傳 歌 賽 耶 哀 結 但 何 珥 摩 俄 拿 彌 鴻 哈 番 該 亞 瑪 太 可 路 約 徒 羅 林前 林後 加 弗 腓 西 帖前 帖後 提前 提後 多 門 來 雅 彼前 彼後 約一 約二 約三 猶 啟'.split(' ');
const normalizeAlias = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[\s.]/g, '');
const aliases = new Map(books.flatMap((book, index) =>
  [book.id, ...book.aliases, ...Object.values(book.names), hans[index], hant[index], ...(extraEnglish[book.id] ?? [])]
    .map((name) => [normalizeAlias(name), book.id] as const)));

export function canonicalAnchor(edition: Translation, ref: Ref): Ref {
  if (edition === 'web' && ref.book === 'ROM' && ref.chapter === 14 && ref.verse >= 24) {
    return { ...ref, chapter: 16, verse: ref.verse + 1 };
  }
  if (edition.startsWith('cuv') && ref.book === '3JN' && ref.verse === 15) return { ...ref, verse: 14 };
  if (edition.startsWith('cuv') && ref.book === 'ROM' && ref.chapter === 16 && ref.verse === 24) return { ...ref, verse: 23 };
  return ref;
}

export function parseReference(input: string, edition?: Translation, requireVerse = false): Passage | null {
  const clean = input.normalize('NFKC').trim().replace(/节|節|章$/g, '');
  const match = /^(.*?)(\d+)(?:\s*[:.章]\s*(\d+))?(?:\s*[-–—至到]\s*(?:(\d+)\s*[:.章]\s*)?(\d+))?$/.exec(clean);
  if (!match) return null;
  const [, name, number, verse, endChapter, endVerse] = match;
  const book = aliases.get(normalizeAlias(name));
  if (!book) return null;
  const oneChapter = byId.get(book)?.chapters.length === 1;
  if (requireVerse && !verse && !oneChapter) return null;
  const first = { book, chapter: oneChapter && !verse ? 1 : Number(number), verse: Number(verse ?? (oneChapter ? number : 1)) };
  const last = endVerse ? { book, chapter: endChapter ? Number(endChapter) : first.chapter, verse: Number(endVerse) } : first;
  const start = edition ? canonicalAnchor(edition, first) : first;
  const end = edition ? canonicalAnchor(edition, last) : last;
  return isRef(start) && isRef(end) && compareRef(start, end) <= 0 ? { first: start, last: end } : null;
}
