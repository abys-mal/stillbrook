<script lang="ts">
  import { ArrowRight, Check, CircleCheck, CircleHelp, RotateCcw, X } from '@lucide/svelte';
  import { onMount, tick } from 'svelte';
  import { books, formatPassage, testamentOf, verseKey } from '../bible/reference';
  import type { Language } from '../lib/profile';
  import type { ResourceChange } from '../platform/resources';
  import { observe } from '../progress/model';
  import type { ResourceCopy } from '../resources/copy';
  import { localize, recordEvent, type Question, type QuizKind, type QuizSession, type ResourceData } from '../resources/model';
  import Segmented from './Segmented.svelte';
  import { dailyQuestions, isCorrect, loadQuizBank, shuffled } from '../resources/quizzes';

  let { data, language, t, today, initialDaily, save }: { data: ResourceData; language: Language; t: ResourceCopy; today: string;
    initialDaily: boolean; save: (change: ResourceChange) => Promise<boolean> } = $props();
  const kinds: QuizKind[] = ['choice','boolean','sequence','matching','missing','identify'];
  let questions = $state.raw<Question[]>([]);
  let loadingBank = $state(true), bankFailed = $state(false);
  let topics = $derived([...new Set(questions.map((item) => item.topic))]);
  let bank = $derived(new Map(questions.map((item) => [item.id, item])));
  async function openBank() {
    loadingBank = true; bankFailed = false;
    try { questions = await loadQuizBank(); }
    catch { bankFailed = true; }
    finally { loadingBank = false; }
  }
  onMount(() => { void openBank(); });
  let dailyMode = $state(false);
  let active = $state(false);
  let busy = $state(false);
  let topic = $state('all');
  let kind = $state<QuizKind | 'all'>('all');
  let level = $state(0);
  let book = $state('');
  let testament = $state('');
  let timed = $state(false);
  let selectedDay = $state('');
  let picks = $state<number[]>([]);
  let feedback = $state<number>();
  let questionHeading = $state<HTMLHeadingElement>();
  let startButton = $state<HTMLButtonElement>();
  let resultHeading = $state<HTMLHeadingElement>();
  let sequenceChoices = $state<HTMLDivElement>();
  let submitButton = $state<HTMLButtonElement>();
  let feedbackButton = $state<HTMLButtonElement>();
  let review = $state(false);
  let session = $derived(dailyMode ? data.daily[selectedDay] : data.practice);
  let cursor = $derived(feedback ?? session?.answers.length ?? 0);
  let current = $derived(session ? bank.get(session.items[cursor]) : undefined);
  let valid = $derived(!!current && (current.kind === 'sequence' || current.kind === 'matching'
    ? picks.length === current.answer.length && picks.every((item) => Number.isInteger(item) && item >= 0) && new Set(picks).size === picks.length : picks.length === 1));
  let filtered = $derived(questions.filter((question) => (topic === 'all' || question.topic === topic)
    && (kind === 'all' || question.kind === kind) && (!level || question.level === level)
    && (!book || question.refs.some((ref) => ref.first.book === book))
    && (!testament || question.refs.some((ref) => testamentOf(ref.first.book) === testament))));
  let choices = $derived(current ? optionOrder(current) : []);
  let initialSeen = false;
  $effect(() => {
    if (initialDaily && !initialSeen) { initialSeen = true; dailyMode = true; }
    if (!initialDaily) initialSeen = false;
  });
  function label(item: Question['prompt']) { return localize(item, language); }
  function optionOrder(item: Question) {
    const values = item.options.map((_, i) => i);
    return item.kind === 'boolean' ? values : shuffled(values, (session?.id ?? '') + item.id);
  }
  async function selectMode(value: boolean) {
    const leavingQuestion = active;
    dailyMode = value; active = false; feedback = undefined; picks = []; review = false;
    if (leavingQuestion) { await tick(); startButton?.focus(); }
  }
  async function start() {
    if (busy || loadingBank || bankFailed) return;
    busy = true;
    const day = today;
    const date = new Date().toISOString();
    try {
      if (dailyMode) {
        selectedDay = day;
        if (!await save((state) => {
          if (state.daily[day]) return null;
          const recent = new Set(Object.entries(state.daily)
            .filter(([date, session]) => date < day && !!session.finishedAt)
            .sort(([left], [right]) => right.localeCompare(left)).slice(0, 7)
            .flatMap(([, session]) => session.items));
          const item: QuizSession = { id: 'daily-' + day, day, items: dailyQuestions(day, questions, recent).map((question) => question.id), answers: [], startedAt: date };
          return { ...state, daily: { ...state.daily, [day]: item } };
        })) return;
      } else {
        const id = crypto.randomUUID();
        const item: QuizSession = { id, items: shuffled(filtered, id).slice(0, 10).map((question) => question.id), answers: [], startedAt: date, timed };
        if (!item.items.length || !await save((state) => ({ ...state, practice: item }))) return;
      }
      feedback = undefined; review = false; picks = []; active = true;
      await tick();
      (questionHeading ?? resultHeading)?.focus();
    } finally { busy = false; }
  }
  async function submit() {
    if (!valid || busy || !session || feedback !== undefined) return;
    const currentSession = session;
    const answer = [...picks];
    const position = cursor;
    const now = new Date();
    busy = true;
    try {
      const saved = await save((state) => {
        const stored = currentSession.day ? state.daily[currentSession.day] : state.practice;
        if (!stored || stored.id !== currentSession.id || stored.answers.length !== position) return null;
        const step = { ...stored, answers: [...stored.answers, answer] };
        if (step.answers.length === step.items.length) step.finishedAt = now.toISOString();
        if (!stored.day) return { ...state, practice: step };
        const event = step.finishedAt && stored.day === observe(now).day && step.items.length === 5
          ? recordEvent('daily-quiz', stored.day, now) : null;
        return { ...state, daily: { ...state.daily, [stored.day]: step },
          events: event && !state.events[event.id] ? { ...state.events, [event.id]: event } : state.events };
      });
      if (saved) {
        feedback = position;
        await tick();
        feedbackButton?.focus();
      }
    } finally { busy = false; }
  }
  function pick(value: number) {
    if (current && feedback === undefined) picks = [value];
  }
  async function order(value: number) {
    if (feedback !== undefined) return;
    const removing = picks.includes(value);
    picks = removing ? picks.filter((item) => item !== value) : [...picks, value];
    await tick();
    const selector = removing ? 'button[data-choice="' + value + '"]' : 'button';
    (sequenceChoices?.querySelector<HTMLButtonElement>(selector) ?? submitButton)?.focus();
  }
  function matching(row: number, choice: number) {
    const next = current?.answer.map((_, index) => picks[index] ?? -1) ?? [];
    next[row] = choice;
    picks = next;
  }
  async function step() {
    picks = [];
    feedback = undefined;
    await tick();
    (questionHeading ?? resultHeading)?.focus();
  }
  function score(entry: QuizSession) {
    return entry.items.filter((id, index) => bank.has(id) && isCorrect(bank.get(id)!, entry.answers[index] ?? [])).length;
  }
  function answerText(item: Question, values = item.answer) {
    return values.map((index) => item.options[index] ? label(item.options[index]) : '').join(item.kind === 'sequence' ? ' → ' : ' · ');
  }
</script>

{#if loadingBank}
  <p class="status" role="status">{t.loading}</p>
{:else if bankFailed}
  <p class="status error" role="alert">{t.error}</p>
  <button class="button outline" onclick={openBank}>{t.retryQuizBank}</button>
{:else}
{#if !active || !current}
<div class="resource-actions resource-tabs" aria-label={t.quizzes}>
  <button class="button plain" aria-pressed={!dailyMode} onclick={() => selectMode(false)}>{t.practice}</button>
  <button class="button plain" aria-pressed={dailyMode} onclick={() => selectMode(true)}>{t.daily}</button>
</div>
{/if}
{#if !active}
  {#if dailyMode}
    <section class="resource-editor">
      <h2>{t.daily}</h2><p class="muted">{t.dailyIntro}</p>
      <button class="button primary" bind:this={startButton} disabled={busy} onclick={start}>{data.daily[today]?.answers.length === 5 ? t.results : data.daily[today] ? t.continue : t.begin}<ArrowRight size={16}/></button>
    </section>
  {:else}
    <section class="resource-editor">
      <h2>{t.practice}</h2><p class="muted">{t.practiceHelp}</p>
      <div class="resource-form-grid">
        <label class="field"><span>{t.topic}</span><select bind:value={topic}><option value="all">{t.all}</option>{#each topics as item}<option value={item}>{t[item as keyof ResourceCopy]}</option>{/each}</select></label>
        <label class="field"><span>{t.mode}</span><select bind:value={kind}><option value="all">{t.all}</option>{#each kinds as item}<option value={item}>{t[item]}</option>{/each}</select></label>
      </div>
      <Segmented label={t.difficulty} value={String(level)} options={[{ id: '0', label: t.all }, { id: '1', label: t.gentle }, { id: '2', label: t.medium }, { id: '3', label: t.challenge }]}
        onchange={(value) => { level = Number(value); }} />
      <details class="quiz-filters">
        <summary>{t.quizFilters}</summary>
        <div class="resource-form-grid">
          <Segmented label={t.testament} value={testament} options={[{ id: '', label: t.all }, { id: 'old', label: t.old }, { id: 'new', label: t.new }]}
            onchange={(value) => { testament = value; }} />
          <label class="field"><span>{t.book}</span><select bind:value={book}><option value="">{t.all}</option>
            {#each books as item}<option value={item.id}>{item.names[language]}</option>{/each}</select></label>
        </div>
        <label class="toggle"><input type="checkbox" bind:checked={timed}/> {t.timed}</label>
      </details>
      {#if !filtered.length}<p class="muted">{t.empty}</p>{/if}
      <div class="resource-actions">
        <button class="button primary" bind:this={startButton} disabled={!filtered.length || busy} onclick={start}>{t.begin}<ArrowRight size={16}/></button>
        {#if data.practice && !data.practice.finishedAt}<button class="button outline" onclick={() => { active = true; step(); }}>{t.continue}</button>{/if}
      </div>
    </section>
  {/if}
{:else if session && current}
  {#key current.id}
  <article class="resource-question">
    <div class="resource-section-head quiz-question-meta"><span class="muted">{t.started} {cursor + 1} / {session.items.length}</span>
      <button class="button plain" type="button" onclick={() => selectMode(dailyMode)}>{t.back}</button></div>
    <progress value={session.answers.length} max={session.items.length} aria-label={t.completed}></progress>
    <h2 tabindex="-1" bind:this={questionHeading}>{label(current.prompt)}</h2>
    {#if current.kind === 'sequence'}
      <p class="muted">{t.ordering}</p>
      {#if picks.length}<ol class="resource-ordered">{#each picks as index (index)}<li><button class="button plain" disabled={feedback !== undefined} onclick={() => order(index)}>{label(current!.options[index])}</button></li>{/each}</ol>{/if}
      <div class="resource-choices" bind:this={sequenceChoices}>{#each choices.filter((choice) => !picks.includes(choice)) as index (index)}<button class="button outline" data-choice={index} disabled={feedback !== undefined} onclick={() => order(index)}>{label(current!.options[index])}</button>{/each}</div>
    {:else if current.kind === 'matching'}
      <div class="resource-matching">{#each current.pairs ?? [] as row, index}
        <label class="field"><span>{label(row)}</span><select value={picks[index] ?? -1} disabled={feedback !== undefined} onchange={(event) => matching(index, Number(event.currentTarget.value))}>
          <option value={-1}>{t.choose}</option>{#each choices as item}<option value={item}>{label(current!.options[item])}</option>{/each}</select>
        </label>
      {/each}</div>
    {:else}
      <div class="resource-choices">{#each choices as index (index)}
        <button class="button outline" class:quiz-correct={feedback !== undefined && current.answer.includes(index)}
          class:quiz-incorrect={feedback !== undefined && picks[0] === index && !current.answer.includes(index)}
          aria-pressed={picks[0] === index} disabled={feedback !== undefined} onclick={() => pick(index)}>
          {#if feedback !== undefined && current.answer.includes(index)}<Check size={17} aria-hidden="true"/><span class="sr-only">{t.answer} · </span>
          {:else if feedback !== undefined && picks[0] === index}<X size={17} aria-hidden="true"/><span class="sr-only">{t.yourAnswer} · </span>{/if}
          {label(current!.options[index])}
        </button>
      {/each}</div>
    {/if}
    {#if feedback !== undefined}
      <div class="resource-feedback" role="status">
        <h3>{#if isCorrect(current, session.answers[cursor] ?? [])}<CircleCheck size={18} aria-hidden="true"/>{t.correct}
          {:else}<CircleHelp size={18} aria-hidden="true"/>{t.correction}{/if}</h3>
        <p>{label(current.explanation)}</p>
        {#if !isCorrect(current, session.answers[cursor] ?? [])}<p>{t.answer} · {answerText(current)}</p>{/if}
        <div class="resource-actions">{#each current.refs as range}<a class="button plain" href={'#/bible/' + verseKey(range.first)}>{formatPassage(range, language)}</a>{/each}</div>
      </div>
      <button class="button primary" bind:this={feedbackButton} onclick={step}>{session.finishedAt ? t.results : t.next}<ArrowRight size={16}/></button>
    {:else}
      <button class="button primary" bind:this={submitButton} disabled={!valid || busy} onclick={submit}>{t.check}<Check size={16}/></button>
    {/if}
  </article>
  {/key}
{:else if session}
  <section class="resource-editor">
    <h2 tabindex="-1" bind:this={resultHeading}>{t.results}</h2><p class="resource-score-number">{score(session)} / {session.items.length}</p>
    {#if session.timed && session.finishedAt && session.startedAt}
      {@const seconds = Math.max(0, Math.round((Date.parse(session.finishedAt) - Date.parse(session.startedAt)) / 1000))}
      <p class="muted">{t.elapsed} · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2,'0')}</p>
    {/if}
    <div class="resource-actions">
      {#if score(session) < session.items.length}<button class="button outline" aria-expanded={review} onclick={() => { review = !review; }}>{t.review}</button>{/if}
      <button class="button plain" onclick={() => selectMode(false)}><RotateCcw size={16}/>{t.practice}</button>
    </div>
    {#if review}
      <ul class="resource-list">{#each session.items as id, index}
        {@const item = bank.get(id)}
        {#if item && !isCorrect(item, session.answers[index] ?? [])}
          <li class="resource-review"><strong>{label(item.prompt)}</strong><p>{answerText(item)}</p><small>{label(item.explanation)}</small>
            <div class="resource-actions">{#each item.refs as range}<a class="button plain" href={'#/bible/' + verseKey(range.first)}>{formatPassage(range, language)}</a>{/each}</div>
          </li>
        {/if}
      {/each}</ul>
    {/if}
  </section>
{/if}
{/if}
