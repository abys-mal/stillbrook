<script lang="ts">
  import { Monitor, Moon, Sun } from '@lucide/svelte';
  import { languageLabels, type Copy } from '../lib/i18n';
  import { languages, notificationKeys, themes, type Settings } from '../lib/profile';

  import ReaderPreferences from './ReaderPreferences.svelte';

  let { settings = $bindable(), copy, section, compact = false, themeLabel }: {
    settings: Settings;
    copy: Copy;
    compact?: boolean;
    themeLabel?: string;
    section: 'appearance' | 'translation' | 'goals' | 'notifications';
  } = $props();

  const themeIcons = { system: Monitor, light: Sun, dark: Moon };
  const notificationLabels = { streak: 'streak', backup: 'backup', reading: 'reading', memory: 'memoryNotice', plan: 'plan', verse: 'verseNotice' } as const;
</script>

{#if section === 'appearance'}
  <label class="field">
    <span>{copy.language}</span>
    <select bind:value={settings.language}>
      {#each languages as language}
        <option value={language} lang={language}>{languageLabels[language]}</option>
      {/each}
    </select>
  </label>
  <fieldset class="theme-field">
    <legend>{themeLabel ?? copy.appearance}</legend>
    <div class="theme-choices">
      {#each themes as theme}
        {@const Icon = themeIcons[theme]}
        <label class="theme-choice">
          <input type="radio" name="theme" value={theme} bind:group={settings.theme} />
          <Icon size={19} strokeWidth={1.7} aria-hidden="true" />
          {copy[theme]}
        </label>
      {/each}
    </div>
  </fieldset>
{:else if section === 'translation'}
  <ReaderPreferences bind:settings {copy} {compact} />
{:else if section === 'goals'}
  <div class="field-grid">
    <label class="field">
      <span>{copy.goalReading}</span>
      <input type="number" required min="1" max="20" bind:value={settings.readingGoal} />
    </label>
    <label class="field">
      <span>{copy.goalMemory}</span>
      <input type="number" required min="1" max="10" bind:value={settings.memoryGoal} />
    </label>
  </div>
{:else}
  <p class="field-help">{copy.notifyHelp}</p>
  <label class="toggle master-toggle"><input type="checkbox" bind:checked={settings.notifications.enabled} /> {copy.notifyEnabled}</label>
  <fieldset class="notification-choices" disabled={!settings.notifications.enabled}>
    <legend class="sr-only">{copy.notifications}</legend>
    {#each notificationKeys as key}
      <label class="toggle">
        <input type="checkbox" bind:checked={settings.notifications[key]} />
        {copy[notificationLabels[key]]}
      </label>
    {/each}
  </fieldset>
{/if}
