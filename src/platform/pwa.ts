import { audioPlayer } from '../audio/engine.svelte';
import { withTransferLock } from '../data/transfer-channel';
import { openLocalDatabase } from './web';
import { pwaPrompts } from './pwa-preferences';

const clientsLock = 'stillbrook-pwa-active-clients';

export async function activatePwaUpdate(activate: () => Promise<void>): Promise<void> {
  const workers = navigator.serviceWorker;
  const current = workers.controller;
  const registration = await workers.getRegistration();
  if (!registration?.waiting || workers.controller !== current) {
    window.location.reload();
    return;
  }

  let cleanup = () => {};
  try {
    const takeover = new Promise<void>((resolve, reject) => {
      function changed() {
        if (workers.controller && workers.controller !== current) resolve();
      }
      const deadline = window.setTimeout(() => reject(new Error('service-worker-activation-timeout')), 10_000);
      cleanup = () => {
        window.clearTimeout(deadline);
        workers.removeEventListener('controllerchange', changed);
      };
      workers.addEventListener('controllerchange', changed);
    });
    await Promise.all([takeover, activate()]);
  } finally {
    cleanup();
  }
  window.location.reload();
}

export function reservePwaSession() {
  let release: (() => void) | undefined;
  let ended = false;
  let lease: Promise<void> | undefined;
  function reserve() {
    if (!navigator.locks || ended) return;
    const untilReleased = new Promise<void>((resolve) => { release = resolve; });
    lease = navigator.locks.request(clientsLock, { mode: 'shared' }, () => untilReleased).then(() => {});
    void lease.catch(() => {});
  }
  reserve();
  return {
    dispose() { ended = true; release?.(); },
    async refresh(activate: () => Promise<void>, canRefresh: () => boolean) {
      if (!navigator.locks || !pwaPrompts()) throw Error('pwa-update-unavailable');
      release?.();
      await lease;
      try {
        await navigator.locks.request(clientsLock, { ifAvailable: true }, async (lock) => {
          if (!lock) throw Error('pwa-active-tabs');
          await withTransferLock(async () => {
            if (!pwaPrompts() || await (await openLocalDatabase()).get('transfer', 'pending')) throw Error('pwa-update-unavailable');
            if (!canRefresh()) throw Error('update-dirty');
            audioPlayer.checkpointForRestart();
            await activatePwaUpdate(activate);
          }, true);
        });
      } finally { reserve(); }
    },
  };
}
