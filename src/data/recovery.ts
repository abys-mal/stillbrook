import { openLocalDatabase } from '../platform/web';
import { backupLimit, checksum, encodeBackup, inspectBackup, toBase64, validate, type Personal } from './format';

type RecoveryData = Personal<Blob>;
type Store = Awaited<ReturnType<typeof openLocalDatabase>>;
type RecoveryIndex = {
  token: string;
  data: RecoveryData;
  media: Record<string, string>;
  backgrounds: string[];
  portable: boolean;
};
const mediaKey = (token: string, id: string) => 'recovery-media:' + token + ':' + id;
const photoKey = (token: string, id: string) => 'recovery-photo:' + token + ':' + id;

export async function portableData(data: RecoveryData): Promise<Personal> {
  const backgrounds: Personal['backgrounds'] = {};
  for (const [id, blob] of Object.entries(data.backgrounds)) backgrounds[id] = toBase64(new Uint8Array(await blob.arrayBuffer()));
  return { ...data, backgrounds };
}

export function recoveryFailure(error: unknown): Error {
  const name = error instanceof Error || error instanceof DOMException ? error.name : '';
  const description = String(error);
  const code = description.includes('backup-local-') ? description.replace(/^Error: /, '')
    : name === 'QuotaExceededError' ? 'backup-local-quota'
    : name === 'NotAllowedError' || name === 'SecurityError' ? 'backup-local-permission' : 'backup-local-write';
  return Error(code, { cause: error });
}

export async function verifyPhoto(id: string, blob: Blob) {
  const header = new Uint8Array(await blob.slice(0, 3).arrayBuffer());
  if (header[0] !== 255 || header[1] !== 216 || header[2] !== 255 ||
    id !== 'local-' + await checksum(await blob.arrayBuffer())) throw Error('backup-local-damaged');
}

function containsPortable(data: RecoveryData, metadata: RecoveryData) {
  let bytes = new Blob([JSON.stringify(JSON.stringify(metadata))]).size + 1024;
  for (const [key, value] of Object.entries(data.core.resourceMedia)) bytes += key.length + value.length + 16;
  for (const [key, value] of Object.entries(data.backgrounds)) bytes += key.length + Math.ceil(value.size / 3) * 4 + 16;
  return bytes <= backupLimit;
}

export async function stageRecovery(db: Store, token: string, data: RecoveryData) {
  try {
    // The portable validator still enforces logical and per-record bounds. Total size is governed by durable storage.
    validate({ ...data, backgrounds: {} }, true);
    const media: Record<string, string> = {};
    for (const [key, value] of Object.entries(data.core.resourceMedia)) media[key] = await checksum(value);
    const backgrounds = Object.keys(data.backgrounds);
    for (const id of backgrounds) await verifyPhoto(id, data.backgrounds[id]);
    const metadata = { ...data, core: { ...data.core, resourceMedia: {} }, backgrounds: {} };
    const entry: RecoveryIndex = { token, data: metadata, media, backgrounds, portable: containsPortable(data, metadata) };
    const tx = db.transaction('transfer', 'readwrite', { durability: 'strict' });
    try {
      if (await tx.store.get('pending')) throw Error('backup-recovery');
      const orphan = await tx.store.get('staged-recovery') as RecoveryIndex | undefined;
      if (orphan) await removeRows(tx.store, orphan);
      await tx.store.put(entry, 'staged-recovery');
      for (const [id, value] of Object.entries(data.core.resourceMedia)) await tx.store.put(value, mediaKey(token, id));
      for (const [id, blob] of Object.entries(data.backgrounds)) await tx.store.put(blob, photoKey(token, id));
      await tx.done;
    } catch (error) {
      try { tx.abort(); } catch { /* Already aborted. */ }
      await tx.done.catch(() => {});
      throw error;
    }
    return entry.portable;
  } catch (error) {
    if (String(error).includes('backup-recovery')) throw error;
    throw recoveryFailure(error);
  }
}

async function removeRows(store: { delete(key: string): Promise<void> }, entry: RecoveryIndex) {
  for (const id of Object.keys(entry.media)) await store.delete(mediaKey(entry.token, id));
  for (const id of entry.backgrounds) await store.delete(photoKey(entry.token, id));
}

export async function finishRecovery(db: Store, token?: string, preserveOld = false) {
  const tx = db.transaction('transfer', 'readwrite', { durability: 'strict' });
  try {
    if (token) {
      const entry = await tx.store.get('staged-recovery') as RecoveryIndex | undefined;
      if (!entry || entry.token !== token) throw Error('backup-local-damaged');
      if (preserveOld) await removeRows(tx.store, entry);
      else {
        const prior = await tx.store.get('safety') as RecoveryIndex | Blob | undefined;
        if (prior && !(prior instanceof Blob)) await removeRows(tx.store, prior);
        await tx.store.put(entry, 'safety');
      }
      await tx.store.delete('staged-recovery');
    }
    await tx.store.delete('pending');
    await tx.done;
  } catch (error) {
    try { tx.abort(); } catch { /* Already aborted. */ }
    await tx.done.catch(() => {});
    throw error;
  }
}

async function currentRecovery(db: Store, token?: string) {
  if (token) {
    const entry = await db.get('transfer', 'staged-recovery') as RecoveryIndex | undefined;
    if (entry?.token !== token) throw Error('backup-local-damaged');
    return entry;
  }
  return db.get('transfer', 'safety') as Promise<RecoveryIndex | Blob | undefined>;
}

export async function safetyMode(db: Store, token?: string): Promise<'portable' | 'local' | undefined> {
  const entry = await currentRecovery(db, token);
  return entry ? entry instanceof Blob || entry.portable ? 'portable' : 'local' : undefined;
}

export async function loadRecovery(db: Store, token?: string): Promise<RecoveryData | Blob | undefined> {
  const entry = await currentRecovery(db, token);
  if (!entry || entry instanceof Blob) return entry;
  const tx = db.transaction('transfer');
  const [media, photos] = await Promise.all([
    Promise.all(Object.keys(entry.media).map(async (id) => [id, await tx.store.get(mediaKey(entry.token, id))] as const)),
    Promise.all(entry.backgrounds.map(async (id) => [id, await tx.store.get(photoKey(entry.token, id))] as const)),
    tx.done,
  ]);
  const data: RecoveryData = { ...entry.data, core: { ...entry.data.core, resourceMedia: {} }, backgrounds: {} };
  for (const [id, value] of media) {
    if (typeof value !== 'string' || await checksum(value) !== entry.media[id]) throw Error('backup-local-damaged');
    data.core.resourceMedia[id] = value;
  }
  for (const [id, blob] of photos) {
    if (!(blob instanceof Blob)) throw Error('backup-local-damaged');
    await verifyPhoto(id, blob);
    data.backgrounds[id] = blob;
  }
  return data;
}

export async function portableSafety(data: RecoveryData): Promise<Blob> {
  const blob = await encodeBackup(await portableData(data), true);
  await inspectBackup(blob);
  return blob;
}

