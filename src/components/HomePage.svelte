<script lang="ts">
  import { ArrowRight, BookOpen, Headphones, Search } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import { audioCopy } from '../audio/copy';
  import { audioPlayer } from '../audio/engine.svelte';
  import { recordingTitle } from '../audio/catalog';
  import { formatRef, isRef, type Ref } from '../bible/reference';
  import type { Copy } from '../lib/i18n';
  import type { Settings } from '../lib/profile';
  import { createBibleRepository } from '../platform/bible';
  import type { ProgressView } from '../platform/progress';
  import { progressCopy } from '../progress/copy';
  import HomeStreak from './HomeStreak.svelte';
  import HomeMemory from './HomeMemory.svelte';
  import ResourceHome from './ResourceHome.svelte';
  import FeaturedScripture from './FeaturedScripture.svelte';
  import '../views/home.css';

  let { settings, copy, progress, reminding, onsearch }: {
    settings: Settings; copy: Copy; progress: ProgressView | null; reminding: boolean; onsearch: (event: MouseEvent) => void;
  } = $props();
  let position = $state<Ref>();
  let date = $derived(progress ? new Date(progress.day + 'T12:00:00Z') : new Date());
  let localeDate = $derived(new Intl.DateTimeFormat(settings.language, { weekday: 'long', month: 'long', day: 'numeric',
    ...(progress ? { timeZone: 'UTC' } : {}) }).format(date));
  let audio = $derived(audioPlayer.track?.kind === 'bible' ? audioPlayer.track : undefined);
  onMount(() => {
    let active = true;
    void createBibleRepository().then((repo) => repo.get('position')).then((saved) => {
      if (active && isRef(saved)) position = saved;
    }).catch(() => {});
    return () => { active = false; };
  });
</script>

<div class="home-page">
  <header class="home-heading page-heading">
    <div><h1>Stillbrook</h1><p>{copy.homeIntro}</p></div>
    <div class="home-heading-right">
      <time datetime={progress?.day}>{localeDate}</time>
      <button class="button outline home-search" aria-label={copy.globalSearch} title={copy.globalSearch}
        type="button" onclick={onsearch}><Search size={18} aria-hidden="true" /></button>
    </div>
  </header>
  <div class="home-desk">
    <FeaturedScripture {settings} {copy} />
    {#if progress}<HomeStreak view={progress} language={settings.language} />{/if}
  </div>
  <section class="home-continuations" aria-labelledby="home-continue">
    <h2 id="home-continue">{copy.homeContinue}</h2>
    <div class="home-rows">
      <a class="home-row" href="#/bible">
        <BookOpen class="card-icon" size={20} aria-hidden="true" />
        <div><strong>{copy.openPsalm}</strong><span>{position ? formatRef(position, settings.language) : copy.readingSample}</span></div>
        <ArrowRight size={17} aria-hidden="true" />
      </a>
      <HomeMemory {settings} />
      {#if audio?.ref && !audioPlayer.playing}
        <a class="home-row" href={'#/audio?book=' + audio.ref.book + '&chapter=' + audio.ref.chapter + '&edition=' + audio.edition}>
          <Headphones size={20} aria-hidden="true" /><div><strong>{audioCopy(settings.language).resume}</strong><span>{recordingTitle(audio, settings.language)}</span></div>
          <ArrowRight size={17} aria-hidden="true" />
        </a>
      {/if}
      <ResourceHome language={settings.language} />
    </div>
  </section>
  {#if reminding}<p class="progress-note home-progress-note">{progressCopy(settings.language).reminder}</p>{/if}
</div>
