import { publicAsset } from "../lib/public-asset";
import { chapterVerses, loadEdition } from '../bible/corpus';
import type { Language } from '../lib/profile';
import { loadResources } from '../platform/resources';
import type { Hymn } from '../resources/model';
import type { Recording } from './catalog';

export async function companionText(track: Recording, language: Language) {
  if (track.ref) {
    const edition = track.edition === 'web' ? 'web' : language === 'zh-Hans' ? 'cuvs' : 'cuvt';
    const verses = chapterVerses(edition, await loadEdition(edition), track.ref.book, track.ref.chapter);
    return { language: edition === 'web' ? 'en' : edition === 'cuvs' ? 'zh-Hans' : 'zh-Hant',
      sections: verses.map(({ label, text }) => ({ label, text })) };
  }
  if (track.hymnId) {
    const hymn = track.hymnId.startsWith('personal-')
      ? (await loadResources()).data.hymns[track.hymnId]
      : (await fetch(publicAsset('resources/hymns.json')).then((response) => response.json()) as { hymns: Hymn[] })
        .hymns.find(({ id }) => id === track.hymnId);
    if (hymn) return { language: hymn.language, sections: hymn.verses.map((text) => ({ label: '', text })) };
  }
}
