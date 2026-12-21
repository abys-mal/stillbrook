<script lang="ts">
  import { publicAsset } from "./lib/public-asset";
  import { BookOpen, ChartNoAxesCombined, Compass, Home, Image, Leaf, Library, PanelLeftClose, PanelLeftOpen, Search, Settings as SettingsIcon, ShieldCheck, X } from '@lucide/svelte';
  import { onMount, tick } from 'svelte';
  import { audioEdition, sampleRecording } from './audio/catalog';
  import { audioCopy } from './audio/copy';
  import { audioPlayer } from './audio/engine.svelte';
  import HomePage from './components/HomePage.svelte';
  import { dataCopy } from './data/copy';
  import { watchBackups } from './data/backup-notifications';
  import { hasRestartDrafts, settleForRestart, trackWork, watchRestartDraft } from './data/restart-work';
  import { cancelInstallation, updates } from './platform/updates.svelte';
  import { messages } from './lib/i18n';
  import { initialSettings, normalizeSettings, type Profile, type ProfileRepository } from './lib/profile';
  import { createRepository, desktop } from './platform';
  import { onActivityRecorded, refreshProgress, reserveReminder, type ProgressView } from './platform/progress';
  import { progressCopy } from './progress/copy';
  import { reminderDue, sendDeviceReminder } from './progress/reminders';
  import { updateCopy } from './lib/update-copy';
  import { pwaPrompts, watchPwaPrompts } from './platform/pwa-preferences';


  const destinations = [
    { id: 'home', icon: Home }, { id: 'bible', icon: BookOpen }, { id: 'memory', icon: Compass },
    { id: 'resources', icon: Library }, { id: 'creator', icon: Image }, { id: 'progress', icon: ChartNoAxesCombined }, { id: 'settings', icon: SettingsIcon },
  ] as const;
  type Route = (typeof destinations)[number]['id'] | 'validation' | 'audio' | 'data';
  const routes = {
    bible: () => import('./views/Reading.svelte'), memory: () => import('./views/Memory.svelte'),
    resources: () => import('./views/Resources.svelte'), creator: () => import('./views/Creator.svelte'),
    settings: () => import('./views/Settings.svelte'), progress: () => import('./views/Progress.svelte'),
    data: () => import('./views/DataStorage.svelte'), audio: () => import('./views/AudioBible.svelte'),
    validation: () => import('./views/Validation.svelte'),
  };
  let preloading: number | undefined;
  function cancelPreload() { window.clearTimeout(preloading); }
  function preload(route: keyof typeof routes | 'home', event: PointerEvent) {
    cancelPreload();
    if (event.pointerType !== 'mouse' || route === 'home' || route === navigation) return;
    preloading = window.setTimeout(() => { void routes[route]().catch(() => {}); }, 100);
  }

  function readRoute(hash = location.hash): Route {
    const key = hash.replace(/^#\/?/, '').split(/[/?]/)[0];
    if (key === 'validation' || key === 'audio' || key === 'data') return key;
    return destinations.find(({ id }) => id === key)?.id ?? 'home';
  }

  let navigation = $state(readRoute());
  let navigationRequest = 0;
  let profile = $state<Profile | null>(null);
  let progress = $state.raw<ProgressView | null>(null);
  let progressFailed = $state(false);
  let searchOpen = $state(false);
  let searchOrigin: HTMLElement | undefined;
  let searchRoute = '';
  let reminding = $state(false);
  let progressRunning = false;
  let refreshAgain = false;
  let repository: ProfileRepository | undefined;
  let draft = $state(initialSettings(navigator.language));
  const startedTheme = document.documentElement.dataset.theme;
  let backupFailed = $state(false);
  let loadFailed = $state(false);
  let saving = $state(false);
  let collapsed = $state(false);
  let notice = $state<'saved' | 'saveError' | 'conflict' | null>(null);
  let main = $state<HTMLElement>();
  const media = matchMedia('(prefers-color-scheme: dark)');
  let systemDark = $state(media.matches);
  const prefersReduced = matchMedia('(prefers-reduced-motion: reduce)');
  let systemReduced = $state(prefersReduced.matches);
  let offline = $state(false);
  let updateAvailable = $state(false);
  let applyingUpdate = $state(false);
  let updateFailed = $state<'general' | 'tabs' | 'editing' | 'dirty'>();
  let unfinishedEdits = $state(false);
  let preparationDialog = $state<HTMLDialogElement>();
  let navigationHash = location.hash;
  const restartActive = () => applyingUpdate || !!updates.preparation;
  const settingsDirty = () => !!profile && profile.onboarding !== 'pending' && JSON.stringify(draft) !== JSON.stringify(profile.settings);
  let pwaDeferred = $state(false);
  let pwaPaused = $state(!pwaPrompts());
  let pwaSession: ReturnType<typeof import('./platform/pwa').reservePwaSession> | undefined;
  let NativeUpdateNotice = $state<typeof import('./components/WindowsUpdateNotice.svelte').default>();
  let applyUpdate: (() => Promise<void>) | undefined;


  let onboarding = $derived(profile?.onboarding === 'pending');
  let live = $derived(onboarding || navigation === 'settings' ? draft : (profile?.settings ?? draft));
  let copy = $derived(messages[live.language]);
  let progressText = $derived(progressCopy(live.language));
  let updateText = $derived(updateCopy(live.language));
  let dark = $derived(live.theme === 'dark' || (live.theme === 'system' && systemDark));
  let chinese = $derived<"zh-Hans" | "zh-Hant">(
    live.primary === 'cuvt' || (live.primary !== 'cuvs' && (live.secondary === 'cuvt' ||
    (live.secondary !== 'cuvs' && live.language === 'zh-Hant'))) ? 'zh-Hant' : 'zh-Hans',
  );

  $effect(() => {
    if (updates.preparation && !preparationDialog?.open) preparationDialog?.showModal();
    else if (!updates.preparation && preparationDialog?.open) preparationDialog.close();
  });

  $effect(() => {
    document.documentElement.lang = live.language;
    const shownTheme = profile ? (dark ? 'dark' : 'light') : startedTheme;
    if (shownTheme) document.documentElement.dataset.theme = shownTheme;
    document.documentElement.dataset.motion = live.motion === 'disabled' ? 'off' : live.motion === 'reduced' ||
      (live.motion === 'system' && systemReduced) ? 'reduced' : 'full';
    document.title = navigation === 'home' ? 'Stillbrook' : (navigation === 'audio' ? audioCopy(live.language).audioBible : navigation === 'data' ? dataCopy(live.language).title : copy[navigation]) + ' · Stillbrook';
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', shownTheme === 'dark' ? '#202622' : '#f7f6ef');
  });

  $effect(() => {
    if (!desktop || !profile) return;
    const preference = live.theme;
    let cancelled = false;
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => {
        if (!cancelled) return getCurrentWindow().setTheme(preference === 'system' ? null : preference);
      })
      .catch((error) => console.warn('Stillbrook could not update the window theme', error));
    return () => { cancelled = true; };
  });

  onMount(() => {
    const followTheme = (event: MediaQueryListEvent) => { systemDark = event.matches; };
    const followMotion = (event: MediaQueryListEvent) => { systemReduced = event.matches; };
    media.addEventListener('change', followTheme);
    prefersReduced.addEventListener('change', followMotion);
    void load();
    const unsubscribe = onActivityRecorded(updateProgress);
    const stopDraft = watchRestartDraft(settingsDirty);
    const checkBackup = () => {
      if (desktop && profile && profile.onboarding !== 'pending' && !restartActive()) {
        void import('./data/service').then(({ automatic }) => { if (!restartActive()) return automatic(); }).catch(() => { backupFailed = true; });
      }
    };
    const initialCheck = window.setTimeout(checkBackup, 7000);
    const backupListener = desktop ? watchBackups((failed) => { backupFailed = failed; }) : undefined;
    const interval = window.setInterval(() => { void updateProgress(); checkBackup(); }, 60_000);
    const visible = () => { if (document.visibilityState === 'visible') void updateProgress(); };
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('focus', updateProgress);
    window.addEventListener('hashchange', move, true);
    const stopPwaWatch = desktop ? undefined : watchPwaPrompts(() => { pwaPaused = !pwaPrompts(); });
    const desktopUpdates = desktop ? window.setTimeout(() => {
      void import('./components/WindowsUpdateNotice.svelte').then(({ default: view }) => { NativeUpdateNotice = view; });
    }, 250) : undefined;
    if (!desktop && import.meta.env.PROD && 'serviceWorker' in navigator) {
      void import('./platform/pwa').then(({ reservePwaSession }) => { pwaSession = reservePwaSession(); });
      void import('virtual:pwa-register').then(({ registerSW }) => {
        const update = registerSW({
          immediate: true,
          onOfflineReady() { offline = true; },
          onNeedRefresh() { updateAvailable = true; pwaDeferred = false; },
          onNeedReload() { /* The confirmation handler reloads after the browser switches controllers. */ },
          onRegisterError(error) { console.warn('Stillbrook offline registration failed', error); },
        });
        applyUpdate = () => update(true);
      });
    }
    return () => {
      media.removeEventListener('change', followTheme);
      prefersReduced.removeEventListener('change', followMotion);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('focus', updateProgress);
      window.removeEventListener('hashchange', move, true);
      window.clearInterval(interval);
      window.clearTimeout(initialCheck);
      backupListener?.();
      window.clearTimeout(desktopUpdates);
      stopPwaWatch?.();
      pwaSession?.dispose();
      unsubscribe();
      stopDraft();
      audioPlayer.dispose();
      cancelPreload();

    };
  });

  function rememberTheme(theme: Profile['settings']['theme']) {
    if (!desktop) {
      try { localStorage.setItem('stillbrook:startup-theme', theme); } catch { /* The profile is authoritative. */ }
    }
  }

  async function load() {
    loadFailed = false;
    try {
      repository ??= await createRepository();
      profile = await repository.load();
      draft = normalizeSettings(profile.settings);
      rememberTheme(profile.settings.theme);
      void updateProgress();
    } catch (error) {
      console.error('Stillbrook profile unavailable', error);
      loadFailed = true;
    }
  }

  async function updateProgress() {
    if (!profile || profile.onboarding === 'pending' || restartActive()) return;
    if (progressRunning) { refreshAgain = true; return; }
    progressRunning = true;
    try {
      progress = await trackWork(refreshProgress());
      progressFailed = false;
      reminding = reminderDue(progress, profile.settings, new Date());
      if (!desktop && reminding && navigation !== 'bible' && navigation !== 'memory') {
        const day = progress.day;
        void sendDeviceReminder(progressText.reminder, day, () => reserveReminder(day))
          .catch((error) => console.warn('Stillbrook device reminder', error));
      }
    } catch (error) {
      progressFailed = true;
      console.error('Stillbrook progress unavailable', error);
    } finally {
      progressRunning = false;
      if (refreshAgain) { refreshAgain = false; void updateProgress(); }
    }
  }

  function openSearch(event?: MouseEvent) {
    const active = event?.currentTarget ?? document.activeElement;
    searchOrigin = active instanceof HTMLElement ? active : undefined;
    searchRoute = location.hash;
    searchOpen = true;
  }

  async function closeSearch() {
    searchOpen = false;
    await tick();
    if (searchRoute === location.hash && searchOrigin?.isConnected && !document.querySelector('dialog[open]')) searchOrigin.focus({ preventScroll: true });
  }

  function searchShortcut(event: KeyboardEvent) {
    if (restartActive() || !profile || onboarding || loadFailed || event.defaultPrevented || event.repeat || event.isComposing ||
      event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k' ||
      document.querySelector('dialog[open]') ||
      event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) return;
    event.preventDefault();
    openSearch();
  }

  async function move(event: HashChangeEvent) {
    const request = ++navigationRequest;
    const desired = readRoute();
    const previous = new URL(event.oldURL).hash;
    const restoreRoute = () => history.replaceState(null, "",
      (readRoute(previous) === navigation ? previous : navigationHash) || "#/" + navigation);
    if (restartActive() || (desktop && desired === 'data' && location.hash.includes('section=updates') && hasRestartDrafts())) {
      // Reader, Creator and Settings also listen for hash changes. A rejected
      // navigation must never rerun their deep-link handlers on the restored URL.
      event.stopImmediatePropagation();
      restoreRoute();
      unfinishedEdits = !restartActive();
      return;
    }
    unfinishedEdits = false;
    if (onboarding || !profile) return;
    if (desired === navigation) { navigationHash = location.hash; return; }
    if (desired !== 'home') await routes[desired]().catch(() => undefined);
    if (request !== navigationRequest || readRoute() !== desired) return;
    if (restartActive()) { restoreRoute(); return; }
    navigationHash = location.hash;
    window.scrollTo(0, 0);
    navigation = desired;
    if (desired === 'home' || desired === 'progress') void updateProgress();
    notice = null;
    await tick();
    if (request === navigationRequest && desired === navigation) main?.focus({ preventScroll: true });
  }

  async function persist(action: 'save' | 'skip' | 'complete', candidate = draft) {
    if (restartActive() || saving || !profile || !repository) return;
    saving = true;
    notice = null;
    try {
      const before = profile;
      profile = await trackWork(repository.save(action === 'skip' ? initialSettings(navigator.language) : candidate, before.revision, action));
      draft = normalizeSettings(profile.settings);
      rememberTheme(profile.settings.theme);
      void updateProgress();
      if (action === 'save') notice = 'saved';
      else {
        navigation = 'home';
        history.replaceState(null, '', '#/home');
        await tick();
        if (navigation === 'home') main?.focus();
      }
    } catch (error) {
      if (String(error).includes('revision-conflict')) {
        await load();
        notice = 'conflict';
      } else {
        console.error('Stillbrook could not save preferences', error);
        notice = 'saveError';
      }
    } finally {
      saving = false;
    }
  }

  async function playSample() {
    await audioPlayer.load(sampleRecording, [], true);
    if (audioPlayer.error) throw new Error('The local validation audio could not play');
  }

  async function updatePwa() {
    if (!pwaPrompts() || !applyUpdate || !pwaSession || applyingUpdate || saving) return;
    if (settingsDirty()) { updateFailed = 'dirty'; return; }
    if (navigation !== 'home' && navigation !== 'settings') { updateFailed = 'editing'; return; }
    applyingUpdate = true;
    updateFailed = undefined;
    let release: (() => void) | undefined;
    let reloading = false;
    try {
      release = await settleForRestart(new AbortController().signal);
      await pwaSession.refresh(applyUpdate, () => !settingsDirty());
      reloading = true;
    } catch (error) {
      const code = String(error);
      updateFailed = code.includes('pwa-active-tabs') ? 'tabs' : code.includes('update-dirty') ? 'dirty' : 'general';
    } finally {
      if (!reloading) { release?.(); applyingUpdate = false; }
    }
  }
</script>

<svelte:window onkeydown={searchShortcut} />
{#if onboarding && !loadFailed}
  <main class="setup-screen" tabindex="-1" bind:this={main}>
    {#if notice}<p class="status error" role="alert">{copy[notice]}</p>{/if}
    {#await import('./components/Onboarding.svelte')}
      <p class="status" role="status">{copy.loading}</p>
    {:then { default: Onboarding }}
      <Onboarding bind:settings={draft} {copy} {saving} oncomplete={() => persist('complete')} onskip={() => persist('skip')} />
    {:catch}
      <p role="alert">{copy.loadError}</p>
      <button type="button" class="button primary" onclick={() => location.reload()}>{copy.retry}</button>
    {/await}
  </main>
{:else}
{#if profile && !loadFailed}
<a class="skip-link" href="#stillbrook-main" onclick={(event) => { event.preventDefault(); main?.focus(); }}>{copy.skipMain}</a>
{/if}
<div class="app-shell" inert={restartActive()} class:collapsed class:preparing={!profile || loadFailed}>
  {#if profile && !loadFailed}
  <aside class="sidebar">
    <a class="brand" href="#/home" aria-label="Stillbrook">
      <span class="brand-mark brand-lockup" aria-hidden="true"></span>
      <img class="brand-icon" src={publicAsset('icons/stillbrook-192.png')} alt="" width="40" height="40" />
      <span class="brand-text">{copy.tagline}</span>
    </a>
    <nav aria-label={copy.nav} class="navigation">
      {#each destinations as destination}
        {@const Icon = destination.icon}
        {@const active = navigation === destination.id || (destination.id === 'settings' && (navigation === 'validation' || navigation === 'data')) || (destination.id === 'bible' && navigation === 'audio')}
        <a href={'#/' + destination.id} onpointerenter={(event) => preload(destination.id, event)} onpointerleave={cancelPreload}
          class:active aria-current={active ? 'page' : undefined} aria-label={copy[destination.id]} title={copy[destination.id]}>
          <Icon size={20} strokeWidth={1.7} aria-hidden="true" />
          <span class="nav-text">{copy[destination.id]}</span>
          <span class="nav-mobile" aria-hidden="true">{destination.id === 'memory' ? copy.memoryShort : destination.id === 'creator' ? copy.creatorShort : copy[destination.id]}</span>
        </a>
      {/each}
    </nav>
    <div class="sidebar-bottom">
      <button class="button plain shell-search" type="button" title={copy.globalSearch + ' (Ctrl+K)'}
        aria-label={copy.globalSearch} aria-keyshortcuts="Control+K Meta+K" onclick={openSearch}>
        <Search size={17} aria-hidden="true" /><span>{copy.globalSearch}</span>
      </button>
      {#if progress}
        <a class="sidebar-streak" href="#/progress" title={progressText.current + ' · ' + progress.summary.streak.current}
          aria-label={progressText.history + ' · ' + progress.summary.streak.current}>
          <Leaf size={17} aria-hidden="true" /><strong>{progress.summary.streak.current}</strong><span>{progressText.current}</span>
        </a>
      {/if}
      <p><ShieldCheck size={17} strokeWidth={1.6} aria-hidden="true" /><span>{copy.local}</span></p>
      <button class="sidebar-toggle" type="button" onclick={() => { collapsed = !collapsed; }} aria-label={collapsed ? copy.expand : copy.collapse} aria-expanded={!collapsed} title={collapsed ? copy.expand : copy.collapse}>
        {#if collapsed}<PanelLeftOpen size={19} strokeWidth={1.7} />{:else}<PanelLeftClose size={19} strokeWidth={1.7} />{/if}
        <span>{copy.collapse}</span>
      </button>
    </div>
  </aside>
  {/if}

  <main id="stillbrook-main" tabindex="-1" bind:this={main} class:audio-open={!!audioPlayer.track && !onboarding} class:reading-route={navigation === 'bible'} class:creator-route={navigation === 'creator'}>
    <div class="content">
      {#if unfinishedEdits}<p class="status" role="alert">{updateText.dirtyInstall}</p>{/if}
      {#if NativeUpdateNotice && profile}<NativeUpdateNotice language={live.language} />{/if}
      {#if updateAvailable && !pwaDeferred && !pwaPaused}
        <div class="status update-banner" role="status">
          <span>{updateFailed === 'tabs' ? updateText.pwaOtherTabs : updateFailed === 'editing' ? updateText.pwaFinish : updateFailed === 'dirty' && settingsDirty() ? updateText.dirtySettings : updateFailed && updateFailed !== 'dirty' ? copy.updateError : copy.updateReady}</span>
          <button class="button plain" type="button" disabled={applyingUpdate || saving} onclick={updatePwa}>{copy.update}</button>
          <button class="button plain" type="button" disabled={applyingUpdate} onclick={() => { pwaDeferred = true; }}>{updateText.pwaLater}</button>
        </div>
      {/if}
      {#if backupFailed && live.notifications.enabled && live.notifications.backup && navigation !== 'data'}
        <p class="status error" role="alert">{dataCopy(live.language).failed} <a href="#/data">{dataCopy(live.language).title}</a></p>
      {/if}
      {#if loadFailed}
        <header class="page-heading"><h1>Stillbrook</h1><p role="alert">{copy.loadError}</p></header>
        <button class="button primary" type="button" onclick={load}>{copy.retry}</button>
      {:else if !profile}
        <p class="status" role="status">{copy.loading}</p>
      {:else}
        {#if notice && navigation !== 'settings' && (navigation !== 'bible' || notice !== 'saved')}<p class="status" class:error={notice !== 'saved'} role={notice === 'saved' ? 'status' : 'alert'}>{copy[notice]}</p>{/if}
        {#key navigation}
        <div class="route-stage">
        {#if navigation === 'home'}
          <HomePage settings={live} {copy} {progress} {reminding} onsearch={openSearch} />
        {:else if navigation === 'data'}
          {#await routes.data() then { default: DataStorage }}<DataStorage language={live.language}/>{/await}
        {:else if navigation === 'settings'}
          {#await routes.settings() then { default: Settings }}
            <Settings bind:settings={draft} savedSettings={profile.settings} {copy} {saving} {notice} onsave={() => persist('save')} />
          {:catch}
            <p role="alert">{copy.loadError}</p>
          {/await}
        {:else if navigation === 'bible'}
          {#await routes.bible()}
            <p role="status">{copy.loading}</p>
          {:then { default: Reading }}
            <Reading {copy} settings={profile.settings} {saving} onpreferences={(settings) => persist('save', settings)} />
          {:catch}
            <p role="alert">{copy.validationError}</p>
          {/await}
        {:else if navigation === 'audio'}
          {#await routes.audio()}
            <p role="status">{copy.loading}</p>
          {:then { default: AudioBible }}
            <AudioBible language={live.language} preferred={audioEdition(profile.settings.primary)} listened={progress?.summary.listenedKeys} />
          {:catch}
            <p role="alert">{copy.validationError}</p>
          {/await}
        {:else if navigation === 'memory'}
          {#await routes.memory()}
            <p role="status">{copy.loading}</p>
          {:then { default: Memory }}
            <Memory settings={profile.settings} />
          {:catch}
            <p role="alert">{copy.validationError}</p>
          {/await}
        {:else if navigation === 'resources'}
          {#await routes.resources()}
            <p role="status">{copy.loading}</p>
          {:then { default: Resources }}
            <Resources settings={profile.settings} validationLabel={copy.openValidation}/>
          {:catch}
            <p role="alert">{copy.validationError}</p>
          {/await}
        {:else if navigation === 'creator'}
          {#await routes.creator()}
            <p role="status">{copy.loading}</p>
          {:then { default: Creator }}
            <Creator settings={profile.settings} />
          {:catch}
            <p role="alert">{copy.validationError}</p>
          {/await}
        {:else if navigation === 'progress'}
          {#if progressFailed}
            <header class="page-heading"><h1>{copy.progress}</h1></header>
            <p role="alert">{progressText.loadFailed}</p>
            <button type="button" class="button outline" onclick={updateProgress}>{copy.retry}</button>
          {:else if progress}
            {#await routes.progress()}
              <p role="status">{copy.loading}</p>
            {:then { default: Progress }}
              <Progress view={progress} settings={profile.settings} title={copy.progress} settingsLabel={copy.editGoals} reminder={reminding} />
            {:catch}
              <p role="alert">{progressText.loadFailed}</p>
            {/await}
          {:else}
            <p role="status">{copy.loading}</p>
          {/if}
        {:else}
          {#await routes.validation()}
            <p role="status">{copy.loading}</p>
          {:then { default: Validation }}
            <Validation {copy} {chinese} onplay={playSample} />
          {:catch}
            <p role="alert">{copy.validationError}</p>
          {/await}
          {#if offline}<p role="status" class="muted">{copy.offlineReady}</p>{/if}
        {/if}
        </div>
        {/key}
      {/if}
    </div>
  </main>

  {#if profile && !onboarding && audioPlayer.track}
    {#await import('./components/AudioPlayer.svelte') then { default: AudioPlayer }}
      <AudioPlayer language={live.language} />
    {:catch}
      <p class="status error" role="alert">{copy.loadError}</p>
    {/await}
  {/if}
  {#if searchOpen && profile}
    {#await import('./components/GlobalSearch.svelte') then { default: GlobalSearch }}
      <GlobalSearch settings={profile.settings} {copy} onclose={closeSearch} />
    {/await}
  {/if}
</div>
{#if desktop}
  <dialog class="data-dialog" bind:this={preparationDialog} aria-labelledby="preparation-title"
    oncancel={(event) => { event.preventDefault(); cancelInstallation(); }}>
    <h2 id="preparation-title">{updateText.preparingTitle}</h2>
    <p role="status" aria-live="polite">{updates.status?.phase.stage === "installing" ? updateText.installing
      : updates.preparation === "cancelling" ? updateText.cancelling : updates.preparation === "native" ? updateText.nativeCopy
      : updates.preparation === "copying" ? updateText.preparing : updateText.finishingWork}</p>
    <div class="button-row">
      <button type="button" class="button outline" disabled={updates.preparation === "cancelling" || updates.status?.phase.stage === "installing"}
        onclick={cancelInstallation}>{dataCopy(live.language).cancel}</button>
    </div>
  </dialog>
{/if}
{/if}
