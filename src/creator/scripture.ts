import { chapterVerses, loadEdition } from '../bible/corpus';
import { adjacentChapter, compareRef, editionLanguage, formatPassage, verseKey, type Passage } from '../bible/reference';
import type { Translation } from '../lib/profile';
import type { VerseLayer } from './layout';

export function chaptersIn(passage: Passage) {
  const chapters = [];
  let chapter: Passage['first'] | null = { ...passage.first, verse: 1 };
  while (chapter && compareRef(chapter, passage.last) <= 0) {
    if (chapters.length === 4) return undefined;
    chapters.push(chapter);
    chapter = adjacentChapter(chapter, 1);
  }
  return chapters;
}

export async function imageScripture(
  passage: Passage, edition: Translation, label: string, chapters: NonNullable<ReturnType<typeof chaptersIn>>,
): Promise<VerseLayer> {
  const data = await loadEdition(edition);
  const language = editionLanguage[edition];
  const chinese = language !== 'en';
  const sources = new Map<string, { ref: Passage; text: string }>();
  for (const chapter of chapters) {
    for (const line of chapterVerses(edition, data, chapter.book, chapter.chapter)) {
      if (compareRef({ ...chapter, verse: line.last }, passage.first) < 0 ||
          compareRef({ ...chapter, verse: line.first }, passage.last) > 0) continue;
      const k = verseKey(line.source);
      if (sources.has(k)) continue;
      // An aligned group can represent a different verse number or a joined block.
      // Quote and caption the original source block as a whole.
      const original = data[line.source.book]?.[line.source.chapter - 1]?.find((row) => row[0] === line.label);
      if (!original?.[1]) continue;
      const end = Number(original[0].split('-').at(-1));
      sources.set(k, { ref: { first: line.source, last: { ...line.source, verse: end } }, text: original[1] });
    }
  }
  const rows = [...sources.values()].sort((a, b) => compareRef(a.ref.first, b.ref.first));
  const first = rows[0]?.ref.first ?? passage.first;
  const last = rows.at(-1)?.ref.last ?? passage.last;
  return {
    text: rows.map((row) => row.text).join(chinese ? '' : ' '), language, chinese,
    reference: formatPassage({ first, last }, language) + '  ·  ' + label,
  };
}
