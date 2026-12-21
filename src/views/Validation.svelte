<script lang="ts">
  import { AudioLines, Database, FileCheck2, FileText, Image, Play } from '@lucide/svelte';
  import { onDestroy } from 'svelte';
  import type { Copy } from '../lib/i18n';
  import type { Language } from '../lib/profile';
  import { desktop, inspectLocalFile, validateDatabase, validateLocalFile, type DatabaseValidation } from '../platform';
  import { makeVerseImage, renderSamplePdf } from '../validation/media';

  let { copy, chinese, onplay }: {
    copy: Copy; chinese: Exclude<Language, 'en'>; onplay: () => Promise<void>;
  } = $props();

  let database = $state<DatabaseValidation | null>(null);
  let bytes = $state<number | null>(null);
  let image = $state('');
  let notice = $state<'audioStarted' | 'pdfReady' | 'imageReady' | 'validationError' | null>(null);
  let busy = $state('');
  let pdfReady = $state(false);
  let canvas: HTMLCanvasElement;
  let picker = $state<HTMLInputElement>();
  let alive = true;

  onDestroy(() => {
    alive = false;
    if (image) URL.revokeObjectURL(image);
  });

  async function run(name: string, job: () => Promise<void>) {
    if (busy) return;
    busy = name;
    notice = null;
    try {
      await job();
    } catch (error) {
      console.error('Stillbrook validation failed', name, error);
      notice = 'validationError';
    } finally {
      busy = '';
    }
  }

  async function inspectBrowserFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await run('file', async () => {
      if (file.size > 1024 * 1024) throw new Error('file-too-large');
      new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      bytes = file.size;
    });
  }

  function createImage() {
    return run('image', async () => {
      const result = await makeVerseImage(chinese);
      if (!alive) return;
      if (image) URL.revokeObjectURL(image);
      image = URL.createObjectURL(result);
      notice = 'imageReady';
    });
  }
</script>

<header class="page-heading"><h1>{copy.validation}</h1><p>{copy.labIntro}</p></header>
{#if notice}
  <p role={notice === 'validationError' ? 'alert' : 'status'} class="status" class:error={notice === 'validationError'}>{copy[notice]}</p>
{/if}
<div class="lab-grid">
  <section class="action-card" aria-labelledby="database">
    <Database class="card-icon" size={22} aria-hidden="true" />
    <h2 id="database">{copy.database}</h2><p>{copy.databaseIntro}</p>
    <button class="button outline" type="button" disabled={!!busy} onclick={() => run('database', async () => { database = await validateDatabase(); })}>{busy === 'database' ? copy.running : copy.run}</button>
    {#if database}
      <output class="lab-result" data-testid="database-result">
        {database.engine} · {database.rows.toLocaleString()} {copy.rows} · {database.matches.toLocaleString()} {copy.matches}
        <br />{database.writeMs.toFixed(1)} ms {copy.writes} · {database.queryMs.toFixed(1)} ms {copy.queries}
      </output>
    {/if}
  </section>
  <section class="action-card" aria-labelledby="local-audio">
    <AudioLines class="card-icon" size={22} aria-hidden="true" />
    <h2 id="local-audio">{copy.sampleAudio}</h2><p>{copy.audioIntro}</p>
    <button class="button outline" type="button" disabled={!!busy} onclick={() => run('audio', async () => { await onplay(); notice = 'audioStarted'; })}><Play size={16} />{copy.playAudio}</button>
  </section>
  <section class="action-card" aria-labelledby="local-pdf">
    <FileText class="card-icon" size={22} aria-hidden="true" />
    <h2 id="local-pdf">{copy.samplePdf}</h2><p>{copy.pdfIntro}</p>
    <button class="button outline" type="button" disabled={!!busy} onclick={() => run('pdf', async () => {
      await renderSamplePdf(canvas);
      pdfReady = true;
      notice = 'pdfReady';
    })}>{copy.openPdf}</button>
    <canvas class="pdf-preview" aria-label={copy.samplePdf} hidden={!pdfReady} bind:this={canvas}></canvas>
  </section>
  <section class="action-card" aria-labelledby="verse-image">
    <Image class="card-icon" size={22} aria-hidden="true" />
    <h2 id="verse-image">{copy.verseImage}</h2><p>{copy.imageIntro}</p>
    <div class="inline-actions">
      <button class="button outline" type="button" disabled={!!busy} onclick={createImage}>{copy.createImage}</button>
      {#if image}<a class="button plain" download="stillbrook-psalm-23-2.png" href={image}>{copy.getImage}</a>{/if}
    </div>
    {#if image}<img class="verse-preview" src={image} alt={copy.psalmTwo} width="2560" height="1440" />{/if}
  </section>
  <section class="action-card" aria-labelledby="file-access">
    <FileCheck2 class="card-icon" size={22} aria-hidden="true" />
    <h2 id="file-access">{copy.fileAccess}</h2><p>{desktop ? copy.desktopFileIntro : copy.browserFileIntro}</p>
    <div class="inline-actions">
      {#if desktop}
        <button class="button outline" type="button" disabled={!!busy} onclick={() => run('file', async () => { bytes = await validateLocalFile(); })}>{copy.runFile}</button>
        <button class="button plain" type="button" disabled={!!busy} onclick={() => run('file', async () => {
          const result = await inspectLocalFile();
          if (result !== null) bytes = result;
        })}>{copy.chooseFile}</button>
      {:else}
        <input hidden type="file" accept="text/plain,.txt" bind:this={picker} onchange={inspectBrowserFile} />
        <button class="button outline" type="button" disabled={!!busy} onclick={() => picker?.click()}>{copy.chooseFile}</button>
      {/if}
    </div>
    {#if bytes !== null}<output class="lab-result">{bytes} {copy.bytes}</output>{/if}
  </section>
</div>
