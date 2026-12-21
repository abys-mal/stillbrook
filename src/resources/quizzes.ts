import { publicAsset } from '../lib/public-asset';
import type { Question, QuizKind } from './model';
import { questions } from './quiz-legacy';

export { questions };

export function shuffled<T>(list: T[], seed: string) {
  let hash = 2166136261;
  for (const char of seed) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0;
    const choice = hash % (i + 1);
    [copy[i], copy[choice]] = [copy[choice], copy[i]];
  }
  return copy;
}

let pendingBank: Promise<Question[]> | undefined;

export function loadQuizBank() {
  return pendingBank ??= (async () => {
    const response = await fetch(publicAsset('resources/quiz-enrichment.pack'));
    if (!response.ok || !response.body) throw Error('quiz-pack-unavailable');
    const packageBody = response.body.pipeThrough(new DecompressionStream('gzip'));
    const pack = await new Response(packageBody).json() as { version: number; questions: Question[] };
    if (pack.version !== 1 || !Array.isArray(pack.questions) || !pack.questions.length) throw Error('invalid-quiz-pack');
    return [...questions, ...pack.questions];
  })().catch((error) => { pendingBank = undefined; throw error; });
}

export function dailyQuestions(day: string, pool = questions, recent: ReadonlySet<string> = new Set()) {
  const order = shuffled(pool, day);
  const selected: Question[] = [];
  const kinds = new Set<QuizKind>();
  const topics = new Set<string>();
  for (const level of [1, 2, 2, 3, 1]) {
    let next: Question | undefined;
    let best = -1;
    for (const item of order) {
      if (kinds.has(item.kind)) continue;
      const score = (recent.has(item.id) ? 0 : 8) + (topics.has(item.topic) ? 0 : 4) + (item.level === level ? 2 : 0);
      if (score > best) { next = item; best = score; }
      if (score === 14) break;
    }
    if (!next) break;
    selected.push(next);
    kinds.add(next.kind);
    topics.add(next.topic);
  }
  return selected;
}
export function isCorrect(question: Question, answer: number[]) {
  return question.answer.length === answer.length && question.answer.every((item, index) => item === answer[index]);
}
