<script lang="ts">
  import './audio.css';
  import { ChevronLeft, ChevronRight, Download, Headphones, Pause, Play } from '@lucide/svelte';
  import { allBibleRecordings, availableBooks, bibleRecording, editionTitle, editions, recordingTitle, type AudioEdition } from '../audio/catalog';
  import { audioCopy } from '../audio/copy';
  import { audioPlayer as player } from '../audio/engine.svelte';
  import { canDownload, downloads } from '../audio/downloads.svelte';
  import { chapterKey } from '../bible/reference';
  import type { Language } from '../lib/profile';
  import AudioDownloads from '../components/AudioDownloads.svelte';
  import Segmented from '../components/Segmented.svelte';
  import { untrack } from 'svelte';

  let { language, preferred, listened }: { language: Language; preferred?: AudioEdition; listened?: ReadonlySet<string> } = $props();
  const params = new URLSearchParams(location.hash.split('?')[1]);
  let edition = $state<AudioEdition>(untrack(() => params.get('edition') === 'cuv' ? 'cuv' :
    params.get('edition') === 'web' ? 'web' : preferred ?? player.track?.edition ?? (language === 'en' ? 'web' : 'cuv')));
  let book = $state(params.get('book') || player.track?.ref?.book || 'PSA');
  let chapter = $state(Number(params.get('chapter')) || player.track?.ref?.chapter || 23);
  let t = $derived(audioCopy(language));
  let books = $derived(availableBooks(edition));
  let chapters = $derived(allBibleRecordings(edition, book));
  let track = $derived(bibleRecording(edition, { book, chapter, verse: 1 }));
  let activeTrack = $derived(!!track && player.track?.id === track.id && (player.playing || player.loading));
  function chooseChapter(value: number) {
    if (Number.isInteger(value) && value >= 1 && value <= chapters.length) chapter = value;
  }
  function playChapter() {
    if (!track) return;
    if (player.track?.id === track.id) void player.resume();
    else void player.load(track, []);
  }
</script>

<header class="page-heading"><h1>{t.audioBible}</h1><p>{t.browse}</p></header>
<section class="audio-browser">
  <div class="audio-preferences audio-passage-picker">
    <Segmented label={t.edition} value={edition} options={editions.map((id) => ({ id, label: editionTitle(id, language) }))}
      onchange={(value) => { edition = value; }} />
    <label class="field"><span>{t.book}</span><select value={book} onchange={(event) => { book = event.currentTarget.value; chapter = 1; }}>
      {#each books as row}<option value={row.id}>{row.names[language]}</option>{/each}
    </select></label>
    <div class="audio-chapter-control">
      <label for="audio-chapter">{t.chapter}</label>
      <div class="number-stepper">
        <button class="button plain" type="button" title={t.previousChapter} aria-label={t.previousChapter} disabled={chapter <= 1}
          onclick={() => chooseChapter(chapter - 1)}><ChevronLeft size={17} aria-hidden="true"/></button>
        <input id="audio-chapter" type="number" min="1" max={chapters.length} value={chapter}
          onkeydown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
          onchange={(event) => { chooseChapter(event.currentTarget.valueAsNumber); event.currentTarget.value = String(chapter); }} />
        <button class="button plain" type="button" title={t.nextChapter} aria-label={t.nextChapter} disabled={chapter >= chapters.length}
          onclick={() => chooseChapter(chapter + 1)}><ChevronRight size={17} aria-hidden="true"/></button>
      </div>
    </div>
  </div>
  {#if track}
    <div class="audio-browse-track">
      <div><h2>{recordingTitle(track, language)}</h2><p class="muted">{track.credit}</p>
        {#if track.ref && listened?.has(chapterKey(track.ref))}<p class="muted">✓ {t.chapterHeard}</p>{/if}
        {#if player.positions[track.id] > 0}
          {@const saved = Math.floor(player.positions[track.id])}
          <p class="muted">{t.savedPosition} · {Math.floor(saved / 60)}:{String(saved % 60).padStart(2, '0')}</p>
        {/if}
      </div>
      <div class="audio-actions">
        <button class="button primary" type="button" onclick={playChapter}>
          {#if activeTrack}<Pause size={16} aria-hidden="true"/>{t.pause}
          {:else}<Play size={16} aria-hidden="true"/>{player.positions[track.id] > 0 ? t.resume : t.playChapter}{/if}
        </button>
        {#if canDownload(track) && chapters.some((item) => !downloads.saved[item.id])}
          <button class="button outline" type="button" disabled={!!downloads.current} onclick={() => downloads.save(chapters)}><Download size={16}/>{t.bookDownload}</button>
        {/if}
      </div>
    </div>
    <section class="audio-storage"><AudioDownloads {language} {track} library/></section>
  {:else}
    <p class="audio-actions muted"><Headphones size={17}/>{t.unavailable}</p>
  {/if}
</section>
