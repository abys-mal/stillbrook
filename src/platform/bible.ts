import { invoke } from '@tauri-apps/api/core';
import { writeWork } from '../data/restart-work';
import { annotationChange, annotationKey, type Annotation, type AnnotationEdit } from '../bible/records';
import type { Passage } from '../bible/reference';
import { desktop } from './index';
import { openLocalDatabase } from './web';

export type BibleRecords = Record<string, unknown>;
const annotationPrefix = 'annotation:';

type AnnotationResult = { entries: BibleRecords; complete: boolean; conflict: boolean };
export interface BibleRepository {
  load(): Promise<BibleRecords>;
  get(key: string): Promise<unknown>;
  write(changes: BibleRecords): Promise<void>;
  annotate(passage: Passage, edit: AnnotationEdit, savedKey?: string): Promise<AnnotationResult>;
}

export function updateAnnotations(current: BibleRecords, result: AnnotationResult): BibleRecords {
  const records = result.complete
    ? Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(annotationPrefix))) : { ...current };
  for (const [key, value] of Object.entries(result.entries)) {
    if (value === null) delete records[key];
    else records[key] = value;
  }
  return records;
}

function prepareEdit(records: BibleRecords, passage: Passage, key: string, edit: AnnotationEdit) {
  if ('note' in edit) {
    const latest = (records[key] as Annotation | null)?.note ?? '';
    if (latest !== edit.expectedNote && latest !== edit.note) return null;
    return annotationChange(records, passage, { note: edit.note }, key);
  }
  return annotationChange(records, passage, edit, key);
}

export async function createBibleRepository(): Promise<BibleRepository> {
  if (desktop) {
    const load = () => invoke<BibleRecords>('load_bible_state');
    const get = (key: string) => invoke('load_bible_record', { key });
    return {
      load, get,
      write(changes) { return writeWork(() => invoke<void>('write_bible_state', { changes })); },
      annotate(passage, edit, savedKey = annotationKey(passage)) { return writeWork(async () => {
        const complete = 'color' in edit;
        for (let attempt = 0; attempt < 5; attempt++) {
          const expected = complete
            ? Object.fromEntries(Object.entries(await load()).filter(([name]) => name.startsWith(annotationPrefix)))
            : { [savedKey]: await get(savedKey) ?? null };
          const changes = prepareEdit(expected, passage, savedKey, edit);
          if (!changes) return { entries: expected, complete, conflict: true };
          if (await invoke<boolean>('write_bible_state', { changes, expectedAnnotations: expected, complete })) {
            return { entries: { ...expected, ...changes }, complete, conflict: false };
          }
        }
        throw Error('annotation-revision-conflict');
      }); },
    };
  }
  const db = await openLocalDatabase();
  return {
    get: (key) => db.get('bible', key),
    async load() {
      const tx = db.transaction('bible');
      const [keys, values] = await Promise.all([tx.store.getAllKeys(), tx.store.getAll(), tx.done]);
      return Object.fromEntries(keys.map((key, index) => [key, values[index]]));
    },
    write(changes) { return writeWork(async () => {
      const tx = db.transaction('bible', 'readwrite');
      await Promise.all([tx.done, ...Object.entries(changes).map(async ([key, value]) => {
        if (key.startsWith('listen:') && await tx.store.getKey(key) !== undefined) return;
        if (value === null) await tx.store.delete(key);
        else await tx.store.put(value, key);
      })]);
    }); },
    annotate(passage, edit, savedKey = annotationKey(passage)) { return writeWork(async () => {
      const range = { first: { ...passage.first }, last: { ...passage.last } };
      const complete = 'color' in edit;
      const tx = db.transaction('bible', 'readwrite');
      const store = tx.store;
      try {
        let expected: BibleRecords;
        if (complete) {
          const ids = IDBKeyRange.bound(annotationPrefix, 'annotation;', false, true);
          const [keys, values] = await Promise.all([store.getAllKeys(ids), store.getAll(ids)]);
          expected = Object.fromEntries(keys.map((key, index) => [key, values[index]]));
        } else {
          expected = { [savedKey]: await store.get(savedKey) ?? null };
        }
        const changes = prepareEdit(expected, range, savedKey, edit);
        if (changes) {
          await Promise.all(Object.entries(changes).map(([key, value]) => value === null ? store.delete(key) : store.put(value, key)));
        }
        await tx.done;
        return { entries: { ...expected, ...changes }, complete, conflict: !changes };
      } catch (error) {
        try { tx.abort(); } catch { /* The browser may already have aborted the transaction. */ }
        await tx.done.catch(() => {});
        throw error;
      }
    }); },
  };
}
