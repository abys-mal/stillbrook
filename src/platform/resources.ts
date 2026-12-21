import { invoke } from '@tauri-apps/api/core';
import { writeWork } from '../data/restart-work';
import { readResources, type MediaChange, type ResourceData } from '../resources/model';
import { desktop } from './index';
import { openLocalDatabase } from './web';
import { activityRecorded } from './progress';

interface Snapshot { revision: number; data: ResourceData }
export async function loadResources(): Promise<Snapshot> {
  const stored = desktop ? await invoke<{ revision: number; data: unknown }>('load_resources')
    : await (await openLocalDatabase()).get('resources', 'local');
  return { revision: stored?.revision ?? 0, data: readResources(stored?.data) };
}
async function commitResources(revision: number, data: ResourceData, media: MediaChange[]) {
  const portable: ResourceData = JSON.parse(JSON.stringify(data));
  if (desktop) return invoke<boolean>('commit_resources', { revision, data: portable, media });
  const tx = (await openLocalDatabase()).transaction(['resources', 'resourceMedia'], 'readwrite');
  try {
    const snapshot = tx.objectStore('resources');
    const current = await snapshot.get('local');
    if ((current?.revision ?? 0) !== revision) { await tx.done; return false; }
    const assets = tx.objectStore('resourceMedia');
    for (const item of media) {
      if (item.data === null) await assets.delete(item.key);
      else await assets.put(item.data, item.key);
    }
    await snapshot.put({ revision: revision + 1, data: portable }, 'local');
    await tx.done;
    return true;
  } catch (error) {
    try { tx.abort(); } catch { /* Already closed. */ }
    await tx.done.catch(() => undefined);
    throw error;
  }
}
export type ResourceChange = (current: ResourceData) => ResourceData | null;
export function changeResources(update: ResourceChange, media: MediaChange[] = []) {
  return writeWork(() => change(update, media));
}

async function change(update: ResourceChange, media: MediaChange[]) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await loadResources();
    const next = update(current.data);
    if (!next) return current;
    if (await commitResources(current.revision, next, media)) {
      if (next.events !== current.data.events) activityRecorded();
      return { revision: current.revision + 1, data: next };
    }
  }
  throw Error('resource-revision-conflict');
}
export async function storedMedia(key: string) {
  if (desktop) return invoke<string | null>('read_resource_media', { key });
  return (await (await openLocalDatabase()).get('resourceMedia', key)) ?? null;
}
