import type { Language, Translation } from '../lib/profile';
import { readPack } from './corpus';
import type { PassagePayload } from './records';
import { formatPassage, type Passage } from './reference';

type Excerpt = Pick<PassagePayload, 'text' | 'lines' | 'labels'>;
const excerpts = new Map<Translation, Promise<Record<string, Excerpt>>>();

export async function featuredPassage(id: string, passage: Passage, translation: Translation, language: Language): Promise<PassagePayload> {
  let pending = excerpts.get(translation);
  if (!pending) {
    pending = readPack<Record<string, Excerpt>>('featured-' + translation).catch((error) => {
      excerpts.delete(translation);
      throw error;
    });
    excerpts.set(translation, pending);
  }
  const excerpt = (await pending)[id];
  if (!excerpt) throw Error('Featured passage missing: ' + id);
  return { ...excerpt, passage, translation, reference: formatPassage(passage, language) };
}

