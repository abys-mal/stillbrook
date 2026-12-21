<script lang="ts">
  import { ArrowRight, Check, Leaf, ShieldCheck } from '@lucide/svelte';
  import type { Language } from '../lib/profile';
  import type { ProgressView } from '../platform/progress';
  import { progressCopy } from '../progress/copy';
  import { shiftDay } from '../progress/model';
  let { view, language }: { view: ProgressView; language: Language } = $props();
  let t = $derived(progressCopy(language));
  let summary = $derived(view.summary);
  let week = $derived(Array.from({ length: 7 }, (_, index) => shiftDay(view.day, index - 6)));
  let weekday = $derived(new Intl.DateTimeFormat(language, { weekday: 'short', timeZone: 'UTC' }));
  let full = $derived(new Intl.DateTimeFormat(language, { dateStyle: 'full', timeZone: 'UTC' }));
</script>

<section class="home-streak" aria-labelledby="home-streak-title">
  <div>
    <h2 id="home-streak-title"><Leaf size={17} aria-hidden="true" />{t.current}</h2>
    <p class="home-streak-count"><strong>{summary.streak.current}</strong> {summary.streak.current === 1 ? t.day : t.days}</p>
    <p class="muted">{summary.today.active ? t.todayDone : t.todayOpen}</p>
  </div>
  <div class="home-streak-activity">
    <ol class="streak-week" aria-label={t.recent}>
      {#each week as day (day)}
        {@const entry = summary.days.get(day)}
        {@const date = new Date(day + 'T00:00:00Z')}
        {@const description = entry?.active ? t.activeDay : entry?.protected ? t.protected : t.noActivity}
        <li data-status={entry?.active ? 'active' : entry?.protected ? 'protected' : 'empty'}>
          <time datetime={day} aria-current={day === view.day ? 'date' : undefined} title={full.format(date) + ' · ' + description}>
            <span aria-hidden="true">{weekday.format(date)}</span>
            <span class="streak-day-mark" aria-hidden="true">
              {#if entry?.active}<Check size={15} />{:else if entry?.protected}<ShieldCheck size={15} />{:else}–{/if}
            </span>
            <span class="sr-only">{full.format(date)} · {description}</span>
          </time>
        </li>
      {/each}
    </ol>
    <div class="streak-links">
      <span class="muted"><ShieldCheck size={15} aria-hidden="true" />{t.freeze} · {summary.freezes}</span>
      <a href="#/progress">{t.history}<ArrowRight size={15} aria-hidden="true" /></a>
    </div>
  </div>
</section>

