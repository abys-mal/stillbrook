<script lang="ts">
  import './data.css';
  import { onMount, tick } from 'svelte';
  import { Archive, ArrowLeft, FolderOpen, HardDrive, Package } from '@lucide/svelte';
  import type { Language } from '../lib/profile';
  import { desktop } from '../platform';
  import { localize } from '../resources/model';
  import { downloads } from '../audio/downloads.svelte';
  import { dataCopy, type Labels } from '../data/copy';
  import { inspectBackup } from '../data/format';
  import { catalog, packages, type PackageInfo } from '../data/packages.svelte';
  import { loadSafetyBackup, safetyKind } from '../data/storage';
  import { watchBackups } from '../data/backup-notifications';
  import { watchRestartDraft } from '../data/restart-work';
  import { automatic, automaticFailed, applyBackup, clearReplaceable, configure, counts, downloadSafety, exportPersonal, mergeLocalRecovery,
    openDirectory, status, storageUsage, type BackupStatus } from '../data/service';

  let { language }: { language: Language } = $props();
  let t = $derived(dataCopy(language));
  let backup = $state.raw<BackupStatus>();
  let enabled = $state(true), retention = $state(7), includeMedia = $state(false);
  let pending = $state.raw<Awaited<ReturnType<typeof inspectBackup>>>();
  let inspected = $derived(pending && counts(pending.data));
  let summary = $state.raw<Record<string, number | undefined>>();
  let storagePersistent = $state(false), safety = $state<'portable' | 'local'>();
  let available = $state.raw<PackageInfo[]>([]);
  let catalogError = $state(false), online = $state(navigator.onLine);
  let message = $state<{ key: keyof Labels; error?: boolean; extra?: string }>();
  let busy = $state(false);
  let mode = $state<'restore' | 'merge' | 'mergeRecovery' | 'removeAudio' | 'remove'>();
  let target = $state<PackageInfo>();
  let dialog: HTMLDialogElement;
  let picker: HTMLInputElement;
  let listed = $derived([...available, ...packages.installed.filter((item) => !available.some(({ id }) => id === item.info.id)).map((item) => item.info)]);
  let formatter = $derived(new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }));

  function alert(key: keyof Labels, error = false, extra?: string) { message = { key, error, extra }; }
  const syncNetwork = () => { online = navigator.onLine; if (online && catalogError) void loadCatalog(); };
  async function followSection() {
    if (!location.hash.startsWith('#/data?')) return;
    const name = new URLSearchParams(location.hash.split('?')[1]).get('section');
    if (!name || !['backup', 'packages', 'storage', 'updates'].includes(name)) return;
    await tick();
    const section = document.getElementById('data-' + name);
    if (section instanceof HTMLDetailsElement) section.open = true;
    section?.scrollIntoView({ block: 'start' });
    section?.focus({ preventScroll: true });
  }
  onMount(() => {
    void followSection();
    void refresh(); void packages.initialize().catch(() => alert('error', true)); void loadCatalog();
    void navigator.storage?.persisted?.().then((value) => { storagePersistent = value; }).catch(() => {});
    const unsubscribe = watchBackups(() => { void loadStatus(); });
    const stopDraft = watchRestartDraft(() => !!backup && (enabled !== backup.enabled || retention !== backup.retention));
    return () => { unsubscribe(); stopDraft(); };
  });
  async function loadCatalog() { try { available = await catalog(); catalogError = false; } catch { catalogError = true; } }
  async function loadStatus(reset = false) {
    if (desktop) {
      try {
        const prior = backup;
        backup = await status();
        if (reset || !prior) { enabled = backup.enabled; retention = backup.retention; }
      } catch { alert('failed', true); }
    }
    safety = await safetyKind().catch(() => undefined);
  }
  async function refresh() {
    await loadStatus();
    try { summary = await storageUsage(); } catch { /* Optional estimates vary by browser. */ }
  }
  const bytes = (n: number) => n < 1024 * 1024
    ? new Intl.NumberFormat(language, { maximumFractionDigits: 0 }).format(n / 1024) + ' KiB'
    : new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(n / (1024 * 1024)) + ' MiB';

  async function run(task: () => Promise<void>) {
    if (busy) return;
    busy = true; message = undefined;
    try { await task(); }
    catch (error) {
      const key = error instanceof Error ? error.message : String(error);
      safety = await safetyKind().catch(() => undefined);
      alert(key.includes('backup-local-quota') ? 'localRecoveryQuota' : key.includes('backup-local-permission') ? 'localRecoveryPermission'
        : key.includes('backup-local-damaged') ? 'localRecoveryDamaged' : key.includes('backup-local-write') ? 'localRecoveryWrite'
        : key.includes('backup-size') ? 'sizeError' : key.includes('backup-stale') ? 'stale' : key.includes('backup-conflict') ? (safety === 'local' ? 'conflictRecoveryLocal' : 'conflictRecovery')
        : key.includes('backup-lock-unavailable') ? 'lockUnavailable' : key.includes('backup-recovery') ? 'recovery' : 'error', true);
    } finally { busy = false; }
  }
  function exportBackup() { return run(async () => { if (await exportPersonal(includeMedia)) alert('saveOK'); }); }
  function settings(destination: 'keep'|'choose'|'default') {
    return run(async () => {
      backup = await configure(enabled, retention, destination); alert('settingsOK');
    });
  }
  function schedule() {
    return run(async () => {
      const saved = await automatic(true);
      await loadStatus();
      alert(automaticFailed() ? 'failed' : saved ? 'saveOK' : 'already', automaticFailed());
    });
  }
  function inspect(file?: File) {
    if (!file) return;
    return run(async () => {
      pending = undefined;
      try { pending = await inspectBackup(file); }
      catch (err) { alert(String(err).includes('backup-size') && file.size ? 'incomingTooLarge' : 'invalid', true); }
      finally { picker.value = ''; }
    });
  }
  function ask(action: NonNullable<typeof mode>, pack?: PackageInfo) {
    mode = action; target = pack; dialog.showModal();
  }
  function confirmAction() {
    return run(async () => {
      const action = mode;
      dialog.close();
      if (action === 'removeAudio') { await downloads.clear(); await refresh(); alert('cleared'); return; }
      if (action === 'remove' && target) { await packages.remove(target.id); alert('packRemoved'); return; }
      if (action === 'mergeRecovery' || (action === 'merge' || action === 'restore') && pending) {
        const copies = action === 'mergeRecovery' ? await mergeLocalRecovery() : await applyBackup(pending!, action);
        sessionStorage.setItem('stillbrook:transfer-result', JSON.stringify({ action: action === 'mergeRecovery' ? 'merge' : action, copies }));
        location.reload();
      }
    });
  }
  onMount(() => {
    try {
      const value = JSON.parse(sessionStorage.getItem('stillbrook:transfer-result') ?? 'null');
      if (!value) return;
      sessionStorage.removeItem('stillbrook:transfer-result');
      alert(value.action === 'merge' ? 'successMerge' : 'successRestore', false, value.copies ? t.conflicts + ' · ' + value.copies : undefined);
    } catch { /* No result to announce. */ }
  });
  async function install(info: PackageInfo) {
    message = undefined;
    try { await packages.download(info); alert('packDone'); }
    catch (error) { if (error instanceof DOMException && error.name === 'AbortError') alert('packStop'); else alert('packFail', true); }
  }
  async function persistBrowser() {
    try { storagePersistent = await navigator.storage?.persist?.() ?? false; } catch { storagePersistent = false; }
    alert(storagePersistent ? 'persistYes' : 'persistNo');
  }
</script>

<svelte:window ononline={syncNetwork} onoffline={syncNetwork} onhashchange={followSection}/>
<header class="page-heading"><a class="button plain" href="#/settings/storage"><ArrowLeft size={16}/>{t.settings}</a>
  <h1>{t.title}</h1><p>{t.intro}</p>
</header>
{#if message}<p class="status" class:error={message.error} role={message.error ? 'alert' : 'status'}>{t[message.key]} {message.extra ?? ''}</p>{/if}
{#if busy}<p class="status" role="status">{t.working}</p>{/if}
<div class="data-panels">
  <section class="data-panel" id="data-backup" tabindex="-1">
    <h2><Archive size={21}/>{t.backups}</h2>
    <p class="muted">{t.mediaHelp}</p>
    {#if !desktop}<p class="field-help">{t.browser}</p>{/if}
    <label class="toggle"><input type="checkbox" bind:checked={includeMedia} disabled={busy}/> {t.include}</label>
    <div class="inline-actions">
      <button class="button primary" disabled={busy} onclick={exportBackup}>{t.export}</button>
      <button class="button outline" disabled={busy} onclick={() => picker.click()}>{t.inspect}</button>
      {#if safety === 'portable'}<button class="button plain" disabled={busy} onclick={() => run(async () => { const blob = await loadSafetyBackup(); if (blob) downloadSafety(blob); })}>{t.safety}</button>
      {:else if safety === 'local'}<button class="button plain" disabled={busy} onclick={() => ask('mergeRecovery')}>{t.mergeRecovery}</button>{/if}
      <input type="file" class="sr-only" tabindex="-1" aria-hidden="true" bind:this={picker} accept=".stillbrook" onchange={(event) => inspect(event.currentTarget.files?.[0])}/>
    </div>
    {#if safety === 'local'}<p class="field-help">{t.localRecoveryHelp}</p>{/if}
    {#if inspected && pending}
      <section class="data-detail" aria-label={t.verified}>
        <h3>{t.verified}</h3>
        <p>{t.created} · {formatter.format(new Date(pending.created))} · {t.version} {pending.version}</p>
        <p class="muted">{pending.media ? t.included : t.excluded}</p>
        <dl class="data-usage">{#each Object.entries(inspected) as [key, value]}
          <dt>{t[key as keyof Labels]}</dt><dd>{value}</dd>
        {/each}</dl>
        <div class="inline-actions">
          <button class="button primary" disabled={busy} onclick={() => ask('merge')}>{t.merge}</button>
          <button class="button outline" disabled={busy} onclick={() => ask('restore')}>{t.restore}</button>
          <button class="button plain" onclick={() => { pending = undefined; }}>{t.cancel}</button>
        </div>
      </section>
    {/if}
    {#if desktop}
      <details class="data-detail"><summary>{t.auto}</summary>
        <p class="muted">{backup?.lastSuccessMs ? t.successful + ' · ' + formatter.format(backup.lastSuccessMs) : t.never}</p>
        <label class="toggle"><input type="checkbox" bind:checked={enabled} disabled={busy}/> {t.enabled}</label>
        <label class="field data-number"><span>{t.retention}</span><input type="number" min="1" max="90" bind:value={retention} disabled={busy}/></label>
        {#if backup}<p class="field-help data-path">{backup.destination}</p>{/if}
        <div class="inline-actions">
          <button class="button outline" disabled={busy || !retention || retention < 1 || retention > 90} onclick={() => settings('keep')}>{t.apply}</button>
          <button class="button plain" disabled={busy} onclick={() => settings('choose')}><FolderOpen size={17}/>{t.choose}</button>
          <button class="button plain" disabled={busy} onclick={() => settings('default')}>{t.default}</button>
          <button class="button plain" disabled={busy} onclick={schedule}>{t.run}</button>
        </div>
      </details>
    {/if}
  </section>

  <details class="data-panel" id="data-packages" tabindex="-1">
    <summary><Package size={21}/>{t.packages}</summary>
    <p class="muted">{t.core} · {t.coreHelp}</p>
    {#if catalogError}<p class="status" role="status">{t.unavailable} <button class="button plain" onclick={loadCatalog}>{t.retry}</button></p>{/if}
    <ul class="data-pack-list">
      {#each listed as info (info.id)}
        {@const installed = packages.installed.find(({ info: item }) => item.id === info.id)}
        {@const update = installed && installed.info.version < info.version}
        <li>
          <div><h3>{localize(info.title, language)}</h3>
          <p>{localize(info.description, language)}</p>
          <small>{installed ? t.installed : t.available} · {t.version} {info.version} · English / 中文 · {bytes(info.bytes)}</small>
          <small>{info.license} · {info.attribution}</small></div>
          <div class="inline-actions">
            {#if info.compatible !== 1}<span class="muted">{t.incompatible}</span>
            {:else if !installed || update}<button class="button outline" disabled={!!packages.current || !online} onclick={() => install(info)}>{update ? t.updatePack : t.download}</button>{/if}
            {#if installed}<button class="button plain" disabled={!!packages.current} onclick={() => ask('remove', info)}>{t.remove}</button>{/if}
          </div>
          {#if packages.current?.id === info.id}<div class="inline-actions">
            <progress aria-label={t.download} max={packages.current.total} value={packages.current.loaded}></progress>
            <button class="button plain" onclick={() => packages.cancel()}>{t.cancel}</button></div>
          {/if}
        </li>
      {/each}
    </ul>
  </details>

  <details class="data-panel" id="data-storage" tabindex="-1">
    <summary><HardDrive size={21}/>{t.storage}</summary>
    {#if summary}
      <dl class="data-usage">
      {#each ['texts','scores','bundledAudio','images','narration','recordedHymns','personalMedia','personalRecords','caches','usage','quota'] as key}
        {#if summary[key] !== undefined}<dt>{t[(key === 'usage' ? 'estimate' : key) as keyof Labels]}</dt><dd>{bytes(summary[key]!)}</dd>{/if}
      {/each}
      <dt>{t.packages}</dt><dd>{bytes(packages.bytes)}</dd>
      {#if backup}<dt>{t.automaticBytes}</dt><dd>{bytes(backup.automaticBytes)}</dd>{/if}
      </dl>
    {/if}
    <div class="inline-actions">
      <button class="button plain" onclick={refresh}>{t.refreshed}</button>
      <button class="button outline" disabled={busy} onclick={() => ask('removeAudio')}>{t.removeAudio}</button>
      <button class="button plain" disabled={busy} onclick={() => run(async () => { await clearReplaceable(); await refresh(); alert('cleared'); })}>{t.clear}</button>
      {#if desktop}
        <button class="button plain" onclick={() => run(() => openDirectory('backups'))}>{t.open}</button>
        <button class="button plain" onclick={() => run(() => openDirectory('profile'))}>{t.openProfile}</button>
      {:else if !storagePersistent}
        <button class="button outline" onclick={persistBrowser}>{t.requestPersistence}</button>
      {:else}<p class="muted">{t.persistYes}</p>{/if}
    </div>
  </details>
  {#if desktop}
    {#await import('../components/WindowsUpdates.svelte') then { default: Updates }}
      <Updates {language} open={new URLSearchParams(location.hash.split('?')[1]).get('section') === 'updates'}/>
    {/await}
  {/if}
</div>

<dialog class="data-dialog" bind:this={dialog} aria-labelledby="data-confirm">
  {#if mode}<h2 id="data-confirm">{t[mode]}</h2>
    <p>{t[mode === 'restore' ? 'restoreHelp' : (mode === 'merge' || mode === 'mergeRecovery') ? 'mergeHelp' : mode === 'remove' ? 'packRemove' : 'removeAudioHelp']}</p>
    <div class="inline-actions">
      <button class="button outline" onclick={() => dialog.close()}>{t.cancel}</button>
      <button class="button primary" disabled={busy} onclick={confirmAction}>{t[mode === 'restore' ? 'confirmRestore' : (mode === 'merge' || mode === 'mergeRecovery') ? 'confirmMerge' : mode]}</button>
    </div>
  {/if}
</dialog>
