import { publicAsset } from "../lib/public-asset";
import manifest from './manifest.json';
import { adjacentChapter, books, chapterKey, formatRef, isRef, type Ref } from '../bible/reference';
import type { Language, Translation } from '../lib/profile';
import type { Hymn, Localized } from '../resources/model';
import { localize } from '../resources/model';

export type AudioEdition = 'web' | 'cuv';
export type Kind = 'bible' | 'instrumental' | 'vocal' | 'midi' | 'personal' | 'sample';
export interface Recording {
  id: string; kind: Kind; title?: string; edition?: AudioEdition; ref?: Ref; hymnId?: string;
  url: string; credit: string; source?: string; rights?: string; download?: boolean; midi?: boolean;
}
interface BibleSource { host: string; source: string; credit: string; rights: string; paths: Record<string, string[]>; speechCleanup?: string }
const bible: Record<AudioEdition, BibleSource> = manifest.bible;
export const editions: AudioEdition[] = ['web', 'cuv'];
const names: Record<AudioEdition, Localized> = {
  web: ['World English Bible', '世界英语圣经', '世界英語聖經'],
  cuv: ['Chinese Union Version · Mandarin', '和合本・普通话', '和合本・國語'],
};
export const editionTitle = (edition: AudioEdition, language: Language) => localize(names[edition], language);
export const audioEdition = (translation: Translation): AudioEdition | undefined =>
  translation === 'web' ? 'web' : translation === 'cuvs' || translation === 'cuvt' ? 'cuv' : undefined;

export function bibleRecording(edition: AudioEdition, ref: Ref): Recording | undefined {
  if (!isRef(ref)) return;
  const entry = bible[edition];
  const path = entry.paths[ref.book]?.[ref.chapter - 1];
  if (!path) return;
  return {
    id: 'bible:' + edition + ':' + chapterKey(ref), kind: 'bible', edition, ref: { ...ref, verse: 1 },
    url: new URL(path, entry.host).href, credit: entry.credit, source: entry.source, rights: entry.rights, download: true,
  };
}

export function allowsSpeechCleanup(track: Recording) {
  const { edition, ref } = track;
  return !!edition && !!ref && bible[edition].speechCleanup === 'gentle-v1' && bibleRecording(edition, ref)?.url === track.url;
}

export const allBibleRecordings = (edition: AudioEdition, book: string) =>
  (bible[edition].paths[book] ?? []).flatMap((_, index) => {
    const track = bibleRecording(edition, { book, chapter: index + 1, verse: 1 });
    return track ? [track] : [];
  });

export const availableBooks = (edition: AudioEdition) => books.filter((book) => bible[edition].paths[book.id]?.some(Boolean));

export function adjacentRecording(recording: Recording, direction: -1 | 1) {
  if (!recording.ref || !recording.edition) return;
  const ref = adjacentChapter(recording.ref, direction);
  return ref ? bibleRecording(recording.edition, ref) : undefined;
}

export function hymnRecordings(hymn: Hymn): Recording[] {
  const existing = (manifest.hymns as Array<{
    id: string; hymnId: string; kind: 'vocal' | 'instrumental'; url: string; credit: string; source: string; rights: string;
  }>).filter((track) => track.hymnId === hymn.id).map((track) => ({ ...track, title: hymn.title, download: true }));
  const tracks: Recording[] = [];
  if (hymn.attachments?.audio) {
    const type = hymn.attachments.audio.type;
    tracks.push({ id: 'personal:' + hymn.id, kind: 'personal', hymnId: hymn.id, title: hymn.title, url: type,
      credit: '', midi: type === 'audio/midi' });
  }
  tracks.push(...existing);
  if (hymn.midi) tracks.push({ id: 'midi:' + hymn.id, kind: 'midi', hymnId: hymn.id, title: hymn.title, url: publicAsset(hymn.midi),
    credit: 'The Open Hymnal Project', rights: hymn.rights, source: hymn.source, midi: true });
  return tracks;
}

export const recordingTitle = (track: Recording, language: Language) => track.ref
  ? formatRef(track.ref, language, false) : track.title ?? '';

export const sampleRecording: Recording = {
  id: 'sample', kind: 'sample', title: 'Three tones', url: publicAsset('samples/three-tones.wav'), credit: 'Stillbrook',
};
