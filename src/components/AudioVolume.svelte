<script lang="ts">
  import '../views/audio.css';
  import { Volume1, Volume2, VolumeX } from '@lucide/svelte';
  import { audioPlayer as player } from '../audio/engine.svelte';
  import { audioCopy } from '../audio/copy';
  import type { Language } from '../lib/profile';

  let { language }: { language: Language } = $props();
  let t = $derived(audioCopy(language));
  let silent = $derived(player.muted || player.volume === 0);
  let level = $derived(Math.round(player.volume * 100));
</script>

<div class="audio-volume">
  <button class="button plain icon-button" type="button" aria-label={silent ? t.unmute : t.mute}
    title={silent ? t.unmute : t.mute} onclick={() => player.setMuted(!silent)}>
    {#if silent}<VolumeX size={19} aria-hidden="true"/>{:else if level < 45}<Volume1 size={19} aria-hidden="true"/>{:else}<Volume2 size={19} aria-hidden="true"/>{/if}
  </button>
  <label class="field audio-volume-field">
    <span>{t.volume}</span>
    <input type="range" min="0" max="100" step="1" value={level}
      aria-valuetext={player.muted ? t.mutedVolume.replace('{level}', String(level)) : level + '%'}
      oninput={(event) => player.setVolume(event.currentTarget.valueAsNumber / 100, false)}
      onchange={() => player.saveVolume()}/>
  </label>
  <output aria-hidden="true">{level}%</output>
</div>
