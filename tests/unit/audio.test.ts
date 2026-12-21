import { describe, expect, it } from 'vitest';
import { allBibleRecordings, allowsSpeechCleanup, availableBooks, bibleRecording, adjacentRecording } from '../../src/audio/catalog';
import { addPlayback, coveredSeconds, listeningQualifies, listenKey, type Evidence } from '../../src/audio/listening';
import { fromSources } from '../../src/progress/sources';
import { cleanSpeech } from '../../src/audio/speech-cleanup';

describe('Bible audio catalogue', () => {
  for (const edition of ['web', 'cuv'] as const) {
    it('covers the complete canon in ' + edition, () => {
      const books = availableBooks(edition);
      const tracks = books.flatMap((book) => allBibleRecordings(edition, book.id));
      expect(books.length).toBe(66);
      expect(tracks.length).toBe(1189);
      expect(new Set(tracks.map((track) => track.url)).size).toBe(1189);
      expect(adjacentRecording(bibleRecording(edition, { book: 'GEN', chapter: 50, verse: 1 })!, 1)?.ref?.book).toBe('EXO');
      expect(adjacentRecording(tracks.at(-1)!, 1)).toBeUndefined();
    });
  }
});

describe('conservative narration cleanup', () => {
  it('softens quiet windows, preserves speech energy and retains the timeline', () => {
    const rate = 32000;
    const input = Float32Array.from({ length: 3 * rate }, (_, i) => {
      const time = i / rate;
      const voice = time > 1 && time < 2 ? .16 * Math.sin(time * 2 * Math.PI * 230) : 0;
      return voice + .006 * Math.sin(time * 2 * Math.PI * 2310);
    });
    const output = cleanSpeech(input.slice(), rate);
    const power = (wave: Float32Array, a: number, b: number) =>
      wave.subarray(a * rate, b * rate).reduce((sum, sample) => sum + sample ** 2, 0);
    expect(output.length).toBe(input.length);
    expect(power(output, .4, .7) / power(input, .4, .7)).toBeLessThan(.34);
    expect(power(output, 1.3, 1.7) / power(input, 1.3, 1.7)).toBeGreaterThan(.98);
    expect(power(output, 1.3, 1.7) / power(input, 1.3, 1.7)).toBeLessThan(1.02);
  });

  it('allows cleanup only on the exact licensed Mandarin catalog recording', () => {
    const ref = { book: 'PSA', chapter: 23, verse: 1 };
    const track = bibleRecording('cuv', ref)!;
    expect(allowsSpeechCleanup(track)).toBe(true);
    expect(allowsSpeechCleanup({ ...track, url: track.url.replace('unv1', 'springunv') })).toBe(false);
    expect(allowsSpeechCleanup(bibleRecording('web', ref)!)).toBe(false);
  });
});

describe('listening qualification', () => {
  it('counts distinct forward playback and rejects seeks, repeat coverage and suspended clocks', () => {
    const empty: Evidence = { spans: [], seconds: 0 };
    expect(addPlayback(empty, 0, 89, .25, 1)).toBe(empty);
    expect(addPlayback(empty, 0, 3, 240, 1)).toBe(empty);
    expect(addPlayback(empty, 0, 0, 2, 1)).toBe(empty);
    let evidence = empty;
    for (let count = 0; count < 100; count++) evidence = addPlayback(evidence, 0, 1, 1, 1);
    expect(coveredSeconds(evidence)).toBe(1);
    expect(listeningQualifies(coveredSeconds(evidence), evidence.seconds, 10)).toBe(false);
    for (let start = 1; start < 8; start++) evidence = addPlayback(evidence, start, start + 1, 1, 1);
    expect(evidence.spans).toEqual([[0, 8]]);
    expect(listeningQualifies(coveredSeconds(evidence), evidence.seconds, 10)).toBe(true);
    expect(listeningQualifies(8, 1, 10)).toBe(false);
  });

  it('accepts saved listening evidence only under its canonical chapter and civil day', () => {
    const ref = { book: 'PSA', chapter: 23, verse: 1 };
    const entry = { method: 'audio-listening', ref, covered: 65, duration: 80, seconds: 39,
      at: '2026-12-04T05:30:00.000Z', localDay: '2026-12-03', offsetMinutes: 360 };
    const key = listenKey(ref, entry.localDay);
    expect(fromSources({ chapters: { [key]: entry }, memory: [] })).toEqual([
      { id: key, at: entry.at, day: entry.localDay, kind: 'chapter-listened', chapter: 'PSA.23' },
    ]);
    expect(fromSources({ chapters: { [key]: { ...entry, covered: 1 }, 'listen:PSA.24:2026-12-03': entry }, memory: [] })).toEqual([]);
  });
});
