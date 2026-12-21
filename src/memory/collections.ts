import { fromKey } from '../bible/reference';
import { topics } from '../bible/topics';
import type { Translation } from '../lib/profile';
import { makeCard } from './model';

export const presetCollections = topics.map((topic) => ({
  id: 'topic:' + topic.title.en.toLowerCase().replace(/ /g, '-'),
  title: topic.title,
  references: topic.passages,
}));

export function presetCards(id: string, translation: Translation, date: Date) {
  return (presetCollections.find((item) => item.id === id)?.references ?? []).map((ref) =>
    makeCard({ first: fromKey(ref), last: fromKey(ref) }, translation, date));
}
