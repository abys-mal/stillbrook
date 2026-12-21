import { chapterKey, type Ref } from '../bible/reference';

export type Span = [number, number];
export interface Evidence { spans: Span[]; seconds: number }
export const listenKey = (ref: Ref, day: string) => 'listen:' + chapterKey(ref) + ':' + day;

export function addPlayback(evidence: Evidence, from: number, to: number, elapsed: number, rate: number): Evidence {
  const change = to - from;
  // Bound each sample to its actual wall-clock interval and ignore seeks, stalls, and wake-from-sleep gaps.
  if (from < 0 || change <= 0 || elapsed <= 0 || elapsed > 5 || change > elapsed * rate + 0.15) return evidence;
  const ordered = [...evidence.spans, [from, to] as Span].sort((a, b) => a[0] - b[0]);
  const spans: Span[] = [];
  for (const item of ordered) {
    const last = spans.at(-1);
    if (last && item[0] <= last[1] + 0.02) last[1] = Math.max(last[1], item[1]);
    else spans.push([...item]);
  }
  return { spans: spans.slice(0, 200), seconds: evidence.seconds + Math.min(elapsed, change / rate) };
}

export function coveredSeconds({ spans }: Evidence) {
  return spans.reduce((total, [a, b]) => total + b - a, 0);
}

export function listeningQualifies(covered: number, real: number, duration: number) {
  return Number.isFinite(duration) && duration > 0 && duration <= 7_200 &&
    Number.isFinite(covered) && covered >= duration * .7 && covered <= duration + .5 &&
    Number.isFinite(real) && real >= Math.min(18, duration * .35);
}
