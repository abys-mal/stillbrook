<script lang="ts">
  import { onMount } from 'svelte';
  import type { Language } from '../lib/profile';
  import { updateCopy } from '../lib/update-copy';
  import { connectUpdates, downloadUpdate, preference, updates } from '../platform/updates.svelte';

  let { language }: { language: Language } = $props();
  let copy = $derived(updateCopy(language));
  onMount(connectUpdates);
</script>

{#if updates.status?.announce && updates.status.version && !updates.status.disabled}
  {@const status = updates.status}
  <div class="status update-banner" role="status">
    <span title={status.notes?.slice(0, 280)}>{status.ready ? copy.ready : copy.available} · {status.version}</span>
    {#if !status.portable && !status.ready && !updates.action}
      <button class="button plain" onclick={() => downloadUpdate(status.version!)}>{copy.downloadUpdate}</button>
    {/if}
    <a href="#/data?section=updates">{copy.open}</a>
    <button class="button plain" onclick={() => preference({ kind: 'remind' })}>{copy.later}</button>
    <button class="button plain" onclick={() => preference({ kind: 'skip' })}>{copy.skip}</button>
  </div>
{/if}
