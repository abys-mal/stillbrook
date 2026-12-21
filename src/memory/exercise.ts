import { Converter } from 'opencc-js/t2cn';
import { compareRef, editionLanguage, formatPassage, parseReference } from '../bible/reference';
import type { Language } from '../lib/profile';
import { phraseLimit, type AnswerDraft, type Difficulty, type Grade, type Question, type RecallObservation, type Strictness } from './model';

const simplify = Converter({ from: 't', to: 'cn' });
const word = /[\p{L}\p{N}\p{M}]/u;
const han = /\p{Script=Han}/u;
const difficultyNumber = { gentle: 0, steady: 1, challenge: 2 } as const;
const segmenters = new Map<string, Intl.Segmenter>();

function segments(text: string, language: Language, granularity: 'grapheme' | 'word') {
  const key = language + ':' + granularity;
  let engine = segmenters.get(key);
  if (!engine) {
    engine = new Intl.Segmenter(language, { granularity });
    segmenters.set(key, engine);
  }
  return [...engine.segment(text)];
}

export interface TextUnit { text: string; cue: boolean }
export interface ScramblePiece { id: number; text: string }
export interface ExercisePlan {
  units: TextUnit[];
  blankIds: number[];
  removalOrder: number[];
  hints: TextUnit[];
  pieces: ScramblePiece[];
  phrases: string[];
}

function order(values: number[], seed: string) {
  let salt = 2166136261;
  for (const char of seed) salt = Math.imul(salt ^ char.charCodeAt(0), 16777619);
  const shuffled = [...values];
  for (let i = shuffled.length - 1; i > 0; i--) {
    salt = (Math.imul(salt, 1664525) + 1013904223) >>> 0;
    const j = salt % (i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

function textUnits(text: string, language: Language) {
  return segments(text, language, language === 'en' ? 'word' : 'grapheme')
    .map(({ segment, isWordLike }) => ({ text: segment, cue: language === 'en' ? !!isWordLike : word.test(segment) }));
}

function chunks(text: string, language: Language, difficulty: Difficulty) {
  const tokens = segments(text, language, 'word').filter((segment) => segment.isWordLike);
  if (!tokens.length) return [text];
  const level = difficultyNumber[difficulty];
  const wordsPerPiece = Math.max(Math.ceil(tokens.length / 20), language === 'en' ? [4, 2, 1][level] : [3, 2, 1][level]);
  const result: string[] = [];
  let start = 0;
  for (let i = wordsPerPiece; i < tokens.length; i += wordsPerPiece) {
    const end = tokens[i].index;
    result.push(text.slice(start, end));
    start = end;
  }
  result.push(text.slice(start));
  // A short Chinese clause can segment as one lexical unit. Make that single piece arrangeable by character.
  if (result.length === 1 && language !== 'en' && tokens.length <= 1 && [...text].filter((char) => han.test(char)).length >= 2) {
    const graphemes = segments(text, language, 'grapheme');
    const middle = graphemes[Math.floor(graphemes.length / 2)].index;
    if (middle > 0) return [text.slice(0, middle), text.slice(middle)];
  }
  if (result.length === 1 && tokens.length > 1) {
    const middle = tokens[Math.floor(tokens.length / 2)].index;
    return [text.slice(0, middle), text.slice(middle)];
  }
  return result;
}

// Canonical verse boundaries and punctuation come first. Split long clauses at locale-aware word boundaries.
export function practicePhrases(lines: readonly string[], language: Language) {
  const clauses = lines.flatMap((line, index) => {
    const joined = line + (index + 1 < lines.length ? ' ' : '');
    return joined.match(/[^,;:.!?，、；：。！？]+[,;:.!?，、；：。！？]*\s*|[,;:.!?，、；：。！？]+\s*/gu) ?? [joined];
  });
  const sections: string[] = [];
  for (const clause of clauses) {
    const words = segments(clause, language, 'word').filter(({ isWordLike }) => isWordLike);
    const limit = language === 'en' ? 9 : 6;
    const count = Math.ceil(words.length / limit);
    const stride = Math.ceil(words.length / Math.max(1, count));
    let start = 0;
    for (let index = stride; index > 0 && index < words.length; index += stride) {
      sections.push(clause.slice(start, words[index].index));
      start = words[index].index;
    }
    sections.push(clause.slice(start));
  }
  const compact = Math.ceil(sections.length / phraseLimit);
  return sections.filter((_, index) => index % compact === 0).map((_, index) =>
    sections.slice(index * compact, (index + 1) * compact).join(''));
}

export function prepareExercise(question: Question, text: string, seed: string, lines: readonly string[] = [text]): ExercisePlan {
  const language = editionLanguage[question.card.translation];
  const units = textUnits(text, language);
  const eligible = units.flatMap((unit, index) => unit.cue ? [index] : []);
  const removalOrder = order(eligible, seed + ':mask');
  const level = difficultyNumber[question.difficulty];
  const count = Math.min(Math.max(1, Math.round(eligible.length * [.20, .34, .51][level])), 18, eligible.length);
  const blankIds = removalOrder.slice(0, count).sort((a, b) => a - b);
  const hints = language === 'en' ? units.map((unit) => ({
    ...unit, text: unit.cue ? Array.from(unit.text)[0] + '…' : unit.text,
  })) : segments(text, language, 'word').map(({ segment, isWordLike }) => ({
    cue: !!isWordLike, text: isWordLike ? Array.from(segment)[0] + '·' : segment,
  }));
  const phrases = practicePhrases(lines, language);
  const raw = question.exercise === 'sequence' && phrases.length > 1 ? phrases : chunks(text, language, question.difficulty);
  const layout = order(raw.map((_, index) => index), seed + ':arrange');
  if (layout.length > 1 && layout.every((value, index) => value === index)) layout.push(layout.shift()!);
  return { units, blankIds, removalOrder, hints, phrases, pieces: layout.map((id) => ({ id, text: raw[id] })) };
}

export function removedUnits(plan: ExercisePlan, stage: number, difficulty: Difficulty) {
  const fraction = Math.min(.92, stage * [.20, .24, .28][difficultyNumber[difficulty]]);
  return new Set(plan.removalOrder.slice(0, Math.round(plan.removalOrder.length * fraction)));
}

export interface Assessment {
  correct: boolean; score: number; missing: string[]; extra: string[];
  reference?: { book: boolean; chapter: boolean; range: boolean };
}

function tokens(text: string, language: Language, strictness: Strictness): string[] {
  const clean = text.replace(/\r\n?/g, '\n').normalize(strictness === 'exact' ? 'NFC' : 'NFKC');
  if (strictness === 'exact') return segments(clean, language, 'grapheme').map(({ segment }) => segment);
  let prepared = clean.toLowerCase().replace(/[‘’]/gu, "'").replace(/[“”]/gu, '"');
  if (strictness === 'flexible') {
    if (language !== 'en') return segments(simplify(prepared).replace(/[\s\p{P}\p{S}]/gu, ''), language, 'grapheme')
      .map(({ segment }) => segment);
    prepared = prepared.replace(/'/gu, '').replace(/[\p{P}\p{S}]/gu, ' ');
    return prepared.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
  }
  return language === 'en' ? prepared.match(/[\p{L}\p{N}\p{M}]+|[^\s]/gu) ?? []
    : segments(prepared.replace(/\s/gu, ''), language, 'grapheme').map(({ segment }) => segment);
}

export function evaluateText(expected: string, actual: string, language: Language, strictness: Strictness): Assessment {
  const answer = tokens(actual, language, strictness);
  const target = tokens(expected, language, strictness);
  let start = 0;
  while (start < target.length && start < answer.length && target[start] === answer[start]) start++;
  if (start === target.length && start === answer.length) return { correct: true, score: 1, missing: [], extra: [] };
  let final = 0;
  while (final < target.length - start && final < answer.length - start
    && target[target.length - 1 - final] === answer[answer.length - 1 - final]) final++;
  const middle = target.slice(start, target.length - final);
  const input = answer.slice(start, answer.length - final);
  let shared = start + final;
  const missing: string[] = [];
  const extra: string[] = [];
  // Bound the comparison matrix for unusually long pasted text or passages.
  if ((middle.length + 1) * (input.length + 1) <= 250_000) {
    const width = input.length + 1;
    const lcs = new Uint16Array((middle.length + 1) * width);
    for (let a = middle.length - 1; a >= 0; a--) {
      for (let b = input.length - 1; b >= 0; b--) {
        const i = a * width + b;
        lcs[i] = middle[a] === input[b] ? 1 + lcs[i + width + 1] : Math.max(lcs[i + width], lcs[i + 1]);
      }
    }
    shared += lcs[0];
    let a = 0, b = 0;
    while (a < middle.length || b < input.length) {
      if (a < middle.length && b < input.length && middle[a] === input[b]) { a++; b++; }
      else if (a < middle.length && (b === input.length || lcs[(a + 1) * width + b] >= lcs[a * width + b + 1])) {
        missing.push(middle[a++]);
      } else extra.push(input[b++]);
    }
  } else {
    missing.push(...middle.slice(0, 18));
    extra.push(...input.slice(0, 18));
  }
  return { correct: false, score: 2 * shared / (target.length + answer.length), missing: missing.slice(0, 18), extra: extra.slice(0, 18) };
}

export function assess(question: Question, text: string, plan: ExercisePlan, draft: AnswerDraft, strictness: Strictness, language: Language): Assessment {
  const translationLanguage = editionLanguage[question.card.translation];
  if (question.exercise === 'reference') {
    const parsed = parseReference(draft.typed, question.card.translation, true);
    const expected = question.card.passage;
    const chapterAnswer = parsed ?? parseReference(draft.typed, question.card.translation);
    const bookAnswer = chapterAnswer ?? parseReference(draft.typed + ' 1:1', question.card.translation, true);
    const book = bookAnswer?.first.book === expected.first.book;
    const chapter = book && chapterAnswer?.first.chapter === expected.first.chapter && chapterAnswer.last.chapter === expected.last.chapter;
    const range = !!parsed && compareRef(parsed.first, expected.first) === 0 && compareRef(parsed.last, expected.last) === 0;
    return { correct: range, score: range ? 1 : chapter ? .5 : book ? .25 : 0,
      missing: range ? [] : [formatPassage(expected, language)], extra: [], reference: { book, chapter, range } };
  }
  if (question.exercise === 'blanks') {
    const entries = plan.blankIds.map((index) =>
      evaluateText(plan.units[index].text, draft.blanks[index] ?? '', translationLanguage, strictness));
    return {
      correct: entries.every((entry) => entry.correct),
      score: entries.length ? entries.reduce((total, entry) => total + entry.score, 0) / entries.length : 0,
      missing: entries.flatMap((entry) => entry.missing).slice(0, 18), extra: entries.flatMap((entry) => entry.extra).slice(0, 18),
    };
  }
  const answer = question.exercise === 'scramble' || question.exercise === 'sequence' ? draft.arrangement
    .map((id) => plan.pieces.find((piece) => piece.id === id)?.text ?? '').join('') : draft.typed;
  return evaluateText(text, answer, translationLanguage, strictness);
}

export function recallObservation(answer: string, phrases: string[], language: Language, strictness: Strictness, score: number): RecallObservation {
  const submitted = tokens(answer, language, strictness);
  let cursor = 0;
  const outcomes = phrases.map((phrase, index) => {
    const expected = tokens(phrase, language, strictness);
    let found = -1;
    for (let i = cursor; expected.length && i + expected.length <= submitted.length; i++) {
      if (expected.every((token, offset) => submitted[i + offset] === token)) { found = i; break; }
    }
    if (found >= 0) cursor = found + expected.length;
    return { index, matched: found >= 0 };
  });
  return { score, phrases: outcomes };
}

export function typingCue(expected: string, actual: string, language: Language, strictness: Strictness) {
  const target = tokens(expected, language, strictness);
  const input = tokens(actual, language, strictness);
  return input.every((part, index) => target[index] === part ||
    (index === input.length - 1 && !!target[index]?.startsWith(part)));
}

export function suggestedGrade(result: Assessment): Grade {
  if (result.correct) return 4;
  if (result.score >= .92) return 3;
  return result.score >= .55 ? 2 : 1;
}
