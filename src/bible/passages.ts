import type { Language, Translation } from '../lib/profile';
import { chapterVerses, loadEdition, type Edition } from './corpus';
import type { PassagePayload } from './records';
import { adjacentChapter, compareRef, formatPassage, type Passage, type Ref } from './reference';

export async function resolvePassage(passage: Passage, translation: Translation, language: Language): Promise<PassagePayload> {
  return editionPassage(passage, translation, language, await loadEdition(translation));
}

export function editionPassage(passage: Passage, translation: Translation, language: Language, data: Edition): PassagePayload {
  const chunks: string[] = [];
  const labels: string[] = [];
  for (let chapter: Ref | null = { ...passage.first, verse: 1 }; chapter && compareRef(chapter, passage.last) <= 0; chapter = adjacentChapter(chapter, 1)) {
    for (const line of chapterVerses(translation, data, chapter.book, chapter.chapter)) {
      if (line.text && compareRef({ ...chapter, verse: line.first }, passage.last) <= 0
        && compareRef({ ...chapter, verse: line.last }, passage.first) >= 0) {
        chunks.push(line.text);
        labels.push(passage.first.chapter !== passage.last.chapter || line.source.chapter !== chapter.chapter
          ? line.source.chapter + ':' + line.label : line.label);
      }
    }
  }
  return { passage, translation, reference: formatPassage(passage, language), text: chunks.join(' '), lines: chunks, labels };
}
