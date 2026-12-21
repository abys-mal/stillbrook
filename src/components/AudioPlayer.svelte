<script lang="ts">
  import { publicAsset } from "../lib/public-asset";
  import '../views/audio.css';
  import { AudioLines, SlidersHorizontal, BookOpen, ChevronDown, ChevronUp, Expand, FastForward, Pause, Play, Rewind, SkipBack, SkipForward, Volume1, Volume2, VolumeX, X } from '@lucide/svelte';
  import { onMount, tick } from 'svelte';
  import { audioPlayer as player, speeds } from '../audio/engine.svelte';
  import { canDownload, downloads } from '../audio/downloads.svelte';
  import { allowsSpeechCleanup, editionTitle, recordingTitle, type Recording } from '../audio/catalog';
  import { audioCopy } from '../audio/copy';
  import { companionText } from '../audio/companion';
  import type { Language } from '../lib/profile';
  import AudioDownloads from './AudioDownloads.svelte';
  import Segmented from './Segmented.svelte';
  import AudioVolume from './AudioVolume.svelte';

  let { language }: { language: Language } = $props();
  let modal: HTMLDialogElement;
  let opener: HTMLButtonElement | undefined;
  let playingTrack = $derived(player.track);
  let t = $derived(audioCopy(language));
  let title = $derived(playingTrack?.kind === 'sample' ? t.sample : playingTrack ? recordingTitle(playingTrack, language) : '');
  let detail = $derived(playingTrack ? playingTrack.edition ? editionTitle(playingTrack.edition, language) + ' · ' + playingTrack.credit
    : t[playingTrack.kind as 'instrumental' | 'vocal' | 'midi' | 'personal' | 'sample'] : '');
  let companion = $derived(player.expanded && playingTrack ? companionText(playingTrack, language).catch(() => undefined) : undefined);
  const compactVolume = $props.id();
  let volumePopover = $state<HTMLElement>();
  let silent = $derived(player.muted || player.volume === 0);
  let level = $derived(Math.round(player.volume * 100));
  let seeking = $state<number>();
  let seekTrack = $state('');
  let shown = $derived(seekTrack === playingTrack?.id ? (seeking ?? player.position) : player.position);
  let busy = $derived(player.playing || player.loading);
  let totalTime = $derived(player.duration > 0 ? format(player.duration) : '—');
  let finished = $derived(!busy && !player.error && player.duration > 0 && player.position >= player.duration - .15);
  let issue = $derived(player.error === 'offline' ? t.offline : player.error === 'autoplay' ? t.autoplay
    : player.error === 'progress' ? t.progressError : player.error === 'source' ? t.sourceError : '');
  let miniStatus = $derived(player.loading ? t.buffering : issue || (finished ? t.finished
    : detail + (player.position > 0 && !busy ? ' · ' + t.paused : '')));

  onMount(() => { player.prepareResume(); });
  $effect(() => { player.systemTitle(title, detail); });
  $effect(() => { if (!player.expanded && modal?.open) modal.close(); });

  function format(value: number) {
    const seconds = Math.max(0, Math.floor(value || 0));
    const minutes = Math.floor(seconds / 60);
    return (minutes >= 60 ? Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0') : minutes)
      + ':' + String(seconds % 60).padStart(2, '0');
  }
  function finishSeek(event: Event & { currentTarget: HTMLInputElement }) {
    if (seekTrack === playingTrack?.id) player.seek(Number(event.currentTarget.value));
    seeking = undefined;
  }
  async function expand(event: MouseEvent & { currentTarget: HTMLButtonElement }) {
    opener = event.currentTarget;
    volumePopover?.hidePopover();
    player.expanded = true;
    await tick();
    if (!modal.open) modal.showModal();
  }
  function minimize() {
    if (modal.open) modal.close();
    player.expanded = false;
    opener?.focus();
  }
  function unload() { minimize(); player.close(); }
  function queueLabel(track: Recording) {
    const name = recordingTitle(track, language);
    return track.kind === 'bible' || track.kind === 'sample' ? name : name + ' · ' + t[track.kind];
  }
</script>

{#snippet transport(full: boolean)}
  <button class="button plain icon-button" type="button" aria-label={t.previous} title={t.previous} disabled={!player.previous} onclick={() => player.step(-1)}><SkipBack size={full ? 20 : 17}/></button>
  {#if full && playingTrack?.kind === 'bible'}<button class="button plain icon-button" type="button" aria-label={t.back} title={t.back} disabled={!player.duration} onclick={() => player.seek(player.position - 15)}><Rewind size={18}/></button>{/if}
  <button class="button primary icon-button audio-play" type="button" aria-label={busy ? t.pause : t.play} title={busy ? t.pause : t.play} onclick={() => player.resume()}>
    {#if busy}<Pause size={full ? 22 : 18}/>{:else}<Play size={full ? 22 : 18}/>{/if}
  </button>
  {#if full && playingTrack?.kind === 'bible'}<button class="button plain icon-button" type="button" aria-label={t.forward} title={t.forward} disabled={!player.duration} onclick={() => player.seek(player.position + 15)}><FastForward size={18}/></button>{/if}
  <button class="button plain icon-button" type="button" aria-label={t.next} title={t.next} disabled={!player.next} onclick={() => player.step(1)}><SkipForward size={full ? 20 : 17}/></button>
{/snippet}

{#if playingTrack}
  <section class="audio-mini" aria-label={t.player}>
    <span class="audio-emblem"><AudioLines size={19}/></span>
    <div class="audio-identity"><strong>{title}</strong><small>{miniStatus}</small></div>
    <div class="audio-transport">{@render transport(false)}</div>
    <span class="audio-mini-time">{format(player.position)} / {totalTime}</span>
    <button class="button plain icon-button audio-volume-toggle" aria-label={t.volumeControls} title={t.volumeControls} type="button" popovertarget={compactVolume}>
      {#if silent}<VolumeX size={18} aria-hidden="true"/>{:else if level < 45}<Volume1 size={18} aria-hidden="true"/>{:else}<Volume2 size={18} aria-hidden="true"/>{/if}
    </button>
    <div class="audio-volume-popover" id={compactVolume} popover="auto" bind:this={volumePopover}><AudioVolume {language} /></div>
    <button class="button plain icon-button" aria-label={t.expand} title={t.expand} type="button" onclick={expand}><Expand size={17}/></button>
    <button class="button plain icon-button" aria-label={t.close} title={t.close} type="button" onclick={unload}><X size={19}/></button>
    <progress class="audio-mini-progress" aria-label={t.seek} max={player.duration || 1} value={player.position}></progress>
  </section>
{/if}

<dialog class="audio-dialog" bind:this={modal} aria-labelledby="audio-playing-title" onclose={minimize}>
  {#if playingTrack && player.expanded}
    <div class="audio-sheet">
      <header class="audio-sheet-header">
        <span>{t.player}</span><div class="audio-actions">
          <button class="button plain icon-button" type="button" aria-label={t.collapse} title={t.collapse} onclick={minimize}><ChevronDown size={20}/></button>
          <button class="button plain icon-button" type="button" aria-label={t.close} title={t.close} onclick={unload}><X size={19}/></button>
        </div>
      </header>
      <div class="audio-sheet-grid">
        <section class="audio-track">
          <h2 id="audio-playing-title">{title}</h2>
          <p class="muted audio-edition">{detail}</p>
          <div class="audio-timeline">
            <input aria-label={t.seek} aria-valuetext={format(shown) + ' / ' + totalTime} type="range"
              min="0" max={player.duration || 1} step=".1" value={shown} disabled={!player.duration}
              oninput={(event) => { seekTrack = playingTrack?.id ?? ''; seeking = Number(event.currentTarget.value); }}
              onchange={finishSeek} onpointercancel={() => { seeking = undefined; }}/>
            <div><span>{format(shown)}</span><span>{totalTime}</span></div>
          </div>
          <div class="audio-transport main-transport">{@render transport(true)}</div>
          {#if player.loading}<p role="status" class="audio-feedback">{t.buffering}</p>{/if}
          {#if issue}<p role="alert" class="audio-feedback">{issue}</p>
          {:else if finished}<p role="status" class="audio-feedback">{t.finished}</p>{/if}
          <AudioVolume {language} />
          
          <details class="audio-options">
            <summary><SlidersHorizontal size={16} aria-hidden="true"/>{t.options}</summary>
          <div class="audio-preferences">
            <label class="field"><span>{t.speed}</span><select value={player.speed} onchange={(event) => player.setSpeed(Number(event.currentTarget.value) as typeof player.speed)}>
              {#each speeds as speed}<option value={speed}>{speed}×</option>{/each}
            </select></label>
            <label class="field"><span>{t.timer}</span><select value={player.sleepMinutes} onchange={(event) => player.sleep(Number(event.currentTarget.value))}>
              <option value={0}>{t.off}</option>
              {#each [5, 15, 30, 45, 60] as minutes}<option value={minutes}>{minutes} {t.min}</option>{/each}
            </select></label>
          </div>
          {#if player.music}<Segmented label={t.repeat} value={player.repeat}
            options={[{ id: 'off', label: t.off }, { id: 'all', label: t.all }, { id: 'one', label: t.one }]}
            onchange={(value) => player.setRepeat(value)} />{/if}
          {#if player.music}<label class="audio-check"><input type="checkbox" checked={player.shuffle} onchange={(event) => player.setShuffle(event.currentTarget.checked)}/>{t.shuffle}</label>
          {:else if playingTrack.kind === 'bible'}<label class="audio-check"><input type="checkbox" checked={player.autoNext} onchange={(event) => player.setAutoNext(event.currentTarget.checked)}/>{t.auto}</label>{/if}
          {#if allowsSpeechCleanup(playingTrack)}
            {#if canDownload(playingTrack) || downloads.saved[playingTrack.id]}
              <label class="audio-check"><input type="checkbox" checked={player.cleanNarration} aria-describedby="narration-cleanup-status"
                onchange={(event) => player.setCleanNarration(event.currentTarget.checked)}/>{t.cleanNarration}</label>
              <p class="audio-cleanup-note muted" id="narration-cleanup-status" aria-live="polite">
                {player.cleaned === undefined ? t.cleanerHelp : player.cleaned ? t.cleaned : t.originalAudio}
              </p>
            {:else}<p class="audio-cleanup-note muted">{t.cleanerWindows}</p>{/if}
          {/if}
          </details>
          {#if playingTrack.download}<AudioDownloads {language} track={playingTrack}/>{/if}
          {#if player.queue.length > 1}
            <details class="audio-queue-details"><summary>{t.queue}</summary>
              <ol class="audio-queue">
                {#each player.queue as item (item.id)}
                  <li class:current={item.id === playingTrack.id}>
                    <button class="button plain" type="button" aria-current={item.id === playingTrack.id ? 'true' : undefined} onclick={() => { if (item.id !== playingTrack?.id) void player.load(item); }}>{queueLabel(item)}</button>
                    {#if item.id !== playingTrack.id}<div class="audio-actions">
                      <button type="button" class="button plain icon-button" aria-label={t.up + ' ' + queueLabel(item)} title={t.up} onclick={() => player.editQueue(item.id, -1)}><ChevronUp size={15}/></button>
                      <button type="button" class="button plain icon-button" aria-label={t.down + ' ' + queueLabel(item)} title={t.down} onclick={() => player.editQueue(item.id, 1)}><ChevronDown size={15}/></button>
                      <button type="button" class="button plain icon-button" aria-label={t.remove + ' ' + queueLabel(item)} title={t.remove} onclick={() => player.editQueue(item.id)}><X size={15}/></button>
                    </div>{/if}
                  </li>
                {/each}
              </ol>
            </details>
          {/if}
        </section>
        {#if companion}
          <section class="audio-companion">
            <h3>{playingTrack.ref ? t.text : t.lyrics}</h3>
            {#if playingTrack.ref}
              <p class="muted">{playingTrack.edition === 'web' ? t.webText : t.cuvText}</p>
              <a href={'#/bible/' + playingTrack.ref.book + '.' + playingTrack.ref.chapter + '.1'} onclick={minimize}><BookOpen size={15}/>{t.read}</a>
            {/if}
            {#await companion}
              <p role="status" class="muted">{t.buffering}</p>
            {:then content}
              {#if content}<div class="audio-reading" lang={content.language}>
                {#each content.sections as { label, text }}<p>{#if label}<sup>{label}</sup> {/if}{text}</p>{/each}
              </div>{/if}
            {/await}
          </section>
        {/if}
      </div>
      {#if playingTrack.source}
        <footer class="audio-attribution"><a href={playingTrack.source} target="_blank" rel="noreferrer">{t.source}</a>
          <span>{playingTrack.credit} · {playingTrack.rights}</span>
          {#if playingTrack.edition === 'cuv'}<a href={publicAsset('licenses/FDL-1.3.txt')} target="_blank" rel="noreferrer">{t.license}</a>{/if}
        </footer>
      {/if}
    </div>
  {/if}
</dialog>
