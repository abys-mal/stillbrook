import { invoke } from '@tauri-apps/api/core';
import { desktop } from '../platform';
import { openLocalDatabase, type StillbrookSchema } from '../platform/web';
import { openCreatorLibrary } from '../creator/library';
import { tellOtherWindows, transferGenerationKey, withTransferLock } from './transfer-channel';
import type { IDBPTransaction } from 'idb';
import { audioBackup, checksum, empty, fromBase64, inspectBackup, stable, type AudioBackup, type Core, type Personal, type Rows } from './format';
import { finishRecovery, loadRecovery, portableData, portableSafety, recoveryFailure, safetyMode, stageRecovery } from './recovery';

const stores = ['profile', 'bible', 'memory', 'memoryEvents', 'progress', 'resources', 'resourceMedia', 'rewards', 'transfer'] as const;
type Transaction = IDBPTransaction<StillbrookSchema, typeof stores, 'readonly'>
  | IDBPTransaction<StillbrookSchema, typeof stores, 'readwrite'>;
const audioKey = 'stillbrook:audio:v1';
export interface Auxiliary { designs: Personal['designs']; backgrounds: Rows<Blob>; audio: AudioBackup }
interface Pending {
  token: string;
  priorToken?: string | null;
  priorAudio?: string | null;
  recovery?: string;
  recoveryMerge?: boolean;
  auxiliary: Auxiliary;
  rollback?: { expected: string; token: string };
  conflict?: true;
}
interface TransferVersion { token: string | null; stamp: string }
interface TransferSnapshot extends TransferVersion { core: Core }
const pairs = <T>(ids: string[], values: T[]): Rows<T> => Object.fromEntries(ids.map((id, index) => [id, values[index]]));

async function fromWeb(tx: Transaction, media: boolean): Promise<Core> {
  const profileStore = tx.objectStore('profile');
  const [profile, bibleKeys, bible, memory, events, progress, resources, rewardKeys, rewards, mediaKeys, attachments] = await Promise.all([
    profileStore.get('local'), tx.objectStore('bible').getAllKeys(), tx.objectStore('bible').getAll(),
    tx.objectStore('memory').get('local'), tx.objectStore('memoryEvents').getAll(), tx.objectStore('progress').get('local'),
    tx.objectStore('resources').get('local'), tx.objectStore('rewards').getAllKeys(), tx.objectStore('rewards').getAll(),
    media ? tx.objectStore('resourceMedia').getAllKeys() : [], media ? tx.objectStore('resourceMedia').getAll() : [],
  ]);
  return {
    profile: profile ? { onboarding: profile.onboarding, settings: profile.settings as Core['profile']['settings'] } : empty().core.profile,
    bible: pairs(bibleKeys, bible), memory: (memory?.data ?? null) as Core['memory'],
    memoryEvents: Object.fromEntries(events.map((event) => [event.id, event])),
    progress: (progress?.data ?? null) as Core['progress'], resources: (resources?.data ?? null) as Core['resources'],
    resourceMedia: pairs(mediaKeys, attachments), rewards: pairs(rewardKeys, rewards.map(({ awardedAt }) => awardedAt)),
  };
}

async function snapshot(media: boolean): Promise<TransferSnapshot> {
  if (desktop) return invoke('snapshot_personal', { media });
  const db = await openLocalDatabase();
  const tx = db.transaction(stores);
  const [core, token] = await Promise.all([fromWeb(tx, media), tx.objectStore('transfer').get('core-token')]);
  await tx.done;
  return { core, token: token as string | undefined ?? null, stamp: '' };
}

export async function auxiliary(media: boolean) {
  const db = await openCreatorLibrary();
  const tx = db.transaction(['designs', 'backgrounds']);
  const [designs, id, blobs] = await Promise.all([
    tx.objectStore('designs').getAll(),
    media ? tx.objectStore('backgrounds').getAllKeys() : [],
    media ? tx.objectStore('backgrounds').getAll() : [],
  ]);
  await tx.done;
  let audio: unknown;
  try { audio = JSON.parse(localStorage.getItem(audioKey) ?? '{}'); } catch { /* Unavailable snapshot. */ }
  return { designs: Object.fromEntries(designs.map((row) => [row.id, row])), backgrounds: pairs(id, blobs), audio: audioBackup(audio) };
}

export async function privateSizes() {
  const [audioBytes, extra] = await Promise.all([mediaSize(), auxiliary(true)]);
  return { personalMedia: audioBytes + Object.values(extra.backgrounds).reduce((sum, blob) => sum + blob.size, 0), caches: 0 };
}

async function mediaSize() {
  if (desktop) return invoke<number>('personal_media_size');
  const tx = (await openLocalDatabase()).transaction('resourceMedia');
  let size = 0;
  for (let cursor = await tx.store.openCursor(); cursor; cursor = await cursor.continue()) {
    const value = cursor.value;
    size += Math.floor(value.length * 3 / 4) - (value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0);
  }
  await tx.done;
  return size;
}

export async function captureLocal(media: boolean) {
  const [current, extras] = await Promise.all([snapshot(media), auxiliary(media)]);
  return { ...current, data: { ...extras, core: current.core } };
}

export async function capture(media: boolean) {
  const current = await captureLocal(media);
  return { ...current, data: await portableData(current.data) };
}

function sameCore(left: Core, right: Core) {
  const { resourceMedia: a, ...leftMeta } = left;
  const { resourceMedia: b, ...rightMeta } = right;
  return Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([id, value]) => b[id] === value) &&
    stable(leftMeta) === stable(rightMeta);
}

async function webDigest(core: Core) {
  const { resourceMedia, ...metadata } = core;
  const media: Record<string, string> = {};
  for (const [id, value] of Object.entries(resourceMedia)) media[id] = await checksum(value);
  return checksum(stable({ metadata, media }));
}

async function applyWeb(expected: TransferSnapshot, next: Core, pending: Pending, token: string) {
  const tx = (await openLocalDatabase()).transaction(stores, 'readwrite', { durability: 'strict' });
  try {
    const journal = tx.objectStore('transfer');
    if ((await journal.get('core-token') ?? null) !== expected.token || !sameCore(await fromWeb(tx, true), expected.core)) {
      await tx.done;
      return null;
    }
    await journal.put(pending, 'pending');
    await journal.put(token, 'core-token');
    const profiles = tx.objectStore('profile');
    const profile = await profiles.get('local');
    await profiles.put({ ...next.profile, revision: (profile?.revision ?? 0) + 1 }, 'local');
    for (const [name, data] of [['memory', next.memory], ['resources', next.resources], ['progress', next.progress]] as const) {
      const store = tx.objectStore(name);
      await store.put({ data, revision: ((await store.get('local'))?.revision ?? 0) + 1 }, 'local');
    }
    const bible = tx.objectStore('bible'), history = tx.objectStore('memoryEvents');
    const rewards = tx.objectStore('rewards'), assets = tx.objectStore('resourceMedia');
    await Promise.all([bible.clear(), history.clear(), rewards.clear(), assets.clear()]);
    for (const [id, value] of Object.entries(next.bible)) await bible.put(value, id);
    for (const [id, value] of Object.entries(next.memoryEvents)) await history.put(value, id);
    for (const [id, value] of Object.entries(next.rewards)) await rewards.put({ awardedAt: value }, id);
    for (const [id, value] of Object.entries(next.resourceMedia)) await assets.put(value, id);
    await tx.done;
    return true as const;
  } catch (err) {
    try { tx.abort(); } catch { /* Already closed. */ }
    await tx.done.catch(() => {});
    throw err;
  }
}

export function toLocal(next: Personal): Personal<Blob> {
  return { ...next, backgrounds: Object.fromEntries(Object.entries(next.backgrounds).map(([id, bytes]) =>
    [id, new Blob([fromBase64(bytes)], { type: 'image/jpeg' })])) };
}

function prepareExtras({ designs, backgrounds, audio }: Personal<Blob>): Auxiliary { return { designs, backgrounds, audio }; }
async function finalizeTransfer(data: Auxiliary, priorAudio?: string | null) {
  const db = await openCreatorLibrary();
  const tx = db.transaction(['designs', 'backgrounds'], 'readwrite', { durability: 'strict' });
  try {
    await Promise.all([tx.objectStore('designs').clear(), tx.objectStore('backgrounds').clear()]);
    for (const row of Object.values(data.designs)) await tx.objectStore('designs').put(row);
    for (const [id, blob] of Object.entries(data.backgrounds)) await tx.objectStore('backgrounds').put(blob, id);
    await tx.done;
  } catch (err) {
    try { tx.abort(); } catch { /* Already closed. */ }
    await tx.done.catch(() => {});
    throw err;
  }
  if (priorAudio === null) localStorage.removeItem(audioKey);
  else localStorage.setItem(audioKey, priorAudio ?? JSON.stringify(data.audio));
  if (priorAudio === undefined) localStorage.setItem(transferGenerationKey, crypto.randomUUID());
}

async function activeSafety(db: Awaited<ReturnType<typeof openLocalDatabase>>) {
  const pending = await pendingRecord(db);
  return pending?.recoveryMerge ? undefined : pending?.recovery;
}

export async function safetyKind() {
  const db = await openLocalDatabase();
  return safetyMode(db, await activeSafety(db));
}

export function loadSafetyBackup() {
  return withTransferLock(async () => {
    const db = await openLocalDatabase();
    const safety = await loadRecovery(db, await activeSafety(db));
    return safety instanceof Blob || !safety ? safety : portableSafety(safety);
  });
}

// The caller holds the transfer lock while using this snapshot as a merge source.
export async function readLocalSafety() {
  const db = await openLocalDatabase();
  const safety = await loadRecovery(db);
  if (!safety) throw Error('backup-local-damaged');
  return safety instanceof Blob ? toLocal((await inspectBackup(safety)).data) : safety;
}

const pendingRecord = (db: Awaited<ReturnType<typeof openLocalDatabase>>) => db.get('transfer', 'pending') as Promise<Pending | undefined>;
async function replaceCore(expected: TransferSnapshot, next: Core, pending: Pending, token: string) {
  return desktop
    ? invoke<string | null>('apply_personal', { expected: expected.stamp, expectedToken: expected.token, token, next })
    : applyWeb(expected, next, pending, token);
}

async function coreToken(db: Awaited<ReturnType<typeof openLocalDatabase>>) {
  return desktop ? invoke<string | null>('transfer_token') : await db.get('transfer', 'core-token') as string | undefined ?? null;
}

async function preserveConflict(db: Awaited<ReturnType<typeof openLocalDatabase>>, pending: Pending): Promise<never> {
  await db.put('transfer', { ...pending, conflict: true }, 'pending');
  throw Error('backup-conflict');
}

async function revertTransfer(db: Awaited<ReturnType<typeof openLocalDatabase>>, pending: Pending) {
  const rollback = pending.rollback!;
  const safety = await loadRecovery(db, pending.recovery);
  if (!safety) throw Error('backup-local-damaged');
  // Legacy journals reference a verified portable file. New journals restore segmented local records directly.
  const data = safety instanceof Blob ? toLocal((await inspectBackup(safety, true)).data) : safety;
  const token = await coreToken(db);
  if (token !== rollback.token) {
    const current = await snapshot(true);
    const digest = desktop ? current.stamp : pending.recovery ? await webDigest(current.core) : await checksum(stable(current.core));
    if (current.token !== pending.token || digest !== rollback.expected ||
      await replaceCore(current, data.core, pending, rollback.token) === null) {
      await preserveConflict(db, pending);
    }
  }
  await finalizeTransfer(prepareExtras(data), pending.priorAudio);
  await finishRecovery(db, pending.recovery, pending.recoveryMerge);
}

// The caller holds the transfer lock from before the safety snapshot through finalization.
export async function commitTransfer(prior: Awaited<ReturnType<typeof captureLocal>>, next: Personal<Blob>,
  recoveryMerge: boolean, writePortable?: (blob: Blob) => Promise<unknown>) {
  const db = await openLocalDatabase();
  if (await pendingRecord(db)) throw Error('backup-recovery');
  const token = crypto.randomUUID();
  let priorAudio: string | null;
  try { priorAudio = localStorage.getItem(audioKey); } catch (error) { throw recoveryFailure(error); }
  const pending: Pending = { token, priorToken: prior.token, recovery: token, recoveryMerge,
    priorAudio, auxiliary: prepareExtras(next) };
  const portable = await stageRecovery(db, token, prior.data);
  if (writePortable && portable) {
    try { await writePortable(await portableSafety(prior.data)); }
    catch (error) { throw recoveryFailure(error); }
  }
  if (desktop) await db.put('transfer', pending, 'pending').catch((error) => { throw recoveryFailure(error); });
  const committed = await replaceCore(prior, next.core, pending, pending.token);
  if (committed === null) {
    await finishRecovery(db, pending.recovery, true);
    throw Error('backup-stale');
  }

  try {
    await finalizeTransfer(pending.auxiliary);
  } catch (error) {
    try {
      pending.rollback = { expected: committed === true ? await webDigest(next.core) : committed, token: crypto.randomUUID() };
      await db.put('transfer', pending, 'pending');
      await revertTransfer(db, pending);
    } catch (recoveryError) {
      if (/backup-(conflict|local-damaged)/.test(String(recoveryError))) throw recoveryError;
      throw Error('backup-recovery', { cause: recoveryError });
    }
    throw error;
  }
  await finishRecovery(db, pending.recovery, pending.recoveryMerge);
}

export async function recoverTransfer() {
  const db = await openLocalDatabase();
  const pending = await pendingRecord(db);
  if (!pending) return;
  if (!navigator.locks) throw Error('backup-lock-unavailable');
  if (pending.conflict) throw Error('backup-conflict');
  if (pending.rollback) { await revertTransfer(db, pending); return; }

  const token = await coreToken(db);
  if (token !== pending.token) {
    // A native journal is written before SQLite commits. Unchanged ownership proves no commit.
    // Historical browser journals were stored in the same transaction as the core replacement.
    if (desktop && (pending.priorToken === undefined || token === pending.priorToken)) {
      await finishRecovery(db, pending.recovery, true);
      return;
    }
    if (desktop || pending.priorToken !== undefined) await preserveConflict(db, pending);
  }
  await finalizeTransfer(pending.auxiliary);
  await finishRecovery(db, pending.recovery, pending.recoveryMerge);
}

export function keepCurrentAfterConflict() {
  return withTransferLock(async () => {
    const db = await openLocalDatabase();
    const pending = await pendingRecord(db);
    if (pending?.conflict) {
      localStorage.setItem(transferGenerationKey, crypto.randomUUID());
      await finishRecovery(db, pending.recovery, pending.recoveryMerge);
      tellOtherWindows();
    }
  }, true);
}
