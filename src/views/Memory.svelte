<script lang="ts">
  import { activityRecorded } from '../platform/progress';
  import { ArrowRight, BookOpen, Library, Play, RefreshCw } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import MemoryExercise from '../components/MemoryExercise.svelte';
  import MemoryLibrary from '../components/MemoryLibrary.svelte';
  import MemoryPractice from '../components/MemoryPractice.svelte';
  import { creatorCopy } from '../creator/copy';
  import { creatorLink } from '../creator/model';
  import { formatPassage } from '../bible/reference';
  import type { Settings } from '../lib/profile';
  import { memoryCopy } from '../memory/copy';
  import {
    emptyMemory, makeSession, saveDraft, setSession, type Grade, type MemoryCard, type MemorySession,
    type MemoryState, type Question, type SessionKind, type Strictness, type AnswerDraft, type RecallObservation,
  } from '../memory/model';
  import { cardStatus, reviewPlan, reviewReason, submitGrade, troublesomePhrase } from '../memory/schedule';
  import { changeMemory, loadMemory, type MemoryChange } from '../platform/memory';
  import './memory.css';

  let { settings }: { settings: Settings } = $props();
  let t = $derived(memoryCopy(settings.language));
  let data = $state.raw(emptyMemory());
  let panel = $state<'daily' | 'collections' | 'practice'>('daily');
  let active = $state<SessionKind | null>(null);
  let starting = $state(false);
  let loading = $state(true);
  let failed = $state(false);
  let notice = $state<'saveError' | 'conflict' | null>(null);
  let practiceSelection = $state.raw<MemoryCard>();
  let practiceFocus = $state<number>();
  let now = $state(new Date());
  let revision = 0;
  let plan = $derived(reviewPlan(data, settings.memoryGoal, now));
  let session = $derived(active ? data.sessions[active] : null);
  let resumable = $derived(!!data.sessions.guided && !data.sessions.guided.completedAt);
  let practicePaused = $derived(!!data.sessions.practice && !data.sessions.practice.completedAt);
  let learned = $derived(Object.values(data.schedules).filter((item) => !!item.learnedAt).length);
  let mastered = $derived(Object.values(data.schedules).filter((item) => cardStatus(item) === 'mastered').length);
  let upcoming = $derived(Object.values(data.cards).filter((card) => !!data.schedules[card.id])
    .sort((a, b) => data.schedules[a.id].due.localeCompare(data.schedules[b.id].due) || a.id.localeCompare(b.id)).slice(0, 5));

  let difficult = $derived(Object.values(data.cards).flatMap((card) => {
    const schedule = data.schedules[card.id];
    const evidence = data.practiceEvidence?.[card.id];
    const focus = troublesomePhrase(evidence);
    const reason = schedule ? reviewReason(schedule, evidence, plan.day) : focus === undefined ? null : 'phraseReview' as const;
    return reason ? [{ card, reason, focus }] : [];
  }).slice(0, 4));

  onMount(() => {
    void open().then(followPractice);
    const onFocus = () => {
      now = new Date();
      if (!active) void refresh().catch((error) => console.error('Stillbrook memory refresh', error));
    };
    const timer = window.setInterval(() => { now = new Date(); }, 30_000);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  });

  async function refresh() {
    const current = await loadMemory();
    if (current.revision >= revision) {
      data = current.data;
      revision = current.revision;
    }
  }

  async function open() {
    loading = true;
    failed = false;
    try { await refresh(); }
    catch (error) { failed = true; console.error('Stillbrook memory profile', error); }
    finally { loading = false; }
  }

  async function transact<T>(update: (state: MemoryState) => MemoryChange<T> | null): Promise<T | null> {
    const { snapshot, result } = await changeMemory(update);
    if (snapshot.revision >= revision) {
      data = snapshot.data;
      revision = snapshot.revision;
    }
    return result;
  }

  function openSession(kind: SessionKind) {
    active = kind;
    notice = null;
    window.scrollTo(0, 0);
  }

  async function startReview() {
    if (starting) return;
    starting = true;
    notice = null;
    try {
      const date = new Date();
      await transact((state) => {
        if (state.sessions.guided && !state.sessions.guided.completedAt) return null;
        const queue = reviewPlan(state, settings.memoryGoal, date).queue;
        if (!queue.length) return null;
        const next = makeSession('guided', queue, settings.memoryStrictness, date);
        return { data: setSession(state, next), result: next };
      });
      if (data.sessions.guided && !data.sessions.guided.completedAt) openSession('guided');
    } catch (reason) {
      console.error('Stillbrook could not open a memory review', reason);
      notice = 'saveError';
    } finally { starting = false; }
  }

  async function resumePractice() {
    if (starting) return;
    starting = true;
    try {
      await refresh();
      if (data.sessions.practice && !data.sessions.practice.completedAt) openSession('practice');
    } catch (error) {
      console.error('Stillbrook could not resume practice', error);
      notice = 'saveError';
    } finally { starting = false; }
  }

  async function startPractice(queue: Question[], strictness: Strictness) {
    const now = new Date();
    const next = makeSession('practice', queue, strictness, now);
    await transact((state) => ({ data: setSession(state, next), result: true }));
    openSession('practice');
  }

  async function persistAttempt(current: MemorySession, draft: AnswerDraft) {
    // Draft writes do not replace the in-memory question or clear text under the cursor.
    await changeMemory((state) => saveDraft(state, current.kind, current, draft));
  }

  async function gradeAttempt(current: MemorySession, grade: Grade, observation?: RecallObservation) {
    const date = new Date();
    const result = await transact((state) => submitGrade(state, current.kind, current, grade, date, observation));
    now = date;
    if (!result) notice = 'conflict';
    else if (current.kind === 'guided') activityRecorded();
    window.scrollTo(0, 0);
  }

  function followPractice() {
    const id = new URLSearchParams(location.hash.split('?')[1]).get('card');
    const card = id ? data.cards[id] : undefined;
    if (card) { active = null; practiceCard(card); }
  }

  function choose(target: typeof panel) {
    if (target !== 'practice') { practiceSelection = undefined; practiceFocus = undefined; }
    panel = target;
    notice = null;
  }

  function practiceCard(card: MemoryCard, focus?: number) {
    practiceSelection = card;
    practiceFocus = focus;
    choose('practice');
    window.scrollTo(0, 0);
  }

  function leave(kind: SessionKind) {
    active = null;
    practiceSelection = undefined;
    practiceFocus = undefined;
    choose(kind === 'practice' ? 'practice' : 'daily');
    window.scrollTo(0, 0);
    void refresh().catch((error) => console.error('Stillbrook memory refresh', error));
  }

  function dateLabel(day: string) {
    const [year, month, date] = day.split('-').map(Number);
    return new Intl.DateTimeFormat(settings.language, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(Date.UTC(year, month - 1, date)));
  }
</script>

<svelte:window onhashchange={followPractice} />
<div class="memory-view">
  {#if notice}<p class="status error" role="alert">{t[notice]}</p>{/if}
  {#if failed}
    <header class="page-heading"><h1>{t.title}</h1></header>
    <p class="status error" role="alert">{t.memoryError}</p>
    <button type="button" class="button outline" onclick={open}>{t.retry}</button>
  {:else if loading}
    <p class="muted" role="status">{t.working}</p>
  {:else if session}
    {#if session.completedAt}
      <section class="memory-finish">
        <p class="overline muted">{session.kind === 'guided' ? t.daily : t.practice}</p>
        <h1>{session.kind === 'guided' ? t.doneReview : t.donePractice}</h1>
        <dl class="memory-stats">
          <div><dt>{t.recalled}</dt><dd>{session.correct} / {session.queue.length}</dd></div>
          {#if session.kind === 'guided'}
            <div><dt>{t.sessionLearned}</dt><dd>{session.learned}</dd></div>
            <div><dt>{t.mastered}</dt><dd>{session.mastered}</dd></div>
          {/if}
        </dl>
        <button class="button primary" type="button" onclick={() => leave(session!.kind)}>
          {session.kind === 'practice' ? t.continuePractice : t.back}<ArrowRight size={17} aria-hidden="true" />
        </button>
      </section>
    {:else}
      {@const current = session}
      {#key current.id + ':' + current.index}
        <MemoryExercise session={current} {t} language={settings.language}
          onpersist={persistAttempt} ongrade={gradeAttempt}
          onpause={() => leave(current.kind)} />
      {/key}
    {/if}
  {:else}
    <header class="page-heading">
      <h1>{t.title}</h1>
      <p>{t.intro}</p>
    </header>
    <nav class="memory-tabs" aria-label={t.navigation}>
      <button class="button plain" type="button" aria-pressed={panel === 'daily'} onclick={() => choose('daily')}>
        <RefreshCw size={17} aria-hidden="true" />{t.daily}
      </button>
      <button class="button plain" type="button" aria-pressed={panel === 'collections'} onclick={() => choose('collections')}>
        <Library size={17} aria-hidden="true" />{t.collections}
      </button>
      <button class="button plain" type="button" aria-pressed={panel === 'practice'} onclick={() => choose('practice')}>
        <BookOpen size={17} aria-hidden="true" />{t.practice}
      </button>
    </nav>

    {#if panel === 'daily'}
      <section class="memory-review">
        <div class="memory-review-heading">
          <div class="memory-due"><strong>{plan.due}</strong><div><h2>{t.due}</h2><p class="muted">{!resumable && !plan.queue.length ? Object.keys(data.cards).length ? t.caughtUp : t.empty : t.daily}</p></div></div>
          {#if resumable || plan.queue.length}
            <button class="button primary" type="button" disabled={starting} onclick={startReview}>
              <Play size={16} aria-hidden="true" />{starting ? t.working : resumable ? t.resumeReview : t.startReview}
            </button>
          {:else if !Object.keys(data.cards).length}
            <button class="button outline" type="button" onclick={() => choose('collections')}>
              {t.openCollections}<ArrowRight size={16} aria-hidden="true" />
            </button>
          {/if}
        </div>
        <dl class="memory-stats">
          <div><dt>{t.newToday}</dt><dd>{plan.introduced} / {settings.memoryGoal}</dd></div>
          <div><dt>{t.learned}</dt><dd>{learned}</dd></div>
          <div><dt>{t.mastered}</dt><dd>{mastered}</dd></div>
        </dl>
        <p class="field-help">{t.goalNote}</p>
      </section>

      {#if difficult.length}
        <details class="memory-upcoming memory-options">
          <summary>{t.difficult} · {difficult.length}</summary>
          <ul class="memory-card-list">
            {#each difficult as { card, reason, focus } (card.id)}
              <li>
                <div><strong>{formatPassage(card.passage, settings.language)}</strong>
                  <p class="muted">{card.translation.toUpperCase()} · {t[reason]}</p></div>
                <button class="button outline" type="button" onclick={() => practiceCard(card, focus)}>{t.practiceCard}</button>
              </li>
            {/each}
          </ul>
        </details>
      {/if}
      {#if upcoming.length}
        <section class="memory-upcoming">
          <h2>{t.nextDue}</h2>
          <ul class="memory-card-list">
            {#each upcoming as card (card.id)}
              {@const record = data.schedules[card.id]}
              <li>
                <div><strong>{formatPassage(card.passage, settings.language)}</strong><p class="muted">{card.translation.toUpperCase()} · {t[cardStatus(record)]}</p><a href={creatorLink(card.passage, card.translation)}>{creatorCopy(settings.language).open}</a></div>
                <time datetime={record.due}>{dateLabel(record.due)}</time>
              </li>
            {/each}
          </ul>
        </section>
      {/if}
    {:else if panel === 'collections'}
      <MemoryLibrary {data} {t} language={settings.language} primary={settings.primary} {transact} onpractice={practiceCard} />
    {:else}
      {#key practiceSelection?.id + ':' + practiceFocus}
      <MemoryPractice {data} {t} language={settings.language} primary={settings.primary}
        defaultStrictness={settings.memoryStrictness} initialCard={practiceSelection} initialFocus={practiceFocus} suspended={practicePaused}
        onstart={startPractice} onresume={resumePractice} />
      {/key}
    {/if}
  {/if}
</div>
