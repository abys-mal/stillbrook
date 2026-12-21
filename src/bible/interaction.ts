import type { Language, Translation } from '../lib/profile';
import { resolvePassage } from './passages';
import { annotationKey } from './records';
import { compareRef, fromKey, isRef, verseKey, type Passage } from './reference';

export function readerLink(passage: Passage, savedKey?: string) {
  const query = new URLSearchParams();
  if (compareRef(passage.first, passage.last)) query.set('end', verseKey(passage.last));
  if (savedKey) query.set('annotation', savedKey);
  return '#/bible/' + verseKey(passage.first) + (query.size ? '?' + query.toString() : '');
}

export function parseReaderLink(hash: string) {
  const [path, query] = hash.split('?');
  const key = path.split('/')[2];
  if (!key) return null;
  const first = fromKey(key);
  if (!isRef(first)) return null;
  const options = new URLSearchParams(query);
  const end = fromKey(options.get('end') ?? '');
  const last = isRef(end) && compareRef(first, end) <= 0 ? end : first;
  const passage = { first, last };
  const annotation = options.get('annotation');
  const canonical = annotationKey(passage);
  const savedKey = annotation && annotation.split('~')[0] === canonical ? annotation : undefined;
  return { passage, savedKey, actions: !!savedKey || !!compareRef(first, last) };
}

export async function copyScripture(passage: Passage, editions: readonly Translation[], language: Language, numbered = false) {
  const versions = await Promise.all(editions.map((edition) => resolvePassage(passage, edition, language)));
  const text = versions.filter(({ text }) => !!text).map((version) =>
    (numbered ? version.lines.map((line, index) => version.labels[index] + ' ' + line).join('\n') : version.text) +
    '\n' + version.reference + ' (' + version.translation.toUpperCase() + ')').join('\n\n');
  if (!text) throw Error('empty-copy-passage');
  await navigator.clipboard.writeText(text);
}

