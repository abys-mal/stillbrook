export const xp = {
  'chapter-read': 10, 'chapter-listened': 10, 'verse-learned': 20, 'scheduled-review': 5,
  'verse-mastered': 25, 'daily-quiz': 15, 'plan-completed': 50, goal: 10,
} as const;

export const streakRewards = [{ days: 7, units: 1 }, { days: 30, units: 1 }, { days: 100, units: 2 }] as const;
export const freezeLimit = 3;
export const rewardOdds = 97;
export const toleranceMs = 5 * 60_000;

export type Day = string;
export type GoalKind = 'reading' | 'memory';
export type Targets = Record<GoalKind, number>;
export interface ProgressPreferences { autoFreeze: boolean; targets: Targets }
export interface Observation { ms: number; day: Day; offset: number }

interface Entry { id: string; at: string; day: Day }
export type Activity = Entry & (
  | { kind: 'chapter-read' | 'chapter-listened'; chapter: string }
  | { kind: 'verse-learned' | 'scheduled-review' | 'verse-mastered'; verse: string; session: string }
  | { kind: 'review-session'; session: string }
  | { kind: 'daily-quiz' | 'plan-completed'; key: string }
);
export type SavedActivity = Activity & { streak: boolean };
export interface FreezeEntry { id: string; day: Day; units: number }
export interface ProgressState {
  version: 1;
  started: Day;
  closedThrough: Day;
  highWaterMs: number;
  offset: number;
  holdDay: Day | null;
  seed: string;
  autoFreeze: boolean;
  activities: Record<string, SavedActivity>;
  withheld: Record<string, true>;
  freezes: Record<string, FreezeEntry>;
  targets: Record<Day, Targets>;
  reminders: Record<Day, true>;
}

function dictionary(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readProgress(data: unknown): ProgressState | null {
  if (data == null) return null;
  if (!dictionary(data) || data.version !== 1 || !validDay(data.started) || !validDay(data.closedThrough) ||
    !Number.isFinite(data.highWaterMs) || typeof data.offset !== 'number' || typeof data.seed !== 'string' ||
    typeof data.autoFreeze !== 'boolean' || !dictionary(data.activities) || !dictionary(data.withheld) ||
    !dictionary(data.freezes) || !dictionary(data.targets) || !dictionary(data.reminders)) {
    throw new Error('invalid-progress-state');
  }
  return data as unknown as ProgressState;
}

export function validDay(value: unknown): value is Day {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

export function shiftDay(day: Day, delta: number): Day {
  return new Date(Date.parse(day + 'T00:00:00Z') + 86_400_000 * delta).toISOString().slice(0, 10);
}

export function observe(date: Date, offset = date.getTimezoneOffset()): Observation {
  const ms = date.getTime();
  return { ms, day: new Date(ms - offset * 60_000).toISOString().slice(0, 10), offset };
}

export function levelAt(total: number) {
  let level = 1;
  let start = 0;
  let requirement = 100;
  while (total >= start + requirement) {
    level++;
    start += requirement;
    requirement += 25;
  }
  return { level, earned: total - start, requirement };
}
