<script lang="ts">
  import './resources.css';
  import { ArrowRight, BookOpen, CalendarDays, CircleHelp, Music2, ScrollText } from '@lucide/svelte';
  import { onMount, tick } from 'svelte';
  import type { Settings } from '../lib/profile';
  import { changeResources, loadResources, type ResourceChange } from '../platform/resources';
  import { observe } from '../progress/model';
  import { resourceCopy } from '../resources/copy';
  import { emptyResources, type MediaChange } from '../resources/model';
  import { settlePlans, type ReadingFacts } from '../resources/service';
  let { settings, validationLabel }: { settings: Settings; validationLabel: string } = $props();
  const areas = [{ id: 'hymnal', icon: Music2, title: 'hymnal', intro: 'hymnalIntro' }, { id: 'plans', icon: CalendarDays, title: 'plans', intro: 'plansIntro' },
    { id: 'collections', icon: ScrollText, title: 'collections', intro: 'collectionsIntro' }, { id: 'quizzes', icon: CircleHelp, title: 'quizzes', intro: 'quizzesIntro' }] as const;
  function route() {
    const [, , area, segment] = location.hash.split('/');
    let detail = '';
    try { detail = segment ? decodeURIComponent(segment) : ''; } catch { /* Keep the section available. */ }
    return { area, detail, daily: detail === 'daily' };
  }
  let page = $state(route());
  let section = $derived(areas.find(({ id }) => id === page.area));
  let t = $derived(resourceCopy(settings.language));
  let data = $state.raw(emptyResources());
  let revision = -1;
  let reading = $state.raw<ReadingFacts>([]);
  let today = $state(observe(new Date()).day);
  let ready = $state(false);
  let error = $state(false);
  let heading = $state<HTMLHeadingElement>();

  async function reload() {
    error = false;
    try {
      const result = page.area === 'plans' ? await settlePlans() : await loadResources();
      if ('reading' in result) reading = result.reading as ReadingFacts;
      if (result.revision >= revision) { data = result.data; revision = result.revision; }
    } catch { error = true; }
    finally { ready = true; }
  }
  async function save(change: ResourceChange, media: MediaChange[] = []) {
    error = false;
    try {
      const result = await changeResources(change, media);
      if (result.revision >= revision) { data = result.data; revision = result.revision; }
      if (page.area === 'plans') void reload();
      return true;
    } catch { error = true; return false; }
  }
  function refreshDay() {
    const day = observe(new Date()).day;
    if (day !== today) { today = day; void reload(); }
  }
  async function move() {
    const next = route();
    if (next.area === page.area && next.detail === page.detail) return;
    page = next;
    const loading = reload();
    await tick();
    if (page.area === next.area && page.detail === next.detail) {
      window.scrollTo(0, 0);
      heading?.focus({ preventScroll: true });
    }
    await loading;
  }
  onMount(() => {
    void reload();
    const timer = window.setInterval(refreshDay, 30_000);
    return () => window.clearInterval(timer);
  });
</script>
<svelte:window onhashchange={move} onfocus={() => { refreshDay(); if (page.area === 'plans') void reload(); }}/>
<div class="resources-page">
  <header class="page-heading resources-heading">
    {#if section}<a class="resource-breadcrumb" href="#/resources">← {t.hub}</a>{/if}
    <h1 tabindex="-1" bind:this={heading}>{section ? t[section.title] : t.hub}</h1>
    <p>{section ? t[section.intro] : t.hubIntro}</p>
  </header>
  {#if !section}
    <nav class="resource-hub" aria-label={t.hub}>
      {#each areas as area (area.id)}
        {@const Icon = area.icon}
        <a href={'#/resources/' + area.id} class="resource-destination">
          <span class="resource-icon"><Icon size={22} strokeWidth={1.6} aria-hidden="true"/></span>
          <div><h2>{t[area.title]}</h2><p>{t[area.intro]}</p></div>
          <ArrowRight size={19} aria-hidden="true"/>
        </a>
      {/each}
    </nav>
    <a class="button plain resource-technical" href="#/validation"><BookOpen size={15} aria-hidden="true"/>{validationLabel}</a>
  {:else if !ready}
    <p role="status">{t.loading}</p>
  {/if}
  {#if error}<p role="alert" class="status error">{t.error}</p><button class="button outline" onclick={reload}>{t.loading}</button>{/if}
  {#if ready && section}
    {#key section.id}
      {#if section.id === 'hymnal'}
        {#await import('../components/Hymnal.svelte') then { default: Hymnal }}<Hymnal {data} {t} {save} initial={page.detail} language={settings.language} />{/await}
      {:else if section.id === 'plans'}
        {#await import('../components/ReadingPlans.svelte') then { default: ReadingPlans }}<ReadingPlans {data} {t} {save} {reading} {today} initial={page.detail} language={settings.language}/>{/await}
      {:else if section.id === 'collections'}
        {#await import('../components/ScriptureCollections.svelte') then { default: ScriptureCollections }}<ScriptureCollections {data} {t} {save} initial={page.detail} language={settings.language} primary={settings.primary}/>{/await}
      {:else}
        {#await import('../components/ResourceQuiz.svelte') then { default: ResourceQuiz }}<ResourceQuiz {data} {t} {save} {today} language={settings.language} initialDaily={page.daily}/>{/await}
      {/if}
    {/key}
  {/if}
</div>
