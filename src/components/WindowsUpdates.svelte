<script lang="ts">
  import { onMount } from 'svelte';
  import { dataCopy } from '../data/copy';
  import { updateCopy } from '../lib/update-copy';
  import type { Language } from '../lib/profile';
  import { checkUpdates, downloadUpdate, installUpdate, localRefresh, preference, updates, type UpdateMode } from '../platform/updates.svelte';

  let { language, open = false }: { language: Language; open?: boolean } = $props();
  const modes: UpdateMode[] = ['notify', 'download', 'manual'];
  let t = $derived(dataCopy(language));
  let u = $derived(updateCopy(language));
  let status = $derived(updates.status);
  let stage = $derived(status?.phase.stage && status.phase.stage !== 'idle' ? status.phase.stage : updates.action ?? 'idle');
  let active = $derived(stage !== 'idle');
  let canChange = $derived(stage !== 'preparing' && stage !== 'installing');
  let message = $derived(updates.error === 'update-check-failed' || updates.error === 'update-ineligible' ? u.checkFailed
    : updates.error === 'update-download-or-signature' || updates.error === 'update-download-required' || updates.error === 'update-too-large' ? u.downloadFailed
    : updates.error === 'update-snapshot-failed' || updates.error === 'update-recovery-required' ? u.snapshotFailed
    : updates.error === 'update-dirty' ? u.dirtyInstall
    : updates.error === 'update-cancelled' ? u.cancelled
    : updates.error === 'update-profile-busy' || updates.error === 'update-busy' || updates.error?.includes('backup-recovery') ? u.profileBusy : u.settingsFailed);
  let details: HTMLDetailsElement;
  let confirm: HTMLDialogElement;
  let intent = $state<'disable' | 'install'>('disable');

  onMount(() => {
    localRefresh();
    if (open) {
      details.open = true;
      details.scrollIntoView({ block: 'start' });
      details.focus({ preventScroll: true });
    }
  });

  function ask(next: typeof intent) { intent = next; confirm.showModal(); }
  function proceed() {
    confirm.close();
    if (intent === 'disable') void preference({ kind: 'disable' });
    else if (status?.version) void installUpdate(status.version);
  }
</script>

<details class="data-panel" id="data-updates" tabindex="-1" bind:this={details}>
  <summary>{t.update}</summary>
  {#if status}
    <dl class="data-usage">
      <dt>{u.current}</dt><dd>{status.currentVersion}</dd>
      <dt>{u.channel}</dt><dd>{u[status.channel]}</dd>
      {#if status.lastCheck}
        <dt>{u.lastCheck}</dt><dd>{new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(status.lastCheck * 1000)}</dd>
      {/if}
    </dl>
    <fieldset class="flat-fieldset" disabled={status.disabled || !canChange}>
      <label class="field"><span>{u.preferences}</span>
        <select value={status.mode} onchange={(event) => preference({ kind: 'mode', mode: event.currentTarget.value as UpdateMode })}>
          {#each modes as mode}<option value={mode}>{u[mode]}</option>{/each}
        </select>
      </label>
      <p class="muted">{u.modeHelp}</p>
    </fieldset>
    {#if status.disabled}
      <p role="status">{u.disabled}</p>
    {:else}
      {#if stage !== 'idle'}<p role="status">{u[stage]}</p>
      {:else if !status.configured}<p role="status">{t.noUpdateSource}</p>
      {:else if status.version}<p role="status">{status.ready ? u.ready : u.available} · {status.version}</p>
      {:else if updates.checked}<p role="status">{t.noUpdate}</p>{/if}
      {#if stage === 'downloading'}
        {#if status.phase.total && status.phase.received !== undefined}
          <progress aria-label={u.downloadUpdate} max={status.phase.total} value={status.phase.received}></progress>
          <span>{Math.floor(Math.min(1, status.phase.received / status.phase.total) * 100)}%</span>
        {:else}<progress aria-label={u.downloadUpdate}></progress>{/if}
      {/if}
      <div class="inline-actions">
        <button class="button outline" disabled={active} onclick={checkUpdates}>{t.checkUpdate}</button>
        {#if status.version && status.portableUrl}
          <a class="button outline" href={status.portableUrl} target="_blank" rel="noreferrer">{u.portableDownload}</a>
        {:else if status.version && !status.portable && !status.ready}
          <button class="button primary" disabled={active} onclick={() => downloadUpdate(status!.version!)}>{u.downloadUpdate}</button>
        {:else if status.ready && !status.portable}
          <button class="button primary" disabled={active} onclick={() => ask('install')}>{t.installUpdate}</button>
        {/if}
        {#if stage === 'downloading'}<button class="button plain" onclick={() => preference({ kind: 'cancel' })}>{u.cancelDownload}</button>{/if}
      </div>
      {#if status.portable}<p class="muted">{u.portableHelp}</p>{/if}
      {#if status.notes}<details class="data-detail"><summary>{u.releaseNotes}</summary><p style="white-space: pre-wrap; overflow-wrap: anywhere">{status.notes}</p></details>{/if}
    {/if}
    <details class="data-detail">
      <summary>{u.advanced}</summary>
      {#if status.disabled}
        <button class="button outline" onclick={() => preference({ kind: 'enable' })}>{u.enable}</button>
      {:else}
        <button class="button outline" disabled={!canChange} onclick={() => ask('disable')}>{u.disable}</button>
      {/if}
    </details>
  {/if}
  {#if updates.error}<p class="status error" role="alert">{message}</p>{/if}
</details>

<dialog class="data-dialog" bind:this={confirm} aria-labelledby="confirm-update">
  <h2 id="confirm-update">{intent === 'disable' ? u.disableConfirm : t.installUpdate}</h2>
  <p>{intent === 'disable' ? u.disableHelp : u.installHelp}</p>
  <div class="inline-actions">
    <button class="button outline" onclick={() => confirm.close()}>{t.cancel}</button>
    <button class="button primary" onclick={proceed}>{intent === 'disable' ? u.disableConfirm : t.installUpdate}</button>
  </div>
</dialog>
