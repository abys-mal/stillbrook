<script lang="ts">
  import { ArrowRight, CalendarDays, CircleHelp } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import { formatPassage } from '../bible/reference';
  import type { Language } from '../lib/profile';
  import { loadResources } from '../platform/resources';
  import { observe } from '../progress/model';
  import { resourceCopy } from '../resources/copy';
  import { emptyResources, localize, type Enrollment } from '../resources/model';
  import { assignments, planDefinition, proofFor, settlePlans, type ReadingFacts } from '../resources/service';
  let { language }: { language: Language } = $props();
  let t = $derived(resourceCopy(language));
  let data = $state.raw(emptyResources());
  let facts = $state.raw<ReadingFacts>([]);
  let today = $state(observe(new Date()).day);
  let summary = $derived(Object.values(data.enrollments).filter((item) => !item.pausedOn && item.start <= today)
    .reverse().map((item) => ({ item, next: nextFor(item) })).find((item) => item.next));
  function nextFor(item: Enrollment) {
    const done = proofFor(item, facts, today);
    return assignments(item).find((_day, i) => !done[i] && !item.completed.includes(i))?.[0];
  }
  onMount(() => {
    let active = true;
    async function refresh() {
      try {
        const local = await loadResources();
        const result = Object.values(local.data.enrollments).length ? await settlePlans() : local;
        if (!active) return;
        data = result.data;
        if ('reading' in result) facts = result.reading as ReadingFacts;
        today = observe(new Date()).day;
      } catch { /* Home stays available while the library is being opened. */ }
    }
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => { active = false; window.clearInterval(timer); };
  });
</script>
<div class="resource-home">
  {#if summary}
    {@const definition = planDefinition(summary.item)}
    <a class="home-row" href={'#/resources/plans/' + encodeURIComponent(summary.item.id)}><CalendarDays size={20} aria-hidden="true"/><div>
      <strong>{summary.item.title ?? (definition ? localize(definition.title, language) : t.latest)}</strong>
      {#if summary.next}<span>{formatPassage(summary.next, language)}</span>{/if}</div><ArrowRight size={17} aria-hidden="true"/></a>
  {/if}
  <a class="home-row" href="#/resources/quizzes/daily"><CircleHelp size={20} aria-hidden="true"/><div><strong>{t.daily}</strong>
    <span>{data.daily[today]?.finishedAt ? t.completed : t.dailyIntro}</span></div><ArrowRight size={17} aria-hidden="true"/></a>
</div>
