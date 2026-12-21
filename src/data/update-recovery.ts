import { invoke } from '@tauri-apps/api/core';
import { audioPlayer } from '../audio/engine.svelte';
import { openLocalDatabase } from '../platform/web';
import { auxiliary } from './storage';
import { verifyPhoto } from './recovery';
import { withTransferLock } from './transfer-channel';

interface RecoveryRecord {
  token: string;
  version: string;
  photos: string[];
  designs: Awaited<ReturnType<typeof auxiliary>>['designs'];
  audio: string;
  creatorDraft: string | null;
}

const key = 'pre-update';
const photoKey = (token: string, id: string) => key + ':' + token + ':' + id;

export function installWithRecovery(version: string, signal: AbortSignal, onNative: () => void) {
  return withTransferLock(async () => {
    signal.throwIfAborted();
    let receipt: string;
    try {
      const db = await openLocalDatabase();
      if (await db.get('transfer', 'pending')) throw Error('backup-recovery');
      const { designs, backgrounds } = await auxiliary(true);
      const record: RecoveryRecord = { token: crypto.randomUUID(), version, designs,
        photos: Object.keys(backgrounds), audio: audioPlayer.checkpointForRestart(),
        creatorDraft: localStorage.getItem('stillbrook:creator:draft:v1') };
      for (const id of record.photos) {
        signal.throwIfAborted();
        await verifyPhoto(id, backgrounds[id]);
      }
      signal.throwIfAborted();
      const tx = db.transaction('transfer', 'readwrite', { durability: 'strict' });
      try {
        const previous = await tx.store.get(key) as RecoveryRecord | undefined;
        for (const id of previous?.photos ?? []) await tx.store.delete(photoKey(previous!.token, id));
        for (const id of record.photos) await tx.store.put(backgrounds[id], photoKey(record.token, id));
        await tx.store.put(record, key);
        await tx.done;
      } catch (error) {
        try { tx.abort(); } catch { /* The transaction already ended. */ }
        await tx.done.catch(() => {});
        throw error;
      }
      const verified = await db.get('transfer', key) as RecoveryRecord | undefined;
      if (verified?.token !== record.token || verified.version !== version) throw Error('update-snapshot-failed');
      for (const id of record.photos) {
        signal.throwIfAborted();
        const blob = await db.get('transfer', photoKey(record.token, id));
        if (!(blob instanceof Blob)) throw Error('update-snapshot-failed');
        await verifyPhoto(id, blob);
      }
      receipt = record.token;
    } catch (error) {
      if (signal.aborted || String(error).includes('backup-recovery')) throw error;
      throw Error('update-snapshot-failed', { cause: error });
    }
    signal.throwIfAborted();
    onNative();
    await invoke('approve_update_recovery', { version, receipt });
    signal.throwIfAborted();
    return invoke<void>('install_update', { version, receipt });
  }, true, signal);
}
