import { invoke } from '@tauri-apps/api/core';
import { writeWork } from '../data/restart-work';
import { desktop } from './index';
import { openLocalDatabase } from './web';
import { emptyMemory, readMemory, type MemoryEvent, type MemoryState } from '../memory/model';

export interface MemorySnapshot { revision: number; data: MemoryState }
interface StoredMemory { revision: number; data: unknown }
export interface MemoryChange<T> { data: MemoryState; result: T; events?: readonly MemoryEvent[] }

function snapshot(stored?: StoredMemory | null): MemorySnapshot {
  return stored ? { revision: stored.revision, data: readMemory(stored.data) } : { revision: 0, data: emptyMemory() };
}

export async function loadMemory(): Promise<MemorySnapshot> {
  if (desktop) return snapshot(await invoke('load_memory_state'));
  return snapshot(await (await openLocalDatabase()).get('memory', 'local'));
}

async function commitMemory(revision: number, data: MemoryState, events: readonly MemoryEvent[]): Promise<MemorySnapshot> {
  // Unwrap reactive settings/drafts at the persistence boundary for IndexedDB structured cloning.
  const portable: MemoryState = JSON.parse(JSON.stringify(data));
  if (desktop) return snapshot(await invoke('commit_memory_state', { revision, data: portable, events }));
  const tx = (await openLocalDatabase()).transaction(['memory', 'memoryEvents'], 'readwrite');
  try {
    const memory = tx.objectStore('memory');
    const ordered = tx.objectStore('memoryEvents');
    const current = await memory.get('local');
    if ((current?.revision ?? 0) !== revision) throw new Error('memory-revision-conflict');
    const next = { revision: revision + 1, data: portable };
    await memory.put(next, 'local');
    for (const event of events) {
      if (await ordered.getKey(event.id) === undefined) await ordered.add(event, event.id);
    }
    await tx.done;
    return next;
  } catch (error) {
    try { tx.abort(); } catch { /* Already closed. */ }
    await tx.done.catch(() => undefined);
    throw error;
  }
}

export function changeMemory<T>(transform: (state: MemoryState) => MemoryChange<T> | null) {
  return writeWork(async () => change(transform));
}

async function change<T>(transform: (state: MemoryState) => MemoryChange<T> | null) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await loadMemory();
    const next = transform(current.data);
    if (!next) return { snapshot: current, result: null };
    try {
      return { snapshot: await commitMemory(current.revision, next.data, next.events ?? []), result: next.result };
    } catch (error) {
      if (!String(error).includes('memory-revision-conflict') || attempt === 3) throw error;
    }
  }
  throw new Error('memory-revision-conflict');
}
