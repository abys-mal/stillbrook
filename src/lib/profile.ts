export const languages = ['en', 'zh-Hans', 'zh-Hant'] as const;
export const themes = ['system', 'light', 'dark'] as const;
export const motionPreferences = ['system', 'enabled', 'reduced', 'disabled'] as const;
export const translations = ['web', 'kjv', 'bsb', 'cuvs', 'cuvt'] as const;
export const readingModes = ['single', 'parallel', 'interleaved'] as const;
export const memoryStrictnessLevels = ['flexible', 'standard', 'exact'] as const;
export type MemoryStrictness = (typeof memoryStrictnessLevels)[number];
export const notificationKeys = ['streak', 'backup', 'reading', 'memory', 'plan', 'verse'] as const;

export type Language = (typeof languages)[number];
export type Theme = (typeof themes)[number];
export type MotionPreference = (typeof motionPreferences)[number];
export type Translation = (typeof translations)[number];
export type NotificationKey = (typeof notificationKeys)[number];
export type Onboarding = 'pending' | 'skipped' | 'complete';

export interface Settings {
  language: Language;
  theme: Theme;
  motion: MotionPreference;
  primary: Translation;
  readingMode: (typeof readingModes)[number];
  secondary: Translation | '';
  reader: {
    font: 'serif' | 'sans';
    size: number;
    spacing: 'tight' | 'comfortable' | 'airy';
    width: 'focused' | 'standard' | 'wide';
    layout: 'byVerse' | 'byParagraph';
  };
  readingGoal: number;
  trackReadingGoal: boolean;
  trackMemoryGoal: boolean;
  autoFreeze: boolean;
  memoryGoal: number;
  memoryStrictness: MemoryStrictness;
  notifications: Record<NotificationKey | 'enabled', boolean>;
}

export interface Profile {
  revision: number;
  settings: Settings;
  onboarding: Onboarding;
  freezes: number;
}

export interface ProfileRepository {
  load(): Promise<Profile>;
  save(settings: Settings, revision: number, action: 'save' | 'skip' | 'complete'): Promise<Profile>;
}

export const defaultSettings: Settings = {
  language: 'en',
  theme: 'system',
  motion: 'system',
  primary: 'web',
  readingMode: 'single',
  secondary: 'cuvs',
  reader: { font: 'serif', size: 20, spacing: 'comfortable', width: 'standard', layout: 'byVerse' },
  readingGoal: 1,
  trackReadingGoal: true,
  trackMemoryGoal: true,
  autoFreeze: true,
  memoryGoal: 1,
  memoryStrictness: 'flexible',
  notifications: { enabled: true, streak: true, backup: true, reading: false, memory: false, plan: false, verse: false },
};

export const initialReward = 'onboarding:first-completion';

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
}

function choice<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.find((option) => option === value) ?? fallback;
}

function goal(value: unknown, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max ? value : fallback;
}

export function normalizeSettings(input: unknown): Settings {
  const data = record(input);
  const rawReader = record(data.reader);
  const reader = defaultSettings.reader;
  const rawNotifications = record(data.notifications);
  const notifications = { ...defaultSettings.notifications };
  for (const key of ['enabled', ...notificationKeys] as const) {
    if (typeof rawNotifications[key] === 'boolean') notifications[key] = rawNotifications[key];
  }
  const language = choice(data.language, languages, defaultSettings.language);
  const primary = choice(data.primary, translations, defaultSettings.primary);
  const secondary = choice(data.secondary, ['', ...translations], defaultSettings.secondary);
  return {
    language,
    theme: choice(data.theme, themes, defaultSettings.theme),
    motion: choice(data.motion, motionPreferences, defaultSettings.motion),
    primary,
    readingMode: secondary && secondary !== primary ? choice(data.readingMode, readingModes, defaultSettings.readingMode) : 'single',
    secondary: secondary === primary ? '' : secondary,
    reader: {
      font: choice(rawReader.font, ['serif', 'sans'], reader.font),
      size: typeof rawReader.size === 'number' && rawReader.size % 2 === 0 && rawReader.size >= 16 && rawReader.size <= 32 ? rawReader.size : reader.size,
      spacing: choice(rawReader.spacing, ['tight', 'comfortable', 'airy'], reader.spacing),
      width: choice(rawReader.width, ['focused', 'standard', 'wide'], reader.width),
      layout: choice(rawReader.layout, ['byVerse', 'byParagraph'], reader.layout),
    },
    trackReadingGoal: data.trackReadingGoal !== false,
    trackMemoryGoal: data.trackMemoryGoal !== false,
    autoFreeze: data.autoFreeze !== false,
    readingGoal: goal(data.readingGoal, 20, defaultSettings.readingGoal),
    memoryGoal: goal(data.memoryGoal, 10, defaultSettings.memoryGoal),
    memoryStrictness: choice(data.memoryStrictness, memoryStrictnessLevels, defaultSettings.memoryStrictness),
    notifications,
  };
}

export function nextOnboarding(current: Onboarding, action: 'save' | 'skip' | 'complete'): Onboarding {
  if (action === 'complete') return 'complete';
  if (action === 'skip' && current === 'pending') return 'skipped';
  return current;
}

export function initialSettings(locale: string): Settings {
  const tag = locale.toLowerCase();
  const language = /^zh-(?:hant|tw|hk|mo)(?:-|$)/.test(tag) ? 'zh-Hant' :
    /^zh(?:-|$)/.test(tag) ? 'zh-Hans' : 'en';
  return normalizeSettings({ language, primary: language === 'zh-Hant' ? 'cuvt' : language === 'zh-Hans' ? 'cuvs' : 'web', secondary: language === 'en' ? 'cuvs' : 'web' });
}
