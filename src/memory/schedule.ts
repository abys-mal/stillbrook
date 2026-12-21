import { chapterKey } from '../bible/reference';
import { localDay } from '../bible/records';
import {
  emptyDraft, matchesPosition, setSession, successfulGrade, type Difficulty, type Exercise, type Grade,
  type MemoryCard, type MemoryEvent, type MemorySession, type MemoryState, type Question, type Schedule,
  phraseLimit, type PracticeEvidence, type RecallObservation, type SessionKind, type SessionPosition,
} from './model';

const batchSize = 20;
export function addDays(day: string, offset: number) {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date + offset)).toISOString().slice(0, 10);
}

export function cardStatus(record?: Schedule): 'newCard' | 'learning' | 'reviewing' | 'mastered' {
  if (!record) return 'newCard';
  if (record.repetitions >= 4 && record.interval >= 21 && record.recallPasses >= 2) return 'mastered';
  return record.repetitions < 2 ? 'learning' : 'reviewing';
}

export function troublesomePhrase(evidence?: PracticeEvidence) {
  let focus: number | undefined;
  let count = 1;
  evidence?.misses.forEach((misses, index) => { if (misses > count) { focus = index; count = misses; } });
  return focus;
}

export function reviewReason(record: Schedule, evidence: PracticeEvidence | undefined, day: string): 'phraseReview' | 'lapseReview' | 'olderReview' | null {
  if (troublesomePhrase(evidence) !== undefined) return 'phraseReview';
  if (record.lastGrade < 3 || (record.lapses >= 2 && record.repetitions < 3)) return 'lapseReview';
  if (localDay(new Date(record.reviewedAt)) <= addDays(day, -30)) return 'olderReview';
  return null;
}

function question(card: MemoryCard, day: string, record?: Schedule, evidence?: PracticeEvidence): Question {
  const long = chapterKey(card.passage.first) !== chapterKey(card.passage.last) ||
    card.passage.last.verse - card.passage.first.verse >= 2;
  if (!record) return { card, exercise: long ? 'cumulative' : 'flashcard', difficulty: 'gentle' };
  const focus = troublesomePhrase(evidence);
  if (focus !== undefined && focus < phraseLimit && evidence?.lastExercise !== 'targeted') {
    return { card, exercise: 'targeted', difficulty: 'gentle', focus };
  }
  let difficulty: Difficulty = 'steady';
  let rotation: Exercise[] = ['blanks', 'hints', 'progressive', 'scramble', 'recall', 'reference'];
  const recovering = record.ease <= 1.65 && record.repetitions < 3;
  if (record.lastGrade < 3 || recovering) {
    difficulty = 'gentle';
    rotation = long ? ['cumulative', 'progressive', 'hints'] : ['blanks', 'hints', 'progressive'];
  } else if (record.repetitions >= 3 && record.lastGrade >= 4) {
    difficulty = 'challenge';
    rotation = long ? ['recall', 'reference', 'sequence'] : ['recall', 'reference', 'scramble'];
  } else if (long) {
    rotation = ['cumulative', 'progressive', 'sequence', 'recall'];
  }
  if (record.lastGrade >= 3 && localDay(new Date(record.reviewedAt)) <= addDays(day, -30)) {
    return { card, difficulty: 'steady', exercise: long ? 'cumulative' : 'recall' };
  }
  const chosen = (record.attempts - 1) % rotation.length;
  const repeated = rotation[chosen] === evidence?.lastExercise;
  const offset = repeated && evidence && evidence.lastScore < .9 ? 1 : 0;
  return { card, difficulty, exercise: rotation[(chosen + offset) % rotation.length] };
}

export function reviewPlan(state: MemoryState, goal: number, now: Date) {
  const day = localDay(now);
  const cards = Object.values(state.cards);
  const introduced = Object.values(state.schedules).filter((record) => record.introducedDay === day).length;
  const remaining = Math.max(0, goal - introduced);
  const due = cards.filter((card) => state.schedules[card.id]?.due <= day)
    .sort((a, b) => {
      const first = state.schedules[a.id], second = state.schedules[b.id];
      return Number(second.lastGrade < 3) - Number(first.lastGrade < 3)
        || first.ease - second.ease || first.due.localeCompare(second.due) || a.id.localeCompare(b.id);
    });
  const fresh = cards.filter((card) => !state.schedules[card.id])
    .sort((a, b) => a.addedAt.localeCompare(b.addedAt) || a.id.localeCompare(b.id));
  const queue = [...due, ...fresh.slice(0, remaining)].slice(0, batchSize)
    .map((card) => question(card, day, state.schedules[card.id], state.practiceEvidence?.[card.id]));
  return { day, introduced, due: due.length, newAvailable: Math.min(remaining, fresh.length), queue };
}

export function reschedule(previous: Schedule | undefined, grade: Grade, exercise: Exercise, now: Date): Schedule {
  const day = localDay(now);
  const date = now.toISOString();
  const success = successfulGrade(grade);
  const repetitions = success ? (previous?.repetitions ?? 0) + 1 : 0;
  const difficulty = 5 - grade;
  const ease = Math.max(1.3, Math.round(((previous?.ease ?? 2.5)
    + .1 - difficulty * (.08 + difficulty * .02)) * 100) / 100);
  const interval = repetitions < 2 ? 1 : repetitions === 2 ? 6
    : Math.min(365, Math.ceil((previous?.interval ?? 6) * ease));
  const recallPasses = success ? (previous?.recallPasses ?? 0)
    + (grade >= 4 && (exercise === 'recall' || exercise === 'reference' || exercise === 'progressive' || exercise === 'study' || exercise === 'cumulative' || exercise === 'targeted') ? 1 : 0) : 0;
  const record: Schedule = {
    algorithm: 'sm2-v1', introducedDay: previous?.introducedDay ?? day, due: addDays(day, interval),
    repetitions, interval, ease, attempts: (previous?.attempts ?? 0) + 1, lastGrade: grade,
    lapses: (previous?.lapses ?? 0) + (success ? 0 : 1), recallPasses,
    learnedAt: previous?.learnedAt ?? (success ? date : null), masteredAt: previous?.masteredAt ?? null, reviewedAt: date,
  };
  if (cardStatus(record) === 'mastered' && !record.masteredAt) record.masteredAt = date;
  return record;
}

export function submitGrade(state: MemoryState, kind: SessionKind, expected: SessionPosition, grade: Grade, now: Date, observation?: RecallObservation) {
  const current = state.sessions[kind];
  if (!matchesPosition(current, expected)) return null;
  const job = current.queue[current.index];
  if (!job) return null;
  const date = now.toISOString();
  const day = localDay(now);
  const index = current.index + 1;
  const completedAt = index === current.queue.length ? date : null;
  const session: MemorySession = { ...current, index, completedAt, draft: emptyDraft(), correct: current.correct + (successfulGrade(grade) ? 1 : 0) };
  const events: MemoryEvent[] = [];
  let data = state;
  if (observation && state.cards[job.card.id]) {
    const previous = state.practiceEvidence?.[job.card.id];
    const misses = [...(previous?.misses ?? Array<number>(phraseLimit).fill(0))];
    for (const { index, matched } of observation.phrases) {
      if (!Number.isInteger(index) || index < 0 || index >= phraseLimit) continue;
      misses[index] = matched ? Math.max(0, (misses[index] ?? 0) - 1) : Math.min(5, (misses[index] ?? 0) + 1);
    }
    data = { ...data, practiceEvidence: { ...data.practiceEvidence,
      [job.card.id]: { at: date, lastExercise: job.exercise, lastScore: observation.score, misses },
    } };
  }
  if (kind === 'guided') {
    const old = state.schedules[job.card.id];
    const next = reschedule(old, grade, job.exercise, now);
    data = { ...data, schedules: { ...state.schedules, [job.card.id]: next } };
    const common = {
      schemaVersion: 1, occurredAt: date, localDay: day, offsetMinutes: now.getTimezoneOffset(), sessionId: session.id,
      cardId: job.card.id, passage: job.card.passage, translation: job.card.translation, grade,
    } as const;
    if (old) {
      events.push({ ...common, id: session.id + ':' + current.index + ':review', type: 'scheduled-review-completed' });
    }
    if (!old?.learnedAt && next.learnedAt) {
      session.learned++;
      events.push({ ...common, id: job.card.id + ':learned', type: 'verse-learned' });
    }
    if (!old?.masteredAt && next.masteredAt) {
      session.mastered++;
      events.push({ ...common, id: job.card.id + ':mastered', type: 'verse-mastered' });
    }
    if (completedAt) {
      events.push({
        schemaVersion: 1, id: session.id + ':complete', type: 'review-session-completed', occurredAt: date,
        localDay: day, offsetMinutes: now.getTimezoneOffset(), sessionId: session.id, reviewedCards: index,
      });
    }
  }
  return { data: setSession(data, session), result: session, events };
}
