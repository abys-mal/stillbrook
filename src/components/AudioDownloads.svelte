<script lang="ts">
  import { onMount } from 'svelte';
  import { Download, Play, Trash2 } from '@lucide/svelte';
  import { downloads, canDownload } from '../audio/downloads.svelte';
  import { audioPlayer } from '../audio/engine.svelte';
  import { editionTitle, recordingTitle, type Recording } from '../audio/catalog';
  import { audioCopy } from '../audio/copy';
  import type { Language } from '../lib/profile';

  let { language, track, library = false }: { language: Language; track?: Recording; library?: boolean } = $props();
  let t = $derived(audioCopy(language));
  onMount(() => { void downloads.initialize(); });
  const label = (recording: Recording, language: Language) => recordingTitle(recording, language) +
    (recording.edition ? ' · ' + editionTitle(recording.edition, language) : '');
  const size = (bytes: number) => new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024)) + ' MB';
</script>

{#if track?.download}
  {#if downloads.saved[track.id]}
    <div class="audio-actions"><span>{t.downloaded}</span><button class="button plain" type="button" disabled={!!downloads.current} onclick={() => downloads.remove(track.id)}><Trash2 size={15}/>{t.remove}</button></div>
  {:else if canDownload(track)}
    <button class="button outline" type="button" disabled={!!downloads.current} onclick={() => downloads.save([track])}><Download size={16}/>{t.download}</button>
  {:else}
    <p class="muted">{t.webDownload}</p>
  {/if}
{/if}
{#if downloads.current}
  <div class="audio-download-job">
    <div class="audio-actions"><span role="status">{t.downloading} {downloads.current.completed + 1}/{downloads.current.count}</span>
      <button class="button plain" type="button" onclick={() => downloads.cancel()}>{t.cancel}</button></div>
    <progress aria-label={t.downloading} max={downloads.current.total || 1} value={downloads.current.total ? downloads.current.loaded : undefined}></progress>
  </div>
{:else if downloads.error}
  <div class="audio-actions"><p role="alert">{downloads.error === 'storage' ? t.storageError : downloads.error === 'integrity' ? t.integrity : t.downloadError}</p>
    <button class="button outline" type="button" onclick={() => downloads.retry()}>{t.retry}</button></div>
{/if}
{#if library}
  <h2>{t.downloads} <small class="muted">{size(downloads.bytes)}</small></h2>
  {#if !downloads.bytes}<p class="muted">{t.noDownloads}</p>{/if}
  <ul class="audio-queue">
    {#each Object.values(downloads.saved) as { track: saved, size: bytes } (saved.id)}
      <li><button class="button plain" type="button" onclick={() => audioPlayer.load(saved, [])}><Play size={15}/>{label(saved, language)} <small>{size(bytes)}</small></button>
        <button class="button plain icon-button" type="button" disabled={!!downloads.current} aria-label={t.remove + ' ' + label(saved, language)} title={t.remove} onclick={() => downloads.remove(saved.id)}><Trash2 size={17}/></button></li>
    {/each}
  </ul>
{/if}
