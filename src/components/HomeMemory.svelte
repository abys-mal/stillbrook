<script lang="ts">
  import { ArrowRight, Compass } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import type { Settings } from '../lib/profile';
  import { memoryCopy } from '../memory/copy';
  import { emptyMemory } from '../memory/model';
  import { reviewPlan } from '../memory/schedule';
  import { loadMemory } from '../platform/memory';

  let { settings }: { settings: Settings } = $props();
  let data = $state.raw(emptyMemory());
  let now = $state(new Date());
  let t = $derived(memoryCopy(settings.language));
  let plan = $derived(reviewPlan(data, settings.memoryGoal, now));
  let unfinished = $derived(data.sessions.guided && !data.sessions.guided.completedAt);
  onMount(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const snapshot = await loadMemory();
        if (alive) { data = snapshot.data; now = new Date(); }
      } catch { /* Keep Home available when the memory store is unavailable. */ }
    };
    void refresh();
    window.addEventListener('focus', refresh);
    const timer = window.setInterval(refresh, 60_000);
    return () => { alive = false; window.removeEventListener('focus', refresh); window.clearInterval(timer); };
  });
</script>

{#if unfinished || plan.queue.length}
  <a class="home-row" href="#/memory">
    <Compass class="card-icon" size={22} aria-hidden="true" />
    <div><strong>{unfinished ? t.resumeReview : t.startReview}</strong><span>{t.due} · {plan.due}</span></div>
    <ArrowRight size={19} class="end-icon" aria-hidden="true" />
  </a>
{/if}

