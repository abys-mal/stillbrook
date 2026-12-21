<script lang="ts">
  import './progress.css';
  import { audioCopy } from '../audio/copy';
  import { BookOpen, ChevronLeft, ChevronRight, Compass, Leaf, Route, ShieldCheck } from '@lucide/svelte';
  import type { Settings } from '../lib/profile';
  import type { ProgressView } from '../platform/progress';
  import { achievements } from '../progress/achievements';
  import { localize, progressCopy } from '../progress/copy';
  import { freezeLimit, shiftDay } from '../progress/model';
  import { untrack } from 'svelte';

  let { view, settings, title, settingsLabel, reminder }: {
    view: ProgressView; settings: Settings; title: string; settingsLabel: string; reminder: boolean;
  } = $props();
  const icons = { reading: BookOpen, memory: Compass, time: Leaf, plan: Route };
  let summary = $derived(view.summary);
  let copy = $derived(progressCopy(settings.language));
  let currentMonth = $derived(view.day.slice(0, 7));
  let month = $state(untrack(() => currentMonth));
  let list = $derived(achievements.map((item) => ({ ...item, unlocked: item.earned(summary) }))
    .sort((a, b) => Number(b.unlocked) - Number(a.unlocked)));
  let target = $derived(view.state.targets[view.day] ?? {
    reading: settings.trackReadingGoal ? settings.readingGoal : 0, memory: settings.trackMemoryGoal ? settings.memoryGoal : 0,
  });
  let formatter = $derived(new Intl.DateTimeFormat(settings.language, {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  }));
  let weekdays = $derived(new Intl.DateTimeFormat(settings.language, { weekday: 'short', timeZone: 'UTC' }));
  let dateFormatter = $derived(new Intl.DateTimeFormat(settings.language, { dateStyle: 'full', timeZone: 'UTC' }));
  let cells = $derived(calendar(month));

  function calendar(key: string) {
    const first = new Date(key + '-01T00:00:00Z');
    const offset = (first.getUTCDay() + 6) % 7;
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    return Array.from({ length: offset + last }, (_, index) =>
      index < offset ? null : shiftDay(key + '-01', index - offset));
  }

  function move(delta: number) {
    const date = new Date(month + '-01T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth() + delta);
    month = date.toISOString().slice(0, 7);
  }
</script>

<div class="progress-page">
  <header class="page-heading"><h1>{title}</h1><p>{copy.intro}</p></header>
  {#if view.rollback}<p class="progress-note" role="status">{copy.clock}</p>
  {:else if reminder}<p class="progress-note">{copy.reminder}</p>
  {:else if summary.streak.current === 0 && summary.streak.activeDays > 0}<p class="progress-note">{copy.welcomeBack}</p>{/if}

  <div class="progress-pair progress-overview">
    <section class="progress-card progress-streak" aria-labelledby="streak-heading">
      <div class="progress-card-title"><Leaf size={19} aria-hidden="true" /><h2 id="streak-heading">{copy.current}</h2></div>
      <p class="progress-big"><span data-testid="current-streak">{summary.streak.current}</span> <small>{summary.streak.current === 1 ? copy.day : copy.days}</small></p>
      <p class="muted">{summary.today.active ? copy.todayDone : copy.todayOpen}</p>
      <dl class="progress-inline">
        <div><dt>{copy.longest}</dt><dd>{summary.streak.longest}</dd></div>
        <div><dt>{copy.active}</dt><dd data-testid="active-days">{summary.streak.activeDays}</dd></div>
        <div><dt>{copy.freeze}</dt><dd><ShieldCheck size={15} aria-hidden="true" /><span data-testid="freezes">{summary.freezes}</span><span class="muted">/ {freezeLimit}</span></dd></div>
      </dl>
    </section>
    <section class="progress-card progress-history" aria-labelledby="activity-calendar">
      <h2 id="activity-calendar">{copy.calendar}</h2>
      <div class="progress-month">
        <button class="button plain icon-button" type="button" aria-label={copy.earlier} onclick={() => move(-1)}><ChevronLeft size={19} /></button>
        <strong aria-live="polite">{formatter.format(new Date(month + '-01T00:00:00Z'))}</strong>
        <button class="button plain icon-button" type="button" aria-label={copy.later} disabled={month >= currentMonth} onclick={() => move(1)}><ChevronRight size={19} /></button>
      </div>
      <div class="progress-calendar">
        {#each Array.from({ length: 7 }, (_, i) => i + 1) as date}
          <span class="progress-weekday">{weekdays.format(new Date(Date.UTC(2024, 0, date)))}</span>
        {/each}
        {#each cells as date}
          {#if date}
            {@const entry = summary.days.get(date)}
            {@const kind = entry?.active ? copy.activeDay : entry?.protected ? copy.protected : copy.noActivity}
            <time datetime={date} class:active-day={entry?.active} class:protected-day={entry?.protected && !entry.active}
              class:current-day={date === view.day} aria-current={date === view.day ? 'date' : undefined} title={dateFormatter.format(new Date(date + 'T00:00:00Z')) + ' · ' + kind}>
              <span aria-hidden="true">{Number(date.slice(-2))}</span>{#if entry?.protected && !entry.active}<ShieldCheck size={12} aria-hidden="true"/>{/if}<span class="sr-only">{dateFormatter.format(new Date(date + 'T00:00:00Z'))} · {kind}</span>
            </time>
          {:else}<span aria-hidden="true"></span>{/if}
        {/each}
      </div>
      <div class="progress-legend"><span><i></i>{copy.activeDay}</span><span><i></i>{copy.protected}</span></div>
    </section>
  </div>

  <div class="progress-pair progress-detail">
    <section class="progress-card" aria-labelledby="daily-goals">
      <header class="progress-section-head">
        <h2 id="daily-goals">{copy.goals}</h2>
        <a class="button plain" href="#/settings/goals">{settingsLabel}</a>
      </header>
      {#if !target.reading && !target.memory}<p class="muted">{copy.noGoals}</p>{/if}
      {#each ['reading', 'memory'] as kind}
        {@const key = kind === 'reading' ? 'reading' : 'memory'}
        {@const label = key === 'reading' ? copy.goalReading : copy.goalMemory}
        {#if target[key] > 0}
          <div class="progress-goal" class:reached={summary.today[key] >= target[key]}>
            <p>{label}<span>{summary.today[key]} / {target[key]}</span></p>
            <progress value={summary.today[key]} max={target[key]} aria-label={label}></progress>
            {#if summary.today[key] >= target[key]}<small>{copy.goalDone}</small>{/if}
          </div>
        {/if}
      {/each}
      <div class="progress-statistics">
        <h2>{copy.reading}</h2>
        <dl><div><dt>{copy.chapters}</dt><dd>{summary.chapters}</dd></div>{#if summary.listened}<div><dt>{audioCopy(settings.language).listened}</dt><dd>{summary.listened}</dd></div>{/if}<div><dt>{copy.books}</dt><dd>{summary.books.length}</dd></div></dl>
        <h2>{copy.memory}</h2>
        <dl><div><dt>{copy.learned}</dt><dd>{summary.learned}</dd></div><div><dt>{copy.mastered}</dt><dd>{summary.mastered}</dd></div>
          <div><dt>{copy.reviews}</dt><dd>{summary.reviews}</dd></div></dl>
      </div>
    </section>

    <section class="progress-card progress-level" aria-labelledby="level-heading">
      <div class="progress-card-title"><Compass size={19} aria-hidden="true" /><h2 id="level-heading">{copy.level} {summary.level.level}</h2></div>
      <p class="progress-big"><span data-testid="progress-xp">{summary.totalXp}</span> <small>{copy.xp}</small></p>
      <div class="progress-meter-line">
        <progress value={summary.level.earned} max={summary.level.requirement} aria-label={copy.level}></progress>
        <span>{summary.level.earned} / {summary.level.requirement} {copy.xp}</span>
      </div>
    </section>
  </div>

  <details class="progress-card progress-achievements">
    <summary><span>{copy.achievements}</span><span>{list.filter((item) => item.unlocked).length} / {list.length}</span></summary>
    <ul>
      {#each list as item (item.id)}
        {@const Icon = icons[item.group]}
        <li class:earned-achievement={item.unlocked}>
          <span class="progress-achievement-icon"><Icon size={19} aria-hidden="true" /></span>
          <div><strong>{localize(settings.language, item.name)}</strong><p>{localize(settings.language, item.detail)}</p></div>
          <span>{item.unlocked ? copy.earned : copy.upcoming}</span>
        </li>
      {/each}
    </ul>
  </details>
</div>
