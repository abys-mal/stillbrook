import { expect, test } from 'vitest';
import { defaultSettings, initialSettings, nextOnboarding, normalizeSettings } from '../../src/lib/profile';

test('normalizes older profile data and keeps existing choices', () => {
  expect(normalizeSettings({ language: 'zh-Hant', notifications: { backup: false } })).toEqual({
    ...defaultSettings, language: 'zh-Hant', notifications: { ...defaultSettings.notifications, backup: false },
  });
});
test('rejects invalid choices and duplicate translations', () => {
  expect(normalizeSettings({
    language: 'unsupported', theme: false, primary: 'cuvs', secondary: 'cuvs',
    readingGoal: 21, memoryGoal: 1.5, notifications: { verse: 'yes' },
  })).toEqual({ ...defaultSettings, primary: 'cuvs', secondary: '' });
  expect(normalizeSettings({ readingGoal: 20, memoryGoal: 10 })).toMatchObject({ readingGoal: 20, memoryGoal: 10 });
  expect(normalizeSettings(null)).toEqual(defaultSettings);
});
test('recognizes regional Chinese language tags', () => {
  for (const tag of ['zh-TW', 'zh-Hant-TW', 'zh-MO', 'zh-HK']) {
    expect(initialSettings(tag)).toMatchObject({ language: 'zh-Hant', primary: 'cuvt', secondary: 'web' });
  }
  expect(initialSettings('zh-CN').language).toBe('zh-Hans');
  expect(initialSettings('fr-CA').language).toBe('en');
});
test('allows completion after skipping and preserves completed status', () => {
  expect(nextOnboarding('pending', 'skip')).toBe('skipped');
  expect(nextOnboarding('skipped', 'save')).toBe('skipped');
  expect(nextOnboarding('skipped', 'complete')).toBe('complete');
  expect(nextOnboarding('complete', 'skip')).toBe('complete');
});
