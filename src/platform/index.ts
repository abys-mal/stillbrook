import { invoke, isTauri } from '@tauri-apps/api/core';
import { webRepository } from './web';
import { initialSettings, normalizeSettings, type Profile, type ProfileRepository } from '../lib/profile';

export const desktop = isTauri();

export async function createRepository(): Promise<ProfileRepository> {
  if (!desktop) return webRepository();

  return {
    async load() {
      const result = await invoke<Profile & { hasSettings: boolean }>('load_profile');
      return {
        revision: result.revision,
        onboarding: result.onboarding,
        freezes: result.freezes,
        settings: result.hasSettings ? normalizeSettings(result.settings) : initialSettings(navigator.language),
      };
    },
    async save(settings, revision, action) {
      const normalized = normalizeSettings(settings);
      const result = action === 'complete'
        ? await invoke<Profile>('complete_onboarding', { settings: normalized, revision })
        : await invoke<Profile>('save_profile', { settings: normalized, revision, skip: action === 'skip' });
      return { ...result, settings: normalizeSettings(result.settings) };
    },
  };
}

export interface DatabaseValidation {
  engine: string;
  rows: number;
  writeMs: number;
  queryMs: number;
  matches: number;
}

export async function validateDatabase(): Promise<DatabaseValidation> {
  if (desktop) return invoke('validate_storage');
  const { validateIndexedDb } = await import('../validation/benchmark');
  return validateIndexedDb();
}

export async function validateLocalFile(): Promise<number> {
  return invoke('validate_file');
}

export async function inspectLocalFile(): Promise<number | null> {
  return invoke('inspect_text_file');
}
