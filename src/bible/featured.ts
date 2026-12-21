import { featuredThemes } from '../content/featured-catalog';
import type { Settings } from '../lib/profile';
import { fromKey, type Passage } from './reference';
import { localDay } from './records';

const groups = Object.entries(featuredThemes).map(([theme, values]) => ({ theme, refs: values.split(' ') }));
export const featuredCatalog = Array.from({ length: Math.max(...groups.map(({ refs }) => refs.length)) }, (_, index) =>
  groups.flatMap(({ theme, refs }) => {
    if (!refs[index]) return [];
    const [start, end] = refs[index].split('-');
    const first = fromKey(start), last = end ? { ...first, verse: Number(end) } : first;
    return [{ theme, id: start + (end ? '-' + end : ''), passage: { first, last } satisfies Passage }];
  })).flat();

export function featuredIndex(date: Date) {
  // Convert the local date label to a UTC day ordinal so DST does not skip or repeat a selection.
  const ordinal = Math.floor(Date.parse(localDay(date) + 'T00:00:00Z') / 86_400_000);
  const size = featuredCatalog.length;
  return (ordinal % size + size) % size;
}

export function discoveryIndex(daily: number, current: number, choose = Math.random) {
  const size = featuredCatalog.length;
  const blocked = [...new Set([daily, current])].sort((a, b) => a - b);
  let index = Math.floor(choose() * (size - blocked.length));
  for (const value of blocked) if (index >= value) index++;
  return index;
}

export function featuredEditions(settings: Pick<Settings, 'primary' | 'secondary' | 'readingMode'>) {
  return settings.readingMode !== 'single' && settings.secondary && settings.secondary !== settings.primary
    ? [settings.primary, settings.secondary] : [settings.primary];
}


