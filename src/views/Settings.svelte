<script lang="ts">
  import './settings.css';
  import { ArrowRight, Bell, BookOpen, ChartNoAxesCombined, ChevronRight, Compass, Database, Headphones, Info, Palette } from '@lucide/svelte';
  import { tick } from 'svelte';
  import { audioCopy } from '../audio/copy';
  import { audioPlayer, speeds } from '../audio/engine.svelte';
  import { bibleCopy } from '../bible/copy';
  import AudioVolume from '../components/AudioVolume.svelte';
  import PreferenceFields from '../components/PreferenceFields.svelte';
  import ReaderAppearance from '../components/ReaderAppearance.svelte';
  import Segmented from '../components/Segmented.svelte';
  import licenseText from '../../LICENSE?raw';
  import noticeUrl from '../../THIRD-PARTY-NOTICES.txt?url&no-inline';
  import contentLicenseUrl from '../../docs/CONTENT-LICENSES.md?url&no-inline';
  import catalog from '../content/bible-catalog.json';
  import { dataCopy } from '../data/copy';
  import type { Copy } from '../lib/i18n';
  import { memoryStrictnessLevels, motionPreferences, type Settings } from '../lib/profile';
  import { settingsCopy } from '../lib/settings-copy';
  import { updateCopy } from '../lib/update-copy';
  import { pwaPrompts, setPwaPrompts } from '../platform/pwa-preferences';
  import { memoryCopy } from '../memory/copy';
  import { desktop } from '../platform';
  import { progressCopy } from '../progress/copy';
  import { deviceRemindersAvailable } from '../progress/reminders';

  let { settings = $bindable(), savedSettings, copy, saving, notice, onsave }: {
    settings: Settings; savedSettings: Settings; copy: Copy; saving: boolean; notice: 'saved' | 'saveError' | 'conflict' | null; onsave: () => void;
  } = $props();
  const sections = [
    { id: 'appearance', icon: Palette }, { id: 'bible', icon: BookOpen }, { id: 'memory', icon: Compass },
    { id: 'audio', icon: Headphones }, { id: 'goals', icon: ChartNoAxesCombined },
    { id: 'notifications', icon: Bell }, { id: 'storage', icon: Database }, { id: 'about', icon: Info },
  ] as const;
  const descriptions = {
    appearance: 'appearanceHelp', bible: 'bibleHelp', memory: 'memoryHelp', audio: 'audioHelp', goals: 'goalsHelp',
    notifications: 'notificationsHelp', storage: 'storageHelp', about: 'aboutHelp',
  } as const;
  function readSection() { return sections.find(({ id }) => id === location.hash.split('/')[2])?.id ?? 'appearance'; }
  let section = $state(readSection());
  let panelTitle = $state<HTMLHeadingElement>();
  let dirty = $derived(JSON.stringify(settings) !== JSON.stringify(savedSettings));
  let profilePanel = $derived(section !== 'audio' && section !== 'storage' && section !== 'about');
  let s = $derived(settingsCopy(settings.language));
  let updateText = $derived(updateCopy(settings.language));
  let receivePwaPrompts = $state(pwaPrompts());
  let t = $derived(bibleCopy(settings.language));
  let a = $derived(audioCopy(settings.language));
  let m = $derived(memoryCopy(settings.language));
  let g = $derived(progressCopy(settings.language));
  let d = $derived(dataCopy(settings.language));
  const canNotify = !desktop && deviceRemindersAvailable();
  let permission = $state<NotificationPermission>(canNotify ? Notification.permission : 'default');
  let notices = $state<string>();
  let readingNotices = $state(false);
  let noticeError = $state(false);

  async function readNotices(event: Event) {
    if (!(event.currentTarget instanceof HTMLDetailsElement) || !event.currentTarget.open || notices || readingNotices) return;
    readingNotices = true;
    noticeError = false;
    try {
      const response = await fetch(noticeUrl);
      if (!response.ok) throw Error('notice-unavailable');
      notices = await response.text();
    } catch { noticeError = true; }
    finally { readingNotices = false; }
  }

  async function follow() {
    if (!location.hash.startsWith('#/settings')) return;
    const next = readSection();
    if (next === section) return;
    section = next;
    window.scrollTo(0, 0);
    await tick();
    if (next === section) panelTitle?.focus({ preventScroll: true });
  }
  async function allowReminders() {
    try { permission = await Notification.requestPermission(); }
    catch { permission = 'denied'; }
  }
</script>

<svelte:window onhashchange={follow} />

<header class="page-heading settings-heading"><h1>{copy.settings}</h1></header>
<div class="settings-workspace">
  <nav class="settings-index" aria-label={s.categories}>
    {#each sections as { id, icon: Icon } (id)}
      <a href={'#/settings/' + id} aria-current={section === id ? 'page' : undefined}><Icon size={18} strokeWidth={1.65} aria-hidden="true"/>{s[id]}</a>
    {/each}
  </nav>
  <form class="settings-layout" onsubmit={(event) => { event.preventDefault(); onsave(); }}>
    {#key section}
      <section class="settings-panel" aria-labelledby="settings-panel-title">
        <header><h2 id="settings-panel-title" tabindex="-1" bind:this={panelTitle}>{s[section]}</h2><p>{s[descriptions[section]]}</p></header>
        <fieldset class="settings-fields flat-fieldset" disabled={saving}>
          <legend class="sr-only">{s[section]}</legend>
          {#if section === 'appearance'}
            <div class="settings-group form-fields"><PreferenceFields bind:settings {copy} section="appearance" themeLabel={s.theme} /></div>
            <div class="settings-group">
              <Segmented label={s.motion} value={settings.motion} options={motionPreferences.map((id) => ({ id, label: s[id] }))}
                onchange={(value) => { settings.motion = value; }} />
              <p class="field-help">{s.motionHelp}</p>
            </div>
          {:else if section === 'bible'}
            <div class="settings-group"><h3>{copy.translation}</h3><PreferenceFields bind:settings {copy} section="translation" compact /></div>
            <div class="settings-group"><h3>{t.readingAppearance}</h3><ReaderAppearance bind:appearance={settings.reader} language={settings.language} /></div>
          {:else if section === 'memory'}
            <div class="settings-group">
              <Segmented label={m.strictness} value={settings.memoryStrictness} options={memoryStrictnessLevels.map((id) => ({ id, label: m[id] }))}
                onchange={(value) => { settings.memoryStrictness = value; }} />
              <p class="field-help">{m.strictHelp}</p>
            </div>
          {:else if section === 'audio'}
            <div class="settings-group settings-audio">
              <AudioVolume language={settings.language} />
              <label class="field"><span>{a.speed}</span>
                <select value={audioPlayer.speed} onchange={(event) => {
                  const speed = speeds.find((item) => item === Number(event.currentTarget.value));
                  if (speed !== undefined) audioPlayer.setSpeed(speed);
                }}>
                  {#each speeds as speed}<option value={speed}>{speed}×</option>{/each}
                </select>
              </label>
              <label class="toggle"><input type="checkbox" checked={audioPlayer.autoNext}
                onchange={(event) => audioPlayer.setAutoNext(event.currentTarget.checked)} />{a.auto}</label>
            </div>
            <div class="settings-group"><a class="button outline" href="#/audio">{s.storedAudio}<ChevronRight size={16} aria-hidden="true"/></a></div>
          {:else if section === 'goals'}
            <div class="settings-group form-fields"><h3>{copy.goals}</h3>
              <PreferenceFields bind:settings {copy} section="goals" />
              <label class="toggle"><input type="checkbox" bind:checked={settings.trackReadingGoal} /> {g.trackReading}</label>
              <label class="toggle"><input type="checkbox" bind:checked={settings.trackMemoryGoal} /> {g.trackMemory}</label>
              <p class="field-help">{g.goalHelp}</p>
            </div>
            <div class="settings-group"><label class="toggle"><input type="checkbox" bind:checked={settings.autoFreeze} /> {g.autoFreeze}</label><p class="field-help">{g.freezeHelp}</p></div>
          {:else if section === 'notifications'}
            <div class="settings-group">
              <PreferenceFields bind:settings {copy} section="notifications" />
              <p class="field-help">{canNotify ? g.reminderHelp : g.nativeReminderHelp}</p>
              {#if canNotify && settings.notifications.enabled && settings.notifications.streak}
                {#if permission === 'default'}
                  <button type="button" class="button outline" onclick={allowReminders}>{g.notify}</button>
                {:else}
                  <p class="field-help" role="status">{permission === 'granted' ? g.permissionGranted : g.permissionDenied}</p>
                {/if}
              {/if}
            </div>
          {:else if section === 'storage'}
            <div class="settings-group settings-links">
              <a href="#/data?section=backup"><span><strong>{d.backups}</strong><small>{s.backupHelp}</small></span><ChevronRight size={18} aria-hidden="true"/></a>
              <a href="#/data?section=packages"><span><strong>{d.packages}</strong><small>{s.contentHelp}</small></span><ChevronRight size={18} aria-hidden="true"/></a>
              <a href="#/data?section=storage"><span><strong>{d.storage}</strong></span><ChevronRight size={18} aria-hidden="true"/></a>
              {#if desktop}<a href="#/data?section=updates"><span><strong>{d.update}</strong></span><ChevronRight size={18} aria-hidden="true"/></a>{/if}
            </div>
          {:else}
            <div class="settings-group settings-about">
              <div class="about-brand" aria-label="Stillbrook"></div><p>{copy.version}</p><p class="muted">{copy.aboutText}</p>
              <h3>{s.licenseName}</h3>
              <p class="muted">Copyright © 2026 Stillbrook Project.</p>
              <p>{s.licenseUse}</p><p>{s.licenseSharing}</p><p>{s.licenseCreations}</p>
              <details class="about-license">
                <summary>{s.readLicense}</summary>
                {#if settings.language !== 'en'}<p>{s.licenseLanguage}</p>{/if}
                <!-- svelte-ignore a11y_no_noninteractive_tabindex (The scrollable text needs keyboard access.) -->
                <pre tabindex="0" lang="en" aria-label={s.licenseName}>{licenseText}</pre>
              </details>
              <details class="about-license" ontoggle={readNotices}>
                <summary>{s.readNotices}</summary>
                {#if notices}
                  <a href={noticeUrl} download="THIRD-PARTY-NOTICES.txt">{s.downloadNotices}</a>
                  <!-- svelte-ignore a11y_no_noninteractive_tabindex (The scrollable text needs keyboard access.) -->
                  <pre tabindex="0" aria-label={s.readNotices}>{notices}</pre>
                {:else if noticeError}
                  <p role="alert">{s.noticesFailed}</p>
                {:else if readingNotices}
                  <p role="status">{s.noticesLoading}</p>
                {/if}
              </details>
              <a href={contentLicenseUrl} download="CONTENT-LICENSES.md">{s.contentLicenses}</a>
              <p class="muted">{s.projectContact} <a href="mailto:abysmal000@proton.me">abysmal000@proton.me</a></p>
              {#if !desktop}
                <label class="toggle"><input type="checkbox" checked={receivePwaPrompts} onchange={(event) => {
                  setPwaPrompts(event.currentTarget.checked); receivePwaPrompts = pwaPrompts();
                }}/>{updateText.pwaPrompts}</label>
                <p class="muted">{updateText.pwaHelp}</p>
              {/if}
              <a class="button plain" href="#/validation">{copy.openValidation}<ChevronRight size={17} aria-hidden="true"/></a>
            </div>
            <details class="settings-group settings-credits">
              <summary>{t.dataCredits}</summary>
              <ul class="bible-credits">{#each [...catalog.translations, catalog.crossReferences] as item (item.id)}
                <li><a href={item.rightsUrl} target="_blank" rel="noreferrer">{item.title}</a> · {item.attribution} · {item.license}</li>
              {/each}</ul>
            </details>
          {/if}
        </fieldset>
      </section>
    {/key}
    {#if profilePanel || dirty}
    <footer class="settings-actions">
      {#if notice && (notice !== 'saved' || !dirty)}
        <p class="status" class:error={notice !== 'saved'} role={notice === 'saved' ? 'status' : 'alert'}>{copy[notice]}</p>
      {/if}
      <button class="button primary" type="submit" disabled={saving}>{saving ? copy.running : copy.save}<ArrowRight size={17} aria-hidden="true"/></button>
    </footer>
    {/if}
  </form>
</div>

