import { openLocalDatabase } from '../platform/web';
import { watchTransfers, withTransferLock } from './transfer-channel';

export async function prepareData() {
  await withTransferLock(async () => {
    const db = await openLocalDatabase();
    if (await db.get('transfer', 'pending')) {
      const { recoverTransfer } = await import('./storage');
      await recoverTransfer();
    }
  });
  watchTransfers(() => location.reload());
}

