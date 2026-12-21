import { compareRef, isRef, passageKey, type Passage } from '../bible/reference';
import { memoryStrictnessLevels, translations, type MemoryStrictness, type Translation } from '../lib/profile';

export const exercises = ['flashcard', 'blanks', 'progressive', 'hints', 'scramble', 'recall', 'reference', 'study', 'cumulative', 'sequence', 'targeted'] as const;
export const difficulties = ['gentle', 'steady', 'challenge'] as const;
export const strictnessLevels = memoryStrictnessLevels;
export type Exercise = (typeof exercises)[number];
export type Difficulty = (typeof difficulties)[number];
export type Strictness = MemoryStrictness;
export type SessionKind = 'guided' | 'practice';
export type Grade = 1 | 2 | 3 | 4 | 5;
export const successfulGrade = (grade: unknown): grade is 3 | 4 | 5 => grade === 3 || grade === 4 || grade === 5;

export interface MemoryCard { id: string; passage: Passage; translation: Translation; addedAt: string }
export interface Collection { id: string; name: string; cards: string[] }

export interface Schedule {
  algorithm: 'sm2-v1';
  introducedDay: string;
  due: string;
  repetitions: number;
  interval: number;
  ease: number;
  lapses: number;
  attempts: number;
  lastGrade: Grade;
  recallPasses: number;
  learnedAt: string | null;
  masteredAt: string | null;
  reviewedAt: string;
}

export const phraseLimit = 10;
export interface PracticeEvidence {
  at: string;
  lastExercise: Exercise;
  lastScore: number;
  misses: number[];
}
export interface RecallObservation { score: number; phrases: { index: number; matched: boolean }[] }
export interface Question { card: MemoryCard; exercise: Exercise; difficulty: Difficulty; focus?: number }
export interface AnswerDraft {
  typed: string;
  blanks: Record<number, string>;
  arrangement: number[];
  stage: number;
  revealed: boolean;
  checked: boolean;
  assisted?: boolean;
  part?: number;
}
export interface MemorySession {
  id: string;
  kind: SessionKind;
  startedAt: string;
  completedAt: string | null;
  strictness: Strictness;
  index: number;
  draft: AnswerDraft;
  queue: Question[];
  correct: number;
  learned: number;
  mastered: number;
}

export interface MemoryState {
  schemaVersion: 1;
  cards: Record<string, MemoryCard>;
  collections: Record<string, Collection>;
  schedules: Record<string, Schedule>;
  practiceEvidence?: Record<string, PracticeEvidence>;
  sessions: Record<SessionKind, MemorySession | null>;
}

export type EventType = 'verse-learned' | 'scheduled-review-completed' | 'verse-mastered' | 'review-session-completed';
export interface MemoryEvent {
  schemaVersion: 1;
  id: string;
  type: EventType;
  occurredAt: string;
  localDay: string;
  offsetMinutes?: number;
  sessionId: string;
  cardId?: string;
  passage?: Passage;
  translation?: Translation;
  grade?: Grade;
  reviewedCards?: number;
}
export interface SessionPosition { id: string; index: number }
export const emptyDraft = (): AnswerDraft => ({
  typed: '', blanks: {}, arrangement: [], stage: 0, revealed: false, checked: false,
});
export const emptyMemory = (): MemoryState => ({
  schemaVersion: 1, cards: {}, collections: {}, schedules: {}, sessions: { guided: null, practice: null },
});

function dictionary(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readMemory(data: unknown): MemoryState {
  if (data == null) return emptyMemory();
  if (!dictionary(data) || data.schemaVersion !== 1 || !dictionary(data.cards) || !dictionary(data.schedules)
    || !dictionary(data.collections) || !dictionary(data.sessions)
    || (data.practiceEvidence !== undefined && !dictionary(data.practiceEvidence))) throw new Error('invalid-memory-state');
  for (const key of ['guided', 'practice'] as const) {
    const item = data.sessions[key];
    if (item == null) continue;
    if (!dictionary(item) || item.kind !== key || typeof item.id !== 'string' || !Array.isArray(item.queue)
      || typeof item.index !== 'number' || !Number.isInteger(item.index)
      || item.index < 0 || item.index > item.queue.length || !dictionary(item.draft)) {
      throw new Error('invalid-memory-session');
    }
  }
  return data as unknown as MemoryState;
}

export function makeCard(passage: Passage, translation: Translation, now: Date): MemoryCard {
  if (!isRef(passage.first) || !isRef(passage.last) || compareRef(passage.first, passage.last) > 0
    || !translations.includes(translation)) throw new Error('invalid-memory-passage');
  const normalized = { first: { ...passage.first }, last: { ...passage.last } };
  return { id: translation + ':' + passageKey(normalized), passage: normalized, translation, addedAt: now.toISOString() };
}

export function addCard(state: MemoryState, card: MemoryCard, collectionId = '') {
  const collection = state.collections[collectionId];
  const alreadySaved = !!state.cards[card.id];
  if (alreadySaved && (!collection || collection.cards.includes(card.id))) return null;
  return {
    data: {
      ...state,
      cards: alreadySaved ? state.cards : { ...state.cards, [card.id]: card },
      collections: collection ? {
        ...state.collections, [collectionId]: { ...collection, cards: [...collection.cards, card.id] },
      } : state.collections,
    },
    result: true,
  };
}

export function saveCollection(state: MemoryState, id: string, rawName: string) {
  const name = rawName.normalize('NFC').trim().replace(/\s+/gu, ' ');
  if (!name || name.length > 70) throw new Error('invalid-collection-name');
  if (Object.values(state.collections).some((item) => item.id !== id
    && item.name.toLowerCase() === name.toLowerCase())) throw new Error('duplicate-collection-name');
  const collection = { id, name, cards: state.collections[id]?.cards ?? [] };
  return { data: { ...state, collections: { ...state.collections, [id]: collection } }, result: collection };
}

export function removeFromCollection(state: MemoryState, id: string, cardId: string) {
  const collection = state.collections[id];
  if (!collection?.cards.includes(cardId)) return null;
  return {
    data: { ...state, collections: {
      ...state.collections, [id]: { ...collection, cards: collection.cards.filter((key) => key !== cardId) },
    } },
    result: true,
  };
}

export function deleteCollection(state: MemoryState, id: string) {
  if (!state.collections[id]) return null;
  const collections = { ...state.collections };
  delete collections[id];
  return { data: { ...state, collections }, result: true };
}

export function makeSession(kind: SessionKind, queue: Question[], strictness: Strictness, now: Date): MemorySession {
  return {
    id: crypto.randomUUID(), kind, startedAt: now.toISOString(), completedAt: null, strictness,
    index: 0, draft: emptyDraft(), queue, correct: 0, learned: 0, mastered: 0,
  };
}

export function matchesPosition(session: MemorySession | null, expected: SessionPosition): session is MemorySession {
  return !!session && session.id === expected.id && session.index === expected.index && !session.completedAt;
}

export function setSession(state: MemoryState, session: MemorySession) {
  return { ...state, sessions: { ...state.sessions, [session.kind]: session } };
}

export function saveDraft(state: MemoryState, kind: SessionKind, expected: SessionPosition, draft: AnswerDraft) {
  const session = state.sessions[kind];
  return matchesPosition(session, expected)
    ? { data: setSession(state, { ...session, draft }), result: true } : null;
}
