<script lang="ts">
  import { Search, X } from '@lucide/svelte';
  import { onDestroy, onMount } from 'svelte';
  import { featuredEditions } from '../bible/featured';
  import { readerLink } from '../bible/interaction';
  import { formatPassage, parseReference, type Passage } from '../bible/reference';
  import type { SearchReport } from '../bible/search';
  import { bibleCopy } from '../bible/copy';
  import { categories, localSearchIndex, rankLocal, type LocalResult } from '../lib/discovery';
  import type { Copy } from '../lib/i18n';
  import type { Settings } from '../lib/profile';
  import { resourceCopy } from '../resources/copy';

  let { settings, copy, onclose }: { settings: Settings; copy: Copy; onclose: () => void } = $props();
  let dialog: HTMLDialogElement;
  let field: HTMLInputElement;
  let query = $state('');
  let term = $state('');
  let exact = $state.raw<Passage>();
  let local = $state.raw<LocalResult[]>([]);
  let report = $state.raw<SearchReport>();
  let working = $state(false);
  let indexing = $state(false);
  let partial = $state(false);
  let failure = $state(false);
  let worker: Worker | undefined;
  let request = 0;
  let alive = true;
  let startedIndex = false;

  let b = $derived(bibleCopy(settings.language));
  let r = $derived(resourceCopy(settings.language));
  let categoryLabels = $derived({ scripture: copy.bible, hymns: r.hymnal, collections: r.collections,
    plans: r.plans, annotations: b.saved, memory: copy.memory });
  let results = $derived(rankLocal(local, term, exact, report?.hits));
  let scripture = $derived(exact ? [{ ref: exact.first, passage: exact, text: '', edition: undefined }]
    : (report?.hits ?? []).slice(0, 8).map((hit) => ({ ...hit, passage: { first: hit.ref, last: hit.ref } })));

  onMount(() => {
    dialog.showModal();
    field.focus();
  });

  function loadLocalIndex() {
    if (startedIndex) return;
    startedIndex = true;
    indexing = true;
    void localSearchIndex(settings.language).then((index) => {
      if (alive) { local = index.entries; partial = index.partial; indexing = false; }
    }).catch(() => { if (alive) { partial = true; indexing = false; } });
  }
  onDestroy(() => { alive = false; worker?.terminate(); });

  function search(event: SubmitEvent) {
    event.preventDefault();
    const text = query.trim().replace(/[“”]/g, '"');
    const id = ++request;
    term = text;
    report = undefined;
    exact = parseReference(text, settings.primary) ?? undefined;
    failure = false;
    working = false;
    if (!text) return;
    loadLocalIndex();
    if (exact) { worker?.terminate(); worker = undefined; return; }
    working = true;
    try {
      if (!worker) {
        worker = new Worker(new URL('../bible/search.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (message: MessageEvent<{ id: number; report?: SearchReport }>) => {
          if (message.data.id !== request) return;
          report = message.data.report;
          failure = !report;
          working = false;
        };
        worker.onerror = () => { worker?.terminate(); worker = undefined; working = false; failure = true; };
      }
      worker.postMessage({ id, query: { text, editions: featuredEditions(settings), book: '', testament: '', offset: 0, concordance: false } });
    } catch { working = false; failure = true; }
  }
</script>

<dialog class="global-search" bind:this={dialog} onclose={onclose} aria-labelledby="global-search-heading"
  onkeydown={(event) => { if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); dialog.close(); } }}>
  <header>
    <div><h2 id="global-search-heading">{copy.globalSearch}</h2><p class="muted">{copy.globalSearchHelp}</p></div>
    <button type="button" class="button plain icon-button" aria-label={b.close} onclick={() => dialog.close()}><X size={19} aria-hidden="true" /></button>
  </header>
  <form class="global-search-form" onsubmit={search}>
    <label class="field"><span class="sr-only">{copy.globalSearch}</span>
      <input bind:this={field} type="search" maxlength="180" bind:value={query} placeholder={b.searchHint} /></label>
    <button type="submit" class="button primary" disabled={!query.trim()}><Search size={16} aria-hidden="true" />{copy.globalSearchButton}</button>
  </form>
  {#if term}
    {#if working || indexing}<p class="muted" role="status">{copy.running}</p>{/if}
    {#if failure || partial}<p class="muted" role="status">{copy.globalPartial}</p>{/if}
    {#if !working && !indexing && !results.length && !scripture.length}<p role="status">{b.none}</p>{/if}
    {#each categories as category}
      {#if category === 'scripture' && scripture.length}
        <section class="global-results">
          <h3>{categoryLabels[category]}</h3>
          <ul>
            {#each scripture as hit}
              <li><a href={readerLink(hit.passage)} onclick={() => dialog.close()}>
                <strong>{formatPassage(hit.passage, settings.language)}{hit.edition ? ' · ' + hit.edition.toUpperCase() : ''}</strong>
                {#if hit.text}<span>{hit.text}</span>{/if}
              </a></li>
            {/each}
          </ul>
        </section>
      {:else}
        {@const matches = results.filter((result) => result.category === category).slice(0, 6)}
        {#if matches.length}
          <section class="global-results">
            <h3>{categoryLabels[category]}</h3>
            <ul>{#each matches as result (result.href)}
              <li><a href={result.href} onclick={() => dialog.close()}><strong>{result.title}</strong>{#if result.detail}<span>{result.detail}</span>{/if}</a></li>
            {/each}</ul>
          </section>
        {/if}
      {/if}
    {/each}
    <a class="global-dedicated" href={'#/bible?search=' + encodeURIComponent(term)} onclick={() => dialog.close()}>{b.search}</a>
  {:else}
    <details><summary>{copy.shortcuts}</summary>
      <dl class="global-shortcuts">
        <div><dt><kbd>Ctrl</kbd> + <kbd>K</kbd></dt><dd>{copy.globalSearch}</dd></div>
        <div><dt><kbd>Alt</kbd> + <kbd>PgUp</kbd> / <kbd>PgDn</kbd></dt><dd>{b.previous} / {b.next}</dd></div>
        <div><dt><kbd>Shift</kbd> + {copy.selectVerse}</dt><dd>{b.endVerse}</dd></div>
        <div><dt><kbd>Esc</kbd></dt><dd>{b.close}</dd></div>
      </dl>
    </details>
  {/if}
</dialog>

