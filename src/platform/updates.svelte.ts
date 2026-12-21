import { invoke } from '@tauri-apps/api/core';
import { settleForRestart } from '../data/restart-work';

export type UpdateMode = 'notify' | 'download' | 'manual';
type Stage = 'idle' | 'checking' | 'downloading' | 'verifying' | 'preparing' | 'installing';
export interface UpdateStatus {
  currentVersion: string;
  configured: boolean;
  portable: boolean;
  portableUrl?: string;
  channel: 'stable' | 'private';
  mode: UpdateMode;
  disabled: boolean;
  lastCheck?: number;
  version?: string;
  notes?: string;
  date?: string;
  ready: boolean;
  announce: boolean;
  autoDownload: boolean;
  phase: { stage: Stage; received?: number; total?: number };
}
type Preference = { kind: 'mode'; mode: UpdateMode } | { kind: 'disable' | 'enable' | 'remind' | 'skip' | 'cancel' };

export const updates = $state<{ status?: UpdateStatus; error?: string; checked: boolean; action?: Stage;
  preparation?: 'settling' | 'copying' | 'native' | 'cancelling' }>({ checked: false });
let installAbort: AbortController | undefined;
let order = 0;
let automatic = false;
let observers = 0;
let timer: number | undefined;
let initial: number | undefined;
let tabSignal: BroadcastChannel | undefined;
let readyPoll: number | undefined;

function errorCode(error: unknown) { return String(error).replace(/^Error: /, ''); }

async function read() {
  const ticket = order;
  const status = await invoke<UpdateStatus>('read_update');
  if (ticket === order) updates.status = status;
  return status;
}

async function run(stage: Stage, action: () => Promise<UpdateStatus | void>, quiet: boolean) {
  if (updates.action) return;
  const ticket = ++order;
  updates.action = stage;
  if (!quiet) { updates.error = undefined; if (stage === 'checking') updates.checked = false; }
  readyPoll = window.setInterval(() => { void read().catch(() => {}); }, 500);
  try {
    const result = await action();
    if (ticket === order && result) updates.status = result;
    if (stage === 'checking' && !quiet && ticket === order) updates.checked = true;
  } catch (error) {
    const code = errorCode(error);
    if (!quiet && ticket === order && !['updates-disabled', 'update-superseded'].includes(code)) updates.error = code;
  } finally {
    window.clearInterval(readyPoll);
    updates.action = undefined;
    void read().catch(() => {});
  }
}

export const checkUpdates = () => run('checking', () => invoke<UpdateStatus>('check_update', { manual: true }), false);
export const downloadUpdate = (version: string) =>
  run('downloading', () => invoke<UpdateStatus>('download_update', { version, automatic: false }), false);
export function installUpdate(version: string) {
  return run('preparing', async () => {
    const controller = new AbortController();
    installAbort = controller;
    updates.preparation = 'settling';
    let release: (() => void) | undefined;
    try {
      release = await settleForRestart(controller.signal);
      updates.preparation = 'copying';
      const { installWithRecovery } = await import('../data/update-recovery');
      await installWithRecovery(version, controller.signal, () => {
        updates.preparation = 'native';
      });
    } catch (error) {
      if (controller.signal.aborted) throw Error('update-cancelled');
      throw error;
    } finally {
      release?.();
      installAbort = undefined;
      updates.preparation = undefined;
    }
  }, false);
}

export function cancelInstallation() {
  if (!installAbort || installAbort.signal.aborted || updates.status?.phase.stage === 'installing') return;
  const native = updates.preparation === 'native';
  updates.preparation = 'cancelling';
  installAbort.abort();
  if (native) void invoke('update_preferences', { action: { kind: 'cancel' } }).catch(() => {});
}

export async function preference(action: Preference) {
  const ticket = ++order;
  updates.error = undefined;
  try {
    const status = await invoke<UpdateStatus>('update_preferences', { action });
    if (ticket === order) updates.status = status;
    tabSignal?.postMessage('settings');
  } catch (error) {
    if (ticket === order) updates.error = errorCode(error);
  }
}

async function scheduled() {
  if (automatic || updates.action) return;
  automatic = true;
  try {
    const saved = await read();
    if (!saved.configured || saved.disabled || saved.mode === 'manual' || !navigator.onLine) return;
    await run('checking', () => invoke<UpdateStatus>('check_update', { manual: false }), true);
    const latest = await read();
    if (latest.autoDownload && latest.version) {
      const version = latest.version;
      await run('downloading', () => invoke<UpdateStatus>('download_update', { version, automatic: true }), true);
    }
  } catch { /* Manual checks report errors. */ }
  finally { automatic = false; }
}

export function connectUpdates() {
  if (observers++ === 0) {
    tabSignal = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('stillbrook-updates');
    if (tabSignal) tabSignal.onmessage = () => { void read().catch(() => {}); };
    initial = window.setTimeout(() => { void scheduled(); }, 30_000);
    timer = window.setInterval(() => { void scheduled(); }, 60_000);
    window.addEventListener('focus', localRefresh);
  }
  return () => {
    if (--observers === 0) {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener('focus', localRefresh);
      tabSignal?.close();
      tabSignal = undefined;
    }
  };
}

export function localRefresh() {
  void read().catch((error) => { updates.error = errorCode(error); });
}
