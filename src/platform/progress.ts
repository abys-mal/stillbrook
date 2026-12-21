import { invoke } from '@tauri-apps/api/core';
import { normalizeSettings } from '../lib/profile';
import { reconcile, summarize } from '../progress/ledger';
import { observe, readProgress, type Day, type ProgressState } from '../progress/model';
import { fromSources, type ProgressSources } from '../progress/sources';
import { desktop } from './index';
import { openLocalDatabase } from './web';

interface ProgressInput { revision: number; data: unknown; settings: unknown; sources: ProgressSources }
const activityChanged = 'stillbrook:activity-recorded';

export function activityRecorded() {
  window.dispatchEvent(new Event(activityChanged));
}

export function onActivityRecorded(listener: () => void) {
  window.addEventListener(activityChanged, listener);
  return () => window.removeEventListener(activityChanged, listener);
}

async function load(): Promise<ProgressInput> {
  if (desktop) return invoke('load_progress');
  const db = await openLocalDatabase();
  const tx = db.transaction(['bible', 'memoryEvents', 'profile', 'progress', 'resources']);
  const range = IDBKeyRange.bound('qualification:', 'qualification;', false, true);
  const listenRange = IDBKeyRange.bound('listen:', 'listen;', false, true);
  const chapters = tx.objectStore('bible');
  const [keys, records, listenKeys, listenRecords, memory, stored, profile, resources] = await Promise.all([
    chapters.getAllKeys(range), chapters.getAll(range), chapters.getAllKeys(listenRange), chapters.getAll(listenRange), tx.objectStore('memoryEvents').getAll(),
    tx.objectStore('progress').get('local'), tx.objectStore('profile').get('local'), tx.objectStore('resources').get('local'), tx.done,
  ]);
  return {
    revision: stored?.revision ?? 0, data: stored?.data ?? null, settings: profile?.settings,
    sources: { chapters: Object.fromEntries([
      ...keys.map((key, index) => [key, records[index]]),
      ...listenKeys.map((key, index) => [key, listenRecords[index]]),
    ]), memory, resources: (resources?.data as { events?: unknown } | undefined)?.events },
  };
}

async function commit(revision: number, data: ProgressState): Promise<boolean> {
  if (desktop) return invoke('commit_progress', { revision, data });
  const tx = (await openLocalDatabase()).transaction('progress', 'readwrite');
  const current = await tx.store.get('local');
  const accepted = (current?.revision ?? 0) === revision;
  if (accepted) await tx.store.put({ revision: revision + 1, data }, 'local');
  await tx.done;
  return accepted;
}

export async function refreshProgress() {
  const seed = Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) => value.toString(16).padStart(8, '0')).join('');
  for (let attempt = 0; attempt < 5; attempt++) {
    const input = await load();
    const now = observe(new Date());
    const settings = normalizeSettings(input.settings);
    const preferences = { autoFreeze: settings.autoFreeze, targets: {
      reading: settings.trackReadingGoal ? settings.readingGoal : 0,
      memory: settings.trackMemoryGoal ? settings.memoryGoal : 0,
    } };
    const next = reconcile(readProgress(input.data), fromSources(input.sources), now, preferences, seed);
    if (!next.changed || await commit(input.revision, next.state)) {
      return { ...next, day: now.day, summary: summarize(next.state, now.day) };
    }
  }
  throw new Error('progress-revision-conflict');
}

export type ProgressView = Awaited<ReturnType<typeof refreshProgress>>;

export async function reserveReminder(day: Day) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const input = await load();
    const state = readProgress(input.data);
    if (!state || state.reminders[day] || observe(new Date()).day !== day || summarize(state, day).today.active) return false;
    if (await commit(input.revision, { ...state, reminders: { ...state.reminders, [day]: true } })) return true;
  }
  return false;
}
