import { openDB, type DBSchema } from 'idb';
import type { DatabaseValidation } from '../platform';

interface BenchmarkSchema extends DBSchema {
  entries: { key: number; value: { id: number; en: string; zh: string }; indexes: { en: string; zh: string } };
}

export async function validateIndexedDb(): Promise<DatabaseValidation> {
  const rows = 50_000;
  const dbName = 'stillbrook-validation-' + crypto.randomUUID();
  const db = await openDB<BenchmarkSchema>(dbName, 1, {
    upgrade(database) {
      const store = database.createObjectStore('entries', { keyPath: 'id' });
      store.createIndex('en', 'en');
      store.createIndex('zh', 'zh');
    },
  });
  try {
    const start = performance.now();
    const tx = db.transaction('entries', 'readwrite');
    await Promise.all([tx.done, ...Array.from({ length: rows }, (_, id) => {
      const selected = id % 100 === 0;
      return tx.store.add({ id, en: selected ? 'still waters' : 'green hills', zh: selected ? '安歇的水边' : '山丘上的树' });
    })]);
    const writeMs = performance.now() - start;
    const queryStarted = performance.now();
    const reads = db.transaction('entries');
    const [en, zh] = await Promise.all([
      reads.store.index('en').count('still waters'),
      reads.store.index('zh').count('安歇的水边'),
      reads.done,
    ]);
    const queryMs = performance.now() - queryStarted;
    if (en !== 500 || zh !== 500) throw new Error('unexpected-match-count');
    return { engine: 'IndexedDB', rows, writeMs, queryMs, matches: en + zh };
  } finally {
    db.close();
    await new Promise<void>((resolve, reject) => {
      const removal = indexedDB.deleteDatabase(dbName);
      removal.onsuccess = () => resolve();
      removal.onerror = () => reject(removal.error);
    });
  }
}
