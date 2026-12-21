import { publicAsset } from "../lib/public-asset";
import { invoke } from '@tauri-apps/api/core';
import { restartWritesBlocked, writeWork } from './restart-work';
import { desktop } from '../platform';
import { downloads } from '../audio/downloads.svelte';
import { localDay } from '../bible/records';
import { combine } from './merge';
import { encodeBackup, inspectBackup, type Personal } from './format';
import { capture, captureLocal, commitTransfer, privateSizes, readLocalSafety, toLocal } from './storage';
import { tellOtherWindows, withTransferLock } from './transfer-channel';
import { openLocalDatabase } from '../platform/web';
import { backupStatusEvent } from './backup-notifications';

export interface BackupStatus {
  enabled: boolean; retention: number; destination: string; automaticBytes: number;
  lastDay: string | null; lastSuccessMs: number | null; records: number;
}
export const status = () => invoke<BackupStatus>('backup_status');
export const configure = (enabled: boolean, retention: number, destination: 'keep' | 'choose' | 'default') =>
  writeWork(() => invoke<BackupStatus>('configure_backups', { enabled, retention, destination }));
export const openDirectory = (area: 'backups' | 'profile') => invoke<void>('open_storage_directory', { area });

let pendingDaily: Promise<boolean> | undefined;
let lastProbe = 0;
let failure = false;
export const automaticFailed = () => failure;


function browserDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = name;
  document.body.append(link);
  link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
export const downloadSafety = (blob: Blob) => browserDownload(blob, 'stillbrook-before-restore.stillbrook');
async function write(blob: Blob, mode: 'manual' | 'safety' | 'automatic', day: string) {
  if (desktop) return invoke<boolean>('write_backup', new Uint8Array(await blob.arrayBuffer()), {
    headers: { 'stillbrook-mode': mode, 'stillbrook-day': day },
  });
  browserDownload(blob, 'stillbrook-' + day + '.stillbrook');
  return true;
}

export async function exportPersonal(media: boolean) {
  return writeWork(() => withTransferLock(async () => {
    const { data } = await captureForBackup(media);
    const backup = await encodeBackup(data, media);
    // A manual export should also be immediately usable for recovery.
    await inspectBackup(backup);
    return write(backup, 'manual', localDay(new Date()));
  }));
}

export function automatic(force = false) {
  if (restartWritesBlocked() || !desktop || !force && Date.now() - lastProbe < 600_000) return Promise.resolve(false);
  if (pendingDaily) return pendingDaily;
  lastProbe = Date.now();
  pendingDaily = writeWork(() => withTransferLock(async () => {
    try {
      const saved = await status();
      const day = localDay(new Date());
      if (!saved.enabled || saved.lastDay && saved.lastDay >= day) { failure = false; return false; }
      const { data } = await captureForBackup(false);
      const backup = await encodeBackup(data, false);
      await inspectBackup(backup);
      const result = await write(backup, 'automatic', day);
      failure = false;
      return result;
    } catch {
      failure = true;
      return false;
    } finally {
      window.dispatchEvent(new CustomEvent(backupStatusEvent, { detail: failure }));
      pendingDaily = undefined;
    }
  }));
  return pendingDaily;
}

async function captureForBackup(media: boolean) {
  if (await (await openLocalDatabase()).get('transfer', 'pending')) throw Error('backup-recovery');
  return capture(media);
}

function runTransfer(source: () => Promise<Personal<Blob>>, mode: 'restore' | 'merge', media: boolean, recoveryMerge: boolean) {
  return writeWork(() => withTransferLock(async () => {
    if (await (await openLocalDatabase()).get('transfer', 'pending')) throw Error('backup-recovery');
    const [prior, incoming] = await Promise.all([captureLocal(true), source()]);
    const next = await combine(prior.data, incoming, mode, media);
    await commitTransfer(prior, next.data, recoveryMerge, desktop && !recoveryMerge ? (blob) => write(blob, 'safety', localDay(new Date())) : undefined);
    tellOtherWindows();
    return next.copies;
  }, true));
}

export function applyBackup(input: Awaited<ReturnType<typeof inspectBackup>>, mode: 'restore' | 'merge') {
  return runTransfer(async () => toLocal(input.data), mode, input.media, false);
}

export function mergeLocalRecovery() { return runTransfer(readLocalSafety, 'merge', true, true); }

export function counts(data: Personal) {
  const { core } = data;
  return {
    annotations: Object.keys(core.bible).filter((id) => id.startsWith('annotation:')).length,
    cards: Object.keys(core.memory?.cards ?? {}).length,
    activities: Object.keys(core.progress?.activities ?? {}).length,
    designs: Object.keys(data.designs).length,
    hymns: Object.keys(core.resources?.hymns ?? {}).length,
    plans: Object.keys(core.resources?.enrollments ?? {}).length,
    media: Object.keys(core.resourceMedia).length + Object.keys(data.backgrounds).length,
  };
}

export async function storageUsage() {
  const [[catalog, audio], { data }, estimate] = await Promise.all([
    Promise.all([fetch(publicAsset('data/bundled-sizes.json')).then((r) => r.json() as Promise<Record<string, number>>), downloads.storage()]),
    capture(false), navigator.storage?.estimate?.().catch(() => undefined),
  ]);
  const extended = await privateSizes();
  return { ...catalog, ...audio, ...extended, usage: estimate?.usage, quota: estimate?.quota, personalRecords: new Blob([JSON.stringify(data)]).size };
}
export async function clearReplaceable() {
  if (!('caches' in window)) return;
  // Keep the active Workbox precache, which is the installed offline application.
  for (const key of await caches.keys()) if (key.startsWith('stillbrook-runtime-')) await caches.delete(key);
}
