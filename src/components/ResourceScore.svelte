<script lang="ts">
  import { ChevronLeft, ChevronRight, Download, Maximize2, Minimize2, Minus, Plus, Printer, X } from '@lucide/svelte';
  import { onMount, tick } from 'svelte';
  import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
  import { publicAsset } from '../lib/public-asset';
  import type { Language } from '../lib/profile';
  import type { ResourceCopy } from '../resources/copy';
  import { hymnalCopy } from '../resources/hymnal-copy';
  import { attachmentUrl } from '../resources/media';
  import type { MediaLink } from '../resources/model';

  let { hymnId, title, path, attachment, portable, language, t, onclose }: {
    hymnId: string; title: string; path?: string; attachment?: MediaLink; portable: boolean;
    language: Language; t: ResourceCopy; onclose: () => void;
  } = $props();
  const a = $derived(hymnalCopy(language));
  let dialog: HTMLDialogElement;
  let closeButton: HTMLButtonElement;
  let stage = $state<HTMLElement>();
  let canvas = $state<HTMLCanvasElement>();
  let url = $state('');
  let pdf = $state.raw<PDFDocumentProxy>();
  let visual = $state.raw<PDFPageProxy>();
  let page = $state(1);
  let zoom = $state(1);
  let fit = $state<'page' | 'width'>('page');
  let expanded = $state(false);
  let loading = $state(true);
  let failed = $state(false);
  let printing = $state(false);
  let printFailed = $state(false);
  let attempt = $state(0);
  let width = $state(0);
  let height = $state(0);
  let imageSize = $state<{ width: number; height: number }>();
  const original = $derived(visual?.getViewport({ scale: 1 }) ?? imageSize);
  const baseScale = $derived(original && width > 32 && height > 32 ? Math.min((width - 32) / original.width,
    fit === 'page' ? (height - 32) / original.height : Number.POSITIVE_INFINITY, 3) : 0);
  const scale = $derived(baseScale * zoom);
  const pages = $derived(pdf?.numPages ?? 1);
  const pdfScore = $derived(attachment ? attachment.type === 'application/pdf' : /\.pdf$/i.test(path ?? ''));
  const filename = $derived(attachment?.name ?? path?.split('/').at(-1) ?? 'score');
  const shown = $derived(!!original && !failed);

  onMount(() => {
    dialog.showModal();
    closeButton.focus({ preventScroll: true });
  });
  $effect(() => {
    const request = attempt;
    let active = true;
    let temporary: string | undefined;
    let dispose: (() => void) | undefined;
    if (request) { loading = true; failed = false; imageSize = undefined; pdf = visual = undefined; url = ''; }
    void (async () => {
      try {
        let bytes: Uint8Array<ArrayBuffer> | undefined;
        if (attachment) {
          const asset = await attachmentUrl(hymnId, 'score', attachment.type);
          if (!active) { URL.revokeObjectURL(asset.url); return; }
          temporary = asset.url;
          bytes = asset.bytes;
        }
        url = temporary ?? (path ? publicAsset(path) : '');
        if (!url) throw Error('score-unavailable');
        if (pdfScore) {
          const [{ getDocument, GlobalWorkerOptions }, { default: workerSrc }] = await Promise.all([
            import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
          ]);
          if (!active) return;
          GlobalWorkerOptions.workerSrc = workerSrc;
          const task = getDocument({
            ...(bytes ? { data: bytes } : { url }), useSystemFonts: true, useWasm: false,
          });
          dispose = () => { void task.destroy().catch(() => undefined); };
          const loaded = await task.promise;
          if (active) pdf = loaded;
        }
      } catch { if (active) { failed = true; loading = false; } }
    })();
    return () => {
      active = false;
      dispose?.();
      if (temporary) URL.revokeObjectURL(temporary);
      document.querySelector('.score-print-output')?.remove();
    };
  });
  $effect(() => {
    if (!stage) return;
    const target = stage;
    const measure = () => { width = target.clientWidth; height = target.clientHeight; };
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    measure();
    return () => observer.disconnect();
  });
  $effect(() => {
    if (!pdf) return;
    let active = true;
    loading = true;
    void pdf.getPage(page).then((view) => { if (active) visual = view; })
      .catch(() => { if (active) { failed = true; loading = false; } });
    return () => { active = false; };
  });
  function render(target: HTMLCanvasElement, view: PDFPageProxy, resolution: number) {
    const box = view.getViewport({ scale: 1 });
    const safe = Math.min(resolution, Math.sqrt(8_000_000 / (box.width * box.height)), 8192 / Math.max(box.width, box.height));
    const viewport = view.getViewport({ scale: safe });
    target.width = Math.ceil(viewport.width);
    target.height = Math.ceil(viewport.height);
    return view.render({ canvas: target, viewport });
  }
  $effect(() => {
    if (!visual || !canvas || !scale) return;
    const target = canvas;
    const buffer = document.createElement('canvas');
    let task: RenderTask | undefined;
    let active = true;
    loading = true;
    try {
      task = render(buffer, visual, scale * Math.max(1.5, devicePixelRatio));
      void task.promise.then(() => {
        if (!active) return;
        target.width = buffer.width;
        target.height = buffer.height;
        target.getContext('2d')?.drawImage(buffer, 0, 0);
      }).catch(() => { if (active) failed = true; })
        .finally(() => {
          buffer.width = buffer.height = 1;
          if (active) loading = false;
        });
    } catch {
      buffer.width = buffer.height = 1;
      failed = true; loading = false;
    }
    return () => { active = false; task?.cancel(); };
  });
  function go(target: number) {
    if (target < 1 || target > pages) return;
    page = target;
    stage?.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }
  function changeZoom(delta: number) { zoom = Math.min(3, Math.max(.5, Math.round((zoom + delta) * 100) / 100)); }
  function chooseFit(value: 'page' | 'width') {
    fit = value;
    zoom = 1;
    stage?.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }
  function keys(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    switch (event.key) {
      case 'ArrowLeft': case 'PageUp': if (pages < 2) return; go(page - 1); break;
      case 'ArrowRight': case 'PageDown': if (pages < 2) return; go(page + 1); break;
      case '=': case '+': changeZoom(.25); break;
      case '-': changeZoom(-.25); break;
      case '0': chooseFit(fit); break;
      default: return;
    }
    event.preventDefault();
  }
  async function printPage() {
    if (!portable || !shown || printing || loading) return;
    const selected = visual;
    printing = true;
    printFailed = false;
    const sheet = document.createElement('div');
    sheet.className = 'score-print-output';
    try {
      if (selected) {
        const proof = document.createElement('canvas');
        await render(proof, selected, 2.25).promise;
        sheet.append(proof);
      } else {
        const proof = new Image();
        proof.src = url;
        await proof.decode();
        sheet.append(proof);
      }
      if (!dialog.open) return;
      document.body.append(sheet);
      await tick();
      window.print();
    } finally {
      sheet.remove();
      printing = false;
    }
  }
</script>

<dialog bind:this={dialog} aria-labelledby="score-viewer-title" class="hymn-score-dialog" class:expanded
  onclose={onclose} onkeydown={keys}>
  <header class="score-heading">
    <div><p class="muted">{t.sheet}</p><h2 id="score-viewer-title">{title}</h2></div>
    <div class="score-command-group">
      <button class="button plain icon-button" type="button" disabled={printing} onclick={() => { expanded = !expanded; }}
        aria-label={expanded ? a.collapse : a.expand} title={expanded ? a.collapse : a.expand}>
        {#if expanded}<Minimize2 size={18}/>{:else}<Maximize2 size={18}/>{/if}
      </button>
      <button class="button plain icon-button" type="button" bind:this={closeButton} onclick={() => dialog.close()} aria-label={t.close} title={t.close}><X size={20}/></button>
    </div>
  </header>
  <div class="score-tools">
    <div class="score-command-group">
      <button class="button outline" type="button" aria-pressed={fit === 'page'} onclick={() => chooseFit('page')}>{a.fitPage}</button>
      <button class="button outline" type="button" aria-pressed={fit === 'width'} onclick={() => chooseFit('width')}>{a.fitWidth}</button>
      <button class="button plain icon-button" type="button" disabled={zoom <= .5} aria-label={a.zoomOut} title={a.zoomOut} onclick={() => changeZoom(-.25)}><Minus size={17}/></button>
      <output aria-live="polite">{Math.round(zoom * 100)}%</output>
      <button class="button plain icon-button" type="button" disabled={zoom >= 3} aria-label={a.zoomIn} title={a.zoomIn} onclick={() => changeZoom(.25)}><Plus size={17}/></button>
    </div>
    <div class="score-command-group">
      {#if pages > 1}
        <button class="button plain icon-button" type="button" disabled={page <= 1} onclick={() => go(page - 1)} aria-label={a.prevPage} title={a.prevPage} aria-keyshortcuts="ArrowLeft PageUp"><ChevronLeft size={19}/></button>
        <output aria-live="polite">{page} / {pages}</output>
        <button class="button plain icon-button" type="button" disabled={page >= pages} onclick={() => go(page + 1)} aria-label={a.nextPage} title={a.nextPage} aria-keyshortcuts="ArrowRight PageDown"><ChevronRight size={19}/></button>
      {/if}
      {#if portable && url && !failed}
        <a class="button plain icon-button" href={url} download={filename} aria-label={a.download} title={a.download}><Download size={18}/></a>
        <button class="button plain icon-button" type="button" disabled={!shown || loading || printing} onclick={() => printPage().catch(() => { printFailed = true; })}
          aria-label={a.print} title={a.print}><Printer size={18}/></button>
      {/if}
    </div>
  </div>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (The scrollable score needs a keyboard focus target.) -->
  <section class="score-stage" aria-label={t.sheet} aria-busy={loading} bind:this={stage} tabindex="0">
    {#if failed}<p class="status error" role="alert">{a.scoreError}</p>
      <button class="button outline" type="button" onclick={() => { attempt++; }}>{a.retryScore}</button>
    {:else}
      {#if printFailed}<p class="status error" role="alert">{a.printError}</p>{/if}
      {#if loading}<p class="score-loading muted" role="status">{t.loading}</p>{/if}
      {#if pdfScore}
        <canvas class="score-paper" aria-label={title + ' · ' + t.page + ' ' + page} bind:this={canvas}
          style:width={original && scale ? original.width * scale + 'px' : '0px'}
          style:height={original && scale ? original.height * scale + 'px' : '0px'}></canvas>
      {:else if url}
        <img class="score-paper" src={url} alt={t.sheet + ' · ' + title}
          style:width={original && scale ? original.width * scale + 'px' : '0px'}
          style:height={original && scale ? original.height * scale + 'px' : '0px'}
          onload={(event) => {
            const { naturalWidth, naturalHeight } = event.currentTarget as HTMLImageElement;
            imageSize = { width: naturalWidth, height: naturalHeight }; loading = false;
          }} onerror={() => { failed = true; loading = false; }}/>
      {/if}
    {/if}
  </section>
</dialog>
