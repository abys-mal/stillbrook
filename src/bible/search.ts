import { Converter } from 'opencc-js/t2cn';
import type { Translation } from '../lib/profile';
import { readPack, type Edition } from './corpus';
import { canonicalAnchor, testamentOf, type Ref } from './reference';

let simplify: ReturnType<typeof Converter> | undefined;
const hasHan = /\p{Script=Han}/u;
export function fold(text: string): string {
  const normalized = text.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'");
  return hasHan.test(normalized) ? (simplify ??= Converter({ from: 't', to: 'cn' }))(normalized) : normalized;
}

interface Row { ref: Ref; text: string; normalized: string }
export interface SearchRequest {
  text: string; editions: Translation[]; book: string; testament: '' | 'old' | 'new'; offset: number; concordance: boolean;
}
export interface SearchHit {
  ref: Ref; source: Ref; edition: Translation; text: string; spans: [number, number][]; before: string; after: string;
}
export interface SearchReport { hits: SearchHit[]; total: number; occurrences: number; elapsedMs: number }
export const pageSize = 40;

const indexes = new Map<Translation, Promise<Map<string, Row[][]>>>();

function indexEdition(edition: Translation) {
  const indexed = indexes.get(edition);
  if (indexed) return indexed;
  const pending = readPack<Edition>(edition).then((data) => new Map(Object.entries(data).map(([book, chapters]) =>
    [book, chapters.map((rows, i) => rows.map(([label, text]) => ({
      ref: { book, chapter: i + 1, verse: Number(label.split('-')[0]) }, text, normalized: fold(text),
    })))]))).catch((error) => { indexes.delete(edition); throw error; });
  indexes.set(edition, pending);
  return pending;
}

function terms(text: string, concordance: boolean): string[] {
  const normalized = fold(text).trim().slice(0, 220);
  if (concordance && normalized) return [normalized.replace(/^"|"$/g, '')].filter(Boolean);
  return [...normalized.matchAll(/"([^"]+)"|([\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*)/gu)]
    .map((match) => (match[1] ?? match[2]).trim()).filter(Boolean).slice(0, 12);
}

function matches(term: string) {
  const literal = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(hasHan.test(term) ? literal : '(?<![\\p{L}\\p{N}])' + literal + '(?![\\p{L}\\p{N}])', 'gu');
}

export async function searchCorpus(value: SearchRequest, checkpoint?: () => Promise<void>): Promise<SearchReport> {
  const started = performance.now();
  const literals = terms(value.text, value.concordance);
  const find = literals.map(matches);
  const hits: SearchHit[] = [];
  let total = 0;
  let occurrences = 0;
  if (!find.length) return { hits, total, occurrences, elapsedMs: 0 };
  const editions = await Promise.all(value.editions.map(indexEdition));
  for (const [editionIndex, edition] of value.editions.entries()) {
    const books = editions[editionIndex];
    let lastYield = performance.now();
    for (const [book, chapters] of books) {
      if ((value.book && book !== value.book) || (value.testament && testamentOf(book) !== value.testament)) continue;
      if (checkpoint && performance.now() - lastYield >= 10) {
        await checkpoint();
        lastYield = performance.now();
      }
      for (const verses of chapters) {
        for (const [index, row] of verses.entries()) {
          if (!literals.every((literal) => row.normalized.includes(literal))) continue;
          if (!find.every((pattern) => { pattern.lastIndex = 0; return pattern.test(row.normalized); })) continue;
          const include = total >= value.offset && hits.length < pageSize;
          total++;
          if (!include && !value.concordance) continue;
          const spans = find.flatMap((pattern) => {
            pattern.lastIndex = 0;
            return Array.from(row.normalized.matchAll(pattern), (match): [number, number] =>
              [match.index, match.index + match[0].length]);
          }).sort((a, b) => a[0] - b[0]);
          occurrences += spans.length;
          if (!include) continue;
          const separated: [number, number][] = [];
          if (row.normalized.length === row.text.length) {
            for (const span of spans) {
              const previous = separated.at(-1);
              if (previous && span[0] <= previous[1]) previous[1] = Math.max(previous[1], span[1]);
              else separated.push(span);
            }
          }
          hits.push({
            ref: canonicalAnchor(edition, row.ref), source: row.ref, edition, text: row.text, spans: separated,
            before: verses[index - 1]?.text ?? '', after: verses[index + 1]?.text ?? '',
          });
        }
      }
    }
  }
  return { hits, total, occurrences, elapsedMs: performance.now() - started };
}
