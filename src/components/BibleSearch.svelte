<script lang="ts">
  import { creatorCopy } from '../creator/copy';
  import { creatorLink } from '../creator/model';
  import { onDestroy, onMount, untrack } from 'svelte';
  import { Search } from '@lucide/svelte';
  import { bibleCopy } from '../bible/copy';
  import { books, formatRef, fromKey, parseReference, testamentOf, verseKey, type Passage } from '../bible/reference';
  import type { SearchReport, SearchRequest } from '../bible/search';
  import { topics } from '../bible/topics';
  import { translationLabels, type Copy } from '../lib/i18n';
  import { translations, type Settings, type Translation } from '../lib/profile';

  let { settings, copy, onopen, initial = '' }: { initial?: string; settings: Settings; copy: Copy; onopen: (passage: Passage, actions?: boolean, edition?: Translation) => void } = $props();
  let t = $derived(bibleCopy(settings.language));
  let mode = $state<'keywords' | 'topics' | 'concordance'>('keywords');
  let query = $state(untrack(() => initial));
  let topicQuery = $state('');
  let edition = $state<Translation | ''>('');
  let book = $state('');
  let testament = $state<SearchRequest['testament']>('');
  let report = $state.raw<SearchReport | null>(null);
  let offset = $state(0);
  let lastRequest: SearchRequest | null = null;
  let working = $state(false);
  let failed = $state(false);
  let worker: Worker | undefined;
  let serial = 0;
  let shownTopics = $derived(topics.filter((topic) => [
    ...Object.values(topic.title), ...topic.terms,
  ].some((value) => value.normalize('NFKC').toLowerCase().includes(topicQuery.normalize('NFKC').trim().toLowerCase()))));
  onMount(() => { if (query) search(); });
  onDestroy(() => worker?.terminate());

  function start(request: SearchRequest) {
    const id = ++serial;
    working = true;
    failed = false;
    lastRequest = request;
    offset = request.offset;
    if (!worker) {
      try {
        worker = new Worker(new URL('../bible/search.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (event: MessageEvent<{ id: number; report?: SearchReport }>) => {
          if (event.data.id !== serial) return;
          report = event.data.report ?? null;
          failed = !event.data.report;
          working = false;
        };
        worker.onerror = () => {
          failed = true;
          working = false;
          worker?.terminate();
          worker = undefined;
        };
      } catch {
        working = false;
        failed = true;
        return;
      }
    }
    worker.postMessage({ id, query: request });
  }

  function search(event?: SubmitEvent) {
    event?.preventDefault();
    const text = query.trim().replace(/[“”]/g, '"');
    if (!text) return;
    if (mode !== 'concordance') {
      const passage = parseReference(text, edition || settings.primary);
      if (passage) { onopen(passage); return; }
    }
    start({ text, editions: edition ? [edition] : [...translations], book, testament, offset: 0, concordance: mode === 'concordance' });
  }

  function paginate(direction: -1 | 1) {
    if (lastRequest) start({ ...lastRequest, offset: offset + 40 * direction });
  }

  function switchMode(next: typeof mode) {
    mode = next;
    if (working) { worker?.terminate(); worker = undefined; }
    serial++;
    working = false;
    failed = false;
    report = null;
  }
</script>

<div class="bible-search">
  <div class="inline-actions" aria-label={t.search}>
    {#each ['keywords', 'topics', 'concordance'] as item}
      <button type="button" class="button" class:primary={mode === item} class:outline={mode !== item} aria-pressed={mode === item}
        onclick={() => switchMode(item as typeof mode)}>{t[item as keyof typeof t]}</button>
    {/each}
  </div>
  {#if mode === 'topics'}
    <label class="field"><span>{t.filterTopics}</span><input type="search" bind:value={topicQuery} /></label>
    {#if !shownTopics.length}<p>{t.none}</p>{/if}
    <div class="topic-grid">
      {#each shownTopics as topic}
        <section>
          <h3>{topic.title[settings.language]}</h3>
          <ul>
            {#each topic.passages as key}
              {@const ref = fromKey(key)}
              <li><button class="text-button" type="button" onclick={() => onopen({ first: ref, last: ref })}>{formatRef(ref, settings.language)}</button></li>
            {/each}
          </ul>
        </section>
      {/each}
    </div>
  {:else}
    {#if mode === 'concordance'}<p class="muted">{t.concordanceHelp}</p>{/if}
    <form onsubmit={search}>
      <div class="search-form">
        <label class="field">
          <span>{mode === 'concordance' ? t.concordance : t.search}</span>
          <input type="search" maxlength="220" placeholder={t.searchHint} bind:value={query} />
        </label>
        <button type="submit" class="button primary" disabled={!query.trim()} aria-label={t.search}><Search size={17} />{t.search}</button>
      </div>
      <div class="reader-preferences">
        <label class="field">
          <span>{t.editions}</span>
          <select bind:value={edition}>
            <option value="">{t.allEditions}</option>
            {#each translations as item}<option value={item}>{translationLabels[item]}</option>{/each}
          </select>
        </label>
        <label class="field">
          <span>{t.testament}</span>
          <select bind:value={testament} onchange={(event) => { if (book && event.currentTarget.value && testamentOf(book) !== event.currentTarget.value) book = ''; }}>
            <option value="">{t.entireBible}</option><option value="old">{t.old}</option><option value="new">{t.new}</option>
          </select>
        </label>
        <label class="field">
          <span>{t.book}</span>
          <select bind:value={book}>
            <option value="">{t.allBooks}</option>
            {#each books.filter((item) => !testament || testamentOf(item.id) === testament) as item}
              <option value={item.id}>{item.names[settings.language]}</option>
            {/each}
          </select>
        </label>
      </div>
    </form>
    {#if working}<p role="status">{copy.running}</p>{/if}
    {#if failed}<p class="status error" role="alert">{t.failed}</p>{/if}
    {#if report && !working}
      <p role="status" data-testid="search-summary" data-elapsed-ms={report.elapsedMs}>{report.total.toLocaleString(settings.language)} {t.results}{mode === 'concordance' ? ' · ' + report.occurrences.toLocaleString(settings.language) + ' ' + t.occurrences : ''}</p>
      {#if !report.total}<p>{t.none}</p>{/if}
      <ol class="search-results">
        {#each report.hits as hit (hit.edition + verseKey(hit.source))}
          {@const passage = { first: hit.ref, last: hit.ref }}
          <li>
            <div class="inline-actions">
              <button class="text-button" type="button" onclick={() => onopen(passage)}>{formatRef(hit.source, settings.language)}</button>
              <span class="muted">{translationLabels[hit.edition]}</span>
            </div>
            <p class="search-excerpt">
              {#each hit.spans as [first, last], index}
                {hit.text.slice(hit.spans[index - 1]?.[1] ?? 0, first)}<mark>{hit.text.slice(first, last)}</mark>
              {/each}
              {hit.text.slice(hit.spans.at(-1)?.[1] ?? 0)}
            </p>
            {#if hit.before || hit.after}<p class="search-context muted">{[hit.before, hit.after].filter(Boolean).join(' … ')}</p>{/if}
            <button class="text-button" type="button" onclick={() => onopen(passage, true, hit.edition)}>{t.study}</button>
            <a class="creator-list-link" href={creatorLink(passage, hit.edition)}>{creatorCopy(settings.language).open}</a>
          </li>
        {/each}
      </ol>
      {#if offset > 0 || offset + report.hits.length < report.total}
        <div class="inline-actions">
          <button type="button" class="button outline" disabled={offset === 0} onclick={() => paginate(-1)}>{t.resultPrevious}</button>
          <button type="button" class="button outline" disabled={offset + report.hits.length >= report.total} onclick={() => paginate(1)}>{t.resultNext}</button>
        </div>
      {/if}
    {/if}
  {/if}
</div>
