import { openLocalDatabase } from '../platform/web';
import { writeWork } from './restart-work';

export const transferGenerationKey = 'stillbrook:transfer-generation';
const name = 'stillbrook-personal-transfer';

export async function withTransferLock<T>(action: () => Promise<T>, required = false, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  if (navigator.locks) return navigator.locks.request(name, { signal }, action);
  if (required) throw Error('backup-lock-unavailable');
  return action();
}

export async function withAuxiliaryWrite<T>(action: () => Promise<T>): Promise<T> {
  const readGeneration = () => {
    try { return localStorage.getItem(transferGenerationKey); } catch { return null; }
  };
  const generation = readGeneration();
  return writeWork(() => withTransferLock(async () => {
    if (generation !== readGeneration() || await (await openLocalDatabase()).get('transfer', 'pending')) {
      throw Error('backup-auxiliary-conflict');
    }
    return action();
  }));
}

export function watchTransfers(listener: () => void) {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(name);
  channel.onmessage = listener;
}

export function tellOtherWindows() {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(name);
  channel.postMessage('changed');
  channel.close();
}

