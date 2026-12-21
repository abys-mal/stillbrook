import { resolvePassage } from '../bible/passages';
import type { Passage } from '../bible/reference';
import type { Language, Translation } from '../lib/profile';
import { changeMemory } from '../platform/memory';
import { addCard, makeCard } from './model';

export async function addPassageToMemory(passage: Passage, translation: Translation, language: Language) {
  const payload = await resolvePassage(passage, translation, language);
  if (!payload.text) return 'noText' as const;
  const card = makeCard(passage, translation, new Date());
  const saved = await changeMemory((state) => addCard(state, card));
  return saved.result ? 'addedReader' as const : 'duplicateReader' as const;
}
