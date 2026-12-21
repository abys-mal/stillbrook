import { describe, expect, it } from 'vitest';
import { initialReward, normalizeSettings } from '../../src/lib/profile';
import { observe, type ProgressState } from '../../src/progress/model';
import { reconcile, summarize } from '../../src/progress/ledger';
import { combine } from '../../src/data/merge';
import { fromSources } from '../../src/progress/sources';
import { type MemoryEvent } from '../../src/memory/model';
import { emptyResources, type ResourceEvent } from '../../src/resources/model';
import { empty, encodeBackup, inspectBackup } from '../../src/data/format';

const date = new Date('2026-12-05T16:00:00.000Z');
const today = observe(date, 0);
const initial = () => reconcile(null, [], today, { autoFreeze: true, targets: { reading: 1, memory: 1 } }, 'local-seed').state;
const ref = { book: 'PSA', chapter: 23, verse: 2 };
const key = 'annotation:PSA.23.2-2';
function backup() {
  const data = empty();
  data.core.progress = initial();
  data.core.bible[key] = { first: ref, last: ref, bookmarked: true, color: null, note: 'A real note' };
  return data;
}

describe('portable backup format and merge', () => {
  it('authenticates the stored payload checksum before loading an older compatible v1 backup', async () => {
    const blob = await encodeBackup(backup(), false, date.toISOString());
    expect((await inspectBackup(blob)).data.core.bible[key]).toMatchObject({ note: 'A real note' });
    const changed = (await blob.text()).replace('A real note', 'a bad note');
    await expect(inspectBackup(new Blob([changed]))).rejects.toThrow('backup-integrity');
    await expect(inspectBackup(new Blob([(await blob.text()).replace('"version":1', '"version":3')]))).rejects.toThrow('backup-version');
  });

  it('round-trips the motion preference with other local settings', async () => {
    const data = backup();
    data.core.profile.settings = normalizeSettings({ motion: 'disabled', language: 'zh-Hant', readingGoal: 4 });
    const restored = (await inspectBackup(await encodeBackup(data, false))).data;
    expect(restored.core.profile.settings).toMatchObject({ motion: 'disabled', language: 'zh-Hant', readingGoal: 4 });
    expect(normalizeSettings({ language: 'en' }).motion).toBe('system');
  });

  it('preserves only one additional copy of a conflicting note', async () => {
    const one = backup(), two = backup();
    two.core.bible[key] = { first: ref, last: ref, bookmarked: false, color: 'rose', note: 'A second note' };
    const first = await combine(one, two, 'merge', false);
    const second = await combine(first.data, two, 'merge', false);
    expect(first.copies).toBe(1);
    expect(second.copies).toBe(0);
    expect(second.data).toEqual(first.data);
    expect(Object.keys(second.data.core.bible)).toHaveLength(2);
  });

  it.each(['merge', 'restore'] as const)('keeps source events for previously accepted credit during %s', async (mode) => {
    const pending = backup(), accepted = backup();
    const cardId = 'cuvt:PSA.23.2-2';
    const learned: MemoryEvent = {
      schemaVersion: 1, id: cardId + ':learned', type: 'verse-learned', sessionId: 'accepted-session',
      occurredAt: date.toISOString(), localDay: today.day, offsetMinutes: 0, cardId,
      passage: { first: ref, last: ref }, translation: 'cuvt', grade: 4,
    };
    const plan: ResourceEvent = {
      id: 'resource:plan-completed:sample-plan', kind: 'plan-completed', key: 'sample-plan',
      day: today.day, at: date.toISOString(), offsetMinutes: 0,
    };
    const later = new Date('2026-12-06T16:00:00.000Z');
    pending.core.memoryEvents[learned.id] = { ...learned, occurredAt: later.toISOString(), localDay: observe(later, 0).day, sessionId: 'other-session' };
    pending.core.resources = { ...emptyResources(), events: { [plan.id]: { ...plan, day: observe(later, 0).day, at: later.toISOString() } } };
    accepted.core.memoryEvents[learned.id] = learned;
    accepted.core.resources = { ...emptyResources(), events: { [plan.id]: plan } };
    const facts = fromSources({ chapters: {}, memory: [learned], resources: accepted.core.resources.events });
    accepted.core.progress = reconcile(accepted.core.progress, facts, today, { autoFreeze: true, targets: { reading: 1, memory: 1 } }, 'local-seed').state;

    const one = (await combine(pending, accepted, mode, false)).data;
    const two = (await combine(one, accepted, mode, false)).data;
    expect(one).toEqual(two);
    const restored = (await inspectBackup(await encodeBackup(two, false))).data;
    expect(restored.core.memoryEvents[learned.id]).toEqual(learned);
    expect(restored.core.resources?.events[plan.id]).toEqual(plan);
    expect(Object.values(restored.core.progress!.activities).map(({ id }) => id).sort()).toEqual(facts.map(({ id }) => id).sort());
    expect(summarize(restored.core.progress!, today.day).totalXp).toBe(summarize(accepted.core.progress, today.day).totalXp);
  });

  it('never recovers a spent starter freeze by restoring the same older snapshot', async () => {
    const old = backup(), current = backup();
    const consumed = 'freeze:use:2026-12-04';
    const now = current.core.progress as ProgressState;
    now.freezes[consumed] = { id: consumed, day: '2026-12-04', units: -1 };
    now.highWaterMs += 960_000;
    expect(now.freezes[initialReward].units).toBe(1);
    for (let i = 0; i < 3; i++) {
      current.core = (await combine(current, old, 'restore', false)).data.core;
      expect(summarize(current.core.progress!, today.day).freezes).toBe(0);
      expect(current.core.progress!.highWaterMs).toBe(now.highWaterMs);
      expect(reconcile(current.core.progress!, [], today, { autoFreeze: true, targets: { reading: 1, memory: 1 } }, 'another').rollback).toBe(true);
    }
  });
});
