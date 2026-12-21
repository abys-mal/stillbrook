import type { MemoryEvent } from '../memory/model';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { initialReward, initialSettings, nextOnboarding, normalizeSettings, type Onboarding, type ProfileRepository, type Settings } from '../lib/profile';

interface StoredProfile {
  revision: number;
  settings: unknown;
  onboarding: Onboarding;
}

export interface StillbrookSchema extends DBSchema {
  profile: { key: 'local'; value: StoredProfile };
  bible: { key: string; value: unknown };
  memory: { key: 'local'; value: { revision: number; data: unknown } };
  memoryEvents: { key: string; value: MemoryEvent };
  progress: { key: "local"; value: { revision: number; data: unknown } };
  resources: { key: "local"; value: { revision: number; data: unknown } };
  resourceMedia: { key: string; value: string };
  rewards: { key: string; value: { awardedAt: string } };
  transfer: { key: string; value: unknown };
}

let connection: Promise<IDBPDatabase<StillbrookSchema>> | undefined;

export function openLocalDatabase() {
  if (connection) return connection;
  const database = openDB<StillbrookSchema>('stillbrook', 6, {
    upgrade(db, previousVersion, _version, tx) {
      if (previousVersion < 1) {
        db.createObjectStore('profile');
        db.createObjectStore('rewards');
      }
      if (previousVersion < 6) db.createObjectStore('transfer');
      if (previousVersion < 2) db.createObjectStore('bible');
      if (previousVersion < 3) {
        db.createObjectStore('memory');
        db.createObjectStore('memoryEvents');
      }
      if (previousVersion < 5) {
        db.createObjectStore('resources');
        db.createObjectStore('resourceMedia');
      }
      if (previousVersion < 4) {
        db.createObjectStore('progress');
        const rewards = tx.objectStore('rewards');
        void tx.objectStore('profile').get('local').then(async (profile) => {
          if (profile && profile.onboarding !== 'pending' && !await rewards.get(initialReward)) {
            await rewards.add({ awardedAt: new Date().toISOString() }, initialReward);
          }
        }).catch(() => { try { tx.abort(); } catch { /* Upgrade already aborted. */ } });
      }
    },
    blocking() {
      void database.then((db) => db.close());
      connection = undefined;
    },
  });
  connection = database;
  void database.catch(() => { if (connection === database) connection = undefined; });
  return database;
}

export function webRepository(): ProfileRepository {
  const database = openLocalDatabase();

  function fresh(): StoredProfile {
    return { revision: 0, settings: initialSettings(navigator.language), onboarding: 'pending' };
  }

  return {
    async load() {
      const tx = (await database).transaction(['profile', 'rewards']);
      const [stored, freezes] = await Promise.all([
        tx.objectStore('profile').get('local'),
        tx.objectStore('rewards').count(),
      ]);
      await tx.done;
      const current = stored ?? fresh();
      return { ...current, settings: normalizeSettings(current.settings), freezes };
    },
    async save(settings: Settings, revision, action) {
      const tx = (await database).transaction(['profile', 'rewards'], 'readwrite');
      const profiles = tx.objectStore('profile');
      const rewards = tx.objectStore('rewards');
      try {
        const current = await profiles.get('local') ?? fresh();
        if (current.revision !== revision) throw new Error('revision-conflict');
        if ((action === 'complete' || (action === 'skip' && current.onboarding === 'pending')) && !(await rewards.get(initialReward))) {
          await rewards.add({ awardedAt: new Date().toISOString() }, initialReward);
        }
        const next = {
          revision: current.revision + 1,
          onboarding: nextOnboarding(current.onboarding, action),
          settings: normalizeSettings(settings),
        };
        await profiles.put(next, 'local');
        const freezes = await rewards.count();
        await tx.done;
        return { ...next, freezes };
      } catch (error) {
        try { tx.abort(); } catch { /* The browser may already have aborted. */ }
        await tx.done.catch(() => undefined);
        throw error;
      }
    },
  };
}
