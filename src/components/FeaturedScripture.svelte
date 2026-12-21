<script lang="ts">
  import { ArrowRight, Bookmark, Ellipsis, Shuffle } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import { bibleCopy } from '../bible/copy';
  import { discoveryIndex, featuredCatalog, featuredEditions, featuredIndex } from '../bible/featured';
  import { copyScripture, readerLink } from '../bible/interaction';
  import { featuredPassage } from '../bible/featured-text';
  import { resolvePassage } from '../bible/passages';
  import { annotationKey, localDay, type Annotation, type PassagePayload } from '../bible/records';
  import { editionLanguage, formatPassage, type Passage } from '../bible/reference';
  import { creatorCopy } from '../creator/copy';
  import { creatorLink } from '../creator/model';
  import { translationLabels, type Copy } from '../lib/i18n';
  import type { Settings, Translation } from '../lib/profile';
  import { memoryCopy } from '../memory/copy';
  import { createBibleRepository } from '../platform/bible';

  let { settings, copy }: { settings: Settings; copy: Copy } = $props();
  let now = $state(new Date());
  let discovery = $state<{ day: string; index: number }>();
  let day = $derived(localDay(now));
  let daily = $derived(featuredIndex(now));
  let index = $derived(discovery?.day === day ? discovery.index : daily);
  let selection = $derived(featuredCatalog[index]);
  let editions = $derived(featuredEditions(settings));
  let title = $derived(discovery?.day === day ? copy.featuredDiscovery : copy.featuredDaily);
  let t = $derived(bibleCopy(settings.language));
  let memory = $derived(memoryCopy(settings.language));
  let versions = $state.raw<PassagePayload[]>([]);
  let notice = $state('');
  let busy = $state(false);
  let pending = $state(true);
  let failed = $state(false);
  let bookmarked = $state(false);
  let generation = 0;
  let actionsMenu: HTMLDetailsElement;
  let menuToggle: HTMLElement;

  function dismissActions(event: KeyboardEvent) {
    if (event.defaultPrevented || event.key !== 'Escape' || !actionsMenu?.open ||
        !(event.target instanceof Node) || !actionsMenu.contains(event.target)) return;
    event.preventDefault();
    actionsMenu.open = false;
    menuToggle?.focus();
  }

  function chooseAction(action: () => void) {
    actionsMenu.open = false;
    menuToggle?.focus({ preventScroll: true });
    action();
  }

  onMount(() => {
    let timer: number;
    const checkDay = () => {
      const next = new Date();
      if (localDay(next) !== localDay(now)) now = next;
      const midnight = new Date(next.getFullYear(), next.getMonth(), next.getDate() + 1).getTime();
      window.clearTimeout(timer);
      timer = window.setTimeout(checkDay, Math.min(30_000, midnight - next.getTime() + 20));
    };
    checkDay();
    window.addEventListener('focus', checkDay);
    document.addEventListener('visibilitychange', checkDay);
    return () => {
      generation++;
      window.clearTimeout(timer);
      window.removeEventListener('focus', checkDay);
      document.removeEventListener('visibilitychange', checkDay);
    };
  });

  $effect(() => { void load(selection.id, selection.passage, editions, settings.language); });

  async function load(id: string, passage: Passage, translations: Translation[], language: Settings['language']) {
    const request = ++generation;
    pending = true;
    failed = false;
    notice = '';
    bookmarked = false;
    const [texts, saved] = await Promise.allSettled([
      Promise.all(translations.map((translation) => featuredPassage(id, passage, translation, language)
        .catch(() => resolvePassage(passage, translation, language)))),
      createBibleRepository().then((repo) => repo.get(annotationKey(passage))),
    ]);
    if (request !== generation) return;
    versions = texts.status === 'fulfilled' ? texts.value.filter((item) => item.text) : [];
    failed = versions.length === 0;
    if (saved.status === 'fulfilled') bookmarked = !!(saved.value as Annotation | undefined)?.bookmarked;
    pending = false;
  }

  async function perform(kind: 'bookmark' | 'memory' | 'copy') {
    if (busy) return;
    const request = generation;
    const { passage } = selection;
    const language = settings.language;
    busy = true;
    notice = '';
    try {
      let message: string;
      if (kind === 'bookmark') {
        const repository = await createBibleRepository();
        const next = !bookmarked;
        await repository.annotate(passage, { bookmarked: next });
        if (request === generation) bookmarked = next;
        message = t.changesSaved;
      } else if (kind === 'memory') {
        const { addPassageToMemory } = await import('../memory/library');
        message = memory[await addPassageToMemory(passage, editions[0], language)];
      } else {
        await copyScripture(passage, editions, language);
        message = t.copied;
      }
      if (request === generation) notice = message;
    } catch {
      if (request === generation) notice = kind === 'copy' ? t.copyFailed : t.saveFailed;
    } finally { busy = false; }
  }
</script>

<svelte:window onkeydown={dismissActions} />

<section class="featured-scripture" aria-labelledby="reflection" data-featured={selection.id}>
  <header class="featured-heading"><h2 id="reflection">{title}</h2><span>{formatPassage(selection.passage, settings.language)}</span></header>
  {#if pending}<p role="status">{copy.loading}</p>
  {:else if failed}
    <p role="status">{t.failed}</p>
    <button class="featured-link" type="button" onclick={() => load(selection.id, selection.passage, editions, settings.language)}>{copy.retry}</button>
  {:else}
    <div class="featured-versions" class:paired={versions.length > 1}>
      {#each versions as version (version.translation)}
        <div>
          <blockquote lang={editionLanguage[version.translation]}>{version.text}</blockquote>
          <p class="featured-edition">{translationLabels[version.translation]}</p>
        </div>
      {/each}
    </div>
  {/if}

  <div class="featured-actions">
    <a class="featured-link" href={readerLink({ first: selection.passage.first, last: selection.passage.first })}>{copy.featuredOpen}<ArrowRight size={15} aria-hidden="true" /></a>
    <button type="button" class="featured-link" disabled={pending || failed || busy} onclick={() => perform('bookmark')} aria-pressed={bookmarked}>
      <Bookmark size={16} class="state-icon" aria-hidden="true" />{bookmarked ? t.unbookmark : t.bookmark}
    </button>
    <details bind:this={actionsMenu}>
      <summary bind:this={menuToggle} class="featured-link" title={copy.featuredMore}><Ellipsis size={19} aria-hidden="true" /><span class="sr-only">{copy.featuredMore}</span></summary>
      <div class="featured-menu">
        <button type="button" class="featured-link" disabled={pending || failed || busy} onclick={() => chooseAction(() => { void perform('memory'); })}>{memory.addReader}</button>
        <button type="button" class="featured-link" disabled={pending || failed || busy} onclick={() => chooseAction(() => { void perform('copy'); })}>{t.copy}</button>
        <a class="featured-link" href={creatorLink(selection.passage, editions[0])}>{creatorCopy(settings.language).open}</a>
        <button type="button" class="featured-link" onclick={() => { discovery = { day, index: discoveryIndex(daily, index) }; }}>
          <Shuffle size={15} aria-hidden="true" />{copy.featuredAnother}</button>
        {#if discovery?.day === day}
          <button type="button" class="featured-link" onclick={() => { discovery = undefined; }}>{copy.featuredToday}</button>
        {/if}
      </div>
    </details>
  </div>
  {#if notice}<p class="featured-notice" role="status">{notice}</p>{/if}
</section>

