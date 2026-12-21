<script lang="ts">
  import { checkpointBeforeRestart, trackWork } from '../data/restart-work';
  import { ArrowRight, Eye, Minus, Pause, Plus } from '@lucide/svelte';
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { audioEdition, bibleRecording } from '../audio/catalog';
  import { resolvePassage } from '../bible/passages';
  import { chapterKey, editionLanguage, formatPassage } from '../bible/reference';
  import { translationLabels } from '../lib/i18n';
  import type { Language } from '../lib/profile';
  import type { MemoryCopy } from '../memory/copy';
  import Segmented from './Segmented.svelte';
  import { assess, evaluateText, prepareExercise, recallObservation, removedUnits, suggestedGrade, typingCue, type ExercisePlan } from '../memory/exercise';
  import type { AnswerDraft, Grade, MemorySession, RecallObservation } from '../memory/model';

  let { session, t, language, onpersist, ongrade, onpause }: {
    session: MemorySession; t: MemoryCopy; language: Language;
    onpersist: (position: MemorySession, draft: AnswerDraft) => Promise<void>; ongrade: (position: MemorySession, grade: Grade, observation?: RecallObservation) => Promise<void>; onpause: () => void;
  } = $props();
  const position = untrack(() => session);
  const question = position.queue[position.index];
  const seed = untrack(() => session.id + ':' + session.index);
  const translation = question.card.translation;
  const scriptureLang = editionLanguage[translation];
  const mode = question.exercise;
  const arrange = mode === 'scramble' || mode === 'sequence';
  const accumulating = mode === 'cumulative';
  const staged = accumulating || mode === 'study';
  const targeted = mode === 'targeted';
  const narrated = audioEdition(translation);
  const recording = narrated && chapterKey(question.card.passage.first) === chapterKey(question.card.passage.last)
    ? bibleRecording(narrated, question.card.passage.first) : undefined;
  let draft = $state<AnswerDraft>(untrack(() => structuredClone(position.draft)));
  let text = $state('');
  let cue = $state<'initials' | 'text'>();
  let liveChecks = $state(false);
  let composing = $state(false);
  let maskScope = $state<'words' | 'phrases'>(question.difficulty === 'challenge' ? 'phrases' : 'words');
  let plan = $state.raw<ExercisePlan>();
  let loading = $state(true);
  let failed = $state(false);
  let saveFailed = $state(false);
  let advancing = $state(false);
  let boundary = $state<HTMLElement>();
  let submitButton = $state<HTMLButtonElement>();
  let timer: number | undefined;
  let dirty = false;
  let pending: Promise<void> = Promise.resolve();

  let ref = $derived(formatPassage(question.card.passage, language));
  let phrases = $derived(plan?.phrases ?? []);
  let part = $derived(Math.min(Math.max(0, phrases.length - 1),
    accumulating ? Math.floor(draft.stage / 2) : question.focus ?? draft.part ?? 0));
  let readingStage = $derived(staged && draft.stage % 2 === 0);
  let focusStage = $derived(targeted && draft.stage === 0);
  let expected = $derived(accumulating ? phrases.slice(0, part + 1).join('').trim() :
    focusStage ? (phrases[part] ?? text).trim() : text);
  let result = $derived(draft.checked && plan && mode !== 'flashcard'
    ? accumulating || focusStage
      ? evaluateText(expected, draft.typed, scriptureLang, session.strictness)
      : assess(question, text, plan, draft, session.strictness, language) : null);
  let anotherStage = $derived(accumulating && part + 1 < phrases.length || focusStage && session.kind === 'guided');
  let partLabel = $derived(t.partLabel.replace('{current}', String(part + 1)).replace('{total}', String(phrases.length)));
  let typing = $derived(!readingStage && !arrange && mode !== 'blanks' && mode !== 'reference'
    && (mode !== 'progressive' || draft.stage >= 4) && mode !== 'flashcard');
  let liveMatch = $derived(!liveChecks || composing || !draft.typed.trim() || typingCue(expected, draft.typed, scriptureLang, session.strictness));
  let hint = $derived(cue === 'initials' ? prepareExercise(question, expected, seed).hints.map(({ text }) => text).join('') : expected);
  let hidden = $derived(plan && mode === 'progressive' ? removedUnits(plan, draft.stage, question.difficulty) : new Set<number>());
  let answerReady = $derived(!!plan && (mode === 'blanks' ? plan.blankIds.every((id) => !!draft.blanks[id]?.trim())
    : arrange ? draft.arrangement.length === plan.pieces.length
    : !readingStage && !composing && (mode !== 'progressive' || draft.stage >= 4) && !!draft.typed.trim()));
  let instructions = $derived(t[({
    flashcard: 'flashPrompt', blanks: 'blankPrompt', progressive: 'progressivePrompt',
    hints: scriptureLang === 'en' ? 'hintsEnglish' : 'hintsChinese', scramble: 'scramblePrompt',
    recall: 'recallPrompt', reference: 'referencePrompt', study: 'studyPrompt', cumulative: 'cumulativePrompt',
    sequence: 'scramblePrompt', targeted: 'targetPrompt',
  } as const)[mode]]);
  let status = $derived(t.counter.replace('{current}', String(session.index + 1)).replace('{total}', String(session.queue.length)));

  async function load() {
    loading = true;
    failed = false;
    try {
      const content = await resolvePassage(question.card.passage, translation, language);
      if (!content.text) throw new Error('empty-memory-passage');
      text = content.text;
      plan = prepareExercise(question, text, seed, content.lines);
    } catch (error) {
      console.error('Stillbrook could not load a memory passage', error);
      failed = true;
    } finally {
      loading = false;
    }
    await tick();
    boundary?.focus({ preventScroll: true });
  }

  onMount(() => { void load(); return checkpointBeforeRestart(flush); });
  onDestroy(() => {
    void flush().catch(() => undefined);
  });

  function selectPhrase(index: number) {
    draft.part = index;
    restartAnswer();
    draft.assisted = false;
  }

  function changed() {
    dirty = true;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { void flush().catch(() => { saveFailed = true; }); }, 180);
  }

  function flush() {
    window.clearTimeout(timer);
    if (dirty) {
      dirty = false;
      const value = $state.snapshot(draft) as AnswerDraft;
      pending = trackWork(pending.catch(() => undefined).then(() => onpersist(position, value)).catch((error) => {
        dirty = true;
        throw error;
      }));
    }
    return pending;
  }

  async function next(grade: Grade) {
    if (advancing) return;
    advancing = true;
    saveFailed = false;
    try {
      await flush();
      const observation = result ? observations() : undefined;
      await trackWork(ongrade(position, draft.assisted && grade > 3 ? 3 : grade, observation));
    } catch {
      saveFailed = true;
    } finally {
      advancing = false;
    }
  }

  async function pause() {
    if (advancing) return;
    try {
      await flush();
      onpause();
    } catch { saveFailed = true; }
  }

  async function reveal() {
    draft.revealed = true;
    changed();
    await tick();
    boundary?.focus({ preventScroll: true });
  }

  function advanceCue() {
    draft.stage++;
    cue = undefined;
    changed();
  }

  function showCue(value: 'initials' | 'text') {
    cue = cue === value ? undefined : value;
    if (cue && typing && !draft.checked) { draft.assisted = true; changed(); }
  }

  function restartAnswer() {
    draft.typed = '';
    draft.checked = false;
    cue = undefined;
    changed();
  }

  async function continueResult() {
    if (!result) return;
    if (anotherStage) {
      advanceCue();
      restartAnswer();
      draft.assisted = false;
      await tick();
      boundary?.focus({ preventScroll: true });
      return;
    }
    await next(suggestedGrade(result));
  }

  function observations(): RecallObservation | undefined {
    if (!result || !plan || mode === 'reference' || mode === 'blanks') return;
    if (focusStage) return { score: result.score, phrases: [{ index: part, matched: result.correct }] };
    const answer = arrange ? draft.arrangement.map((id) => plan?.pieces.find((piece) => piece.id === id)?.text ?? '').join('') : draft.typed;
    return recallObservation(answer, phrases, scriptureLang, session.strictness, result.score);
  }

  async function listen() {
    if (!recording) return;
    const { audioPlayer } = await import('../audio/engine.svelte');
    void audioPlayer.load(recording, [], true);
  }

  function put(id: number, selected: boolean) {
    draft.arrangement = selected ? draft.arrangement.filter((piece) => piece !== id) : [...draft.arrangement, id];
    changed();
  }

  async function check() {
    if (!answerReady || draft.checked) return;
    draft.checked = true;
    changed();
    await tick();
    submitButton?.focus({ preventScroll: true });
  }

  function keydown(event: KeyboardEvent) {
    if (loading || failed || advancing || event.repeat || event.defaultPrevented || event.isComposing) return;
    if (!(event.target instanceof Node) || !boundary?.contains(event.target)) return;
    const input = event.target instanceof HTMLElement && event.target.closest('input, textarea, select, button');
    if (mode === 'flashcard' && draft.revealed && !input && '1234'.includes(event.key) && event.key.length === 1) {
      event.preventDefault();
      const grades = [1, 3, 4, 5] as const;
      void next(grades[Number(event.key) - 1]);
      return;
    }
    if (event.key !== 'Enter') return;
    if (input && !(event.ctrlKey || event.metaKey)) return;
    if (mode === 'flashcard' && !draft.revealed) {
      event.preventDefault();
      reveal();
    } else if (result) {
      event.preventDefault();
      void continueResult();
    } else if (answerReady) {
      event.preventDefault();
      void check();
    }
  }

  const grades = [{ value: 1, label: 'again' }, { value: 3, label: 'hard' }, { value: 4, label: 'good' }, { value: 5, label: 'easy' }] as const;
</script>

<svelte:window onkeydown={keydown} />
<section class="memory-question" tabindex="-1" bind:this={boundary}>
  <header class="memory-question-bar">
    <div>
      <p class="overline muted">{session.kind === 'guided' ? t.daily : t.practice}</p>
      <h1>{mode === 'hints' && scriptureLang !== 'en' ? t.characterHints : t[mode]}</h1>
    </div>
    <button class="button outline" type="button" disabled={advancing} onclick={pause}><Pause size={16} aria-hidden="true" />{t.pause}</button>
  </header>
  <div class="memory-session-progress">
    <progress value={session.index} max={session.queue.length} aria-label={status}></progress><span>{status}</span>
  </div>

  {#if loading}<p class="muted" role="status">{t.loading}</p>
  {:else if failed}
    <p role="alert" class="status error">{t.passageError}</p>
    <button class="button outline" type="button" onclick={load}>{t.retry}</button>
  {:else if plan}
    <div class="memory-prompt">
      <div class="memory-prompt-meta">
        {#if mode !== 'reference' || result}<h2>{ref}</h2>{/if}
        <span>{translationLabels[translation]}</span>
        {#if session.kind === 'guided'}<span>· {t[question.difficulty]}</span>{/if}
      </div>
      <p>{readingStage ? instructions : accumulating ? t.recallSoFar : targeted ? (focusStage ? t.targetPrompt : t.recallWhole)
        : mode === 'study' || mode === 'progressive' && draft.stage >= 4 ? t.recallPrompt : instructions}</p>
      {#if (accumulating || focusStage) && phrases.length > 1}
        {#if focusStage && session.kind === 'practice' && question.focus === undefined}
          <div class="memory-phrase-control" role="group" aria-label={t.targeted}>
            <span>{t.targeted}</span>
            <div class="number-stepper">
              <button class="button plain" type="button" aria-label={t.previousPhrase} disabled={draft.checked || part <= 0}
                onclick={() => selectPhrase(part - 1)}><Minus size={15} aria-hidden="true" /></button>
              <output>{partLabel}</output>
              <button class="button plain" type="button" aria-label={t.chooseNextPhrase} disabled={draft.checked || part >= phrases.length - 1}
                onclick={() => selectPhrase(part + 1)}><Plus size={15} aria-hidden="true" /></button>
            </div>
          </div>
        {:else}<p class="muted memory-part">{partLabel}</p>{/if}
      {/if}

      {#if mode === 'flashcard'}
        {#if draft.revealed}
          <blockquote class="memory-scripture" lang={scriptureLang} data-testid="expected-answer">{text}</blockquote>
          <div class="memory-grade-grid">
            {#each grades as grade, index (grade.value)}
              <button class="button" class:primary={grade.value === 4} class:outline={grade.value !== 4}
                type="button" disabled={advancing} aria-keyshortcuts={String(index + 1)} onclick={() => next(grade.value)}>
                {t[grade.label]} <kbd>{index + 1}</kbd>
              </button>
            {/each}
          </div>
        {:else}
          <button class="button primary" type="button" onclick={reveal}><Eye size={17} aria-hidden="true" />{t.reveal}</button>
        {/if}
      {:else if readingStage}
        <blockquote class="memory-scripture" lang={scriptureLang}>{accumulating ? phrases[part]?.trim() : text}</blockquote>
        <button class="button primary" type="button" onclick={advanceCue}>{t.hideText}<ArrowRight size={17} aria-hidden="true" /></button>
      {:else}
        <form onsubmit={(event) => { event.preventDefault(); if (result) void continueResult(); else void check(); }}>
          {#if mode === 'blanks'}
            <div class="memory-scripture memory-cloze" lang={scriptureLang}>
              {#each plan.units as unit, id}
                {#if plan.blankIds.includes(id)}
                  <input class="memory-blank" class:han-blank={scriptureLang !== 'en'} size={scriptureLang === 'en' ? Math.min(16, Math.max(5, unit.text.length)) : 2}
                    aria-label={t.blank + ' ' + (plan.blankIds.indexOf(id) + 1)} maxlength="80" autocomplete="off" spellcheck="false"
                    autocapitalize="off" disabled={draft.checked || advancing} bind:value={draft.blanks[id]} oninput={changed} />
                {:else}{unit.text}{/if}
              {/each}
            </div>
          {:else if arrange}
            <div class="memory-arrangement">
              <p>{t.selected}</p>
              <div class="memory-piece-list" lang={scriptureLang} data-testid="arranged-pieces">
                {#each draft.arrangement as id (id)}
                  <button class="button outline" type="button" disabled={draft.checked || advancing} data-piece={id}
                    onclick={() => put(id, true)}>{plan.pieces.find((part) => part.id === id)?.text.trim()}</button>
                {/each}
              </div>
            </div>
            <div>
              <p>{t.available}</p>
              <div class="memory-piece-list" lang={scriptureLang} data-testid="available-pieces">
                {#each plan.pieces.filter((part) => !draft.arrangement.includes(part.id)) as part (part.id)}
                  <button class="button outline" type="button" disabled={draft.checked || advancing} data-piece={part.id}
                    onclick={() => put(part.id, false)}>{part.text.trim()}</button>
                {/each}
              </div>
            </div>
          {:else if mode === 'progressive' && draft.stage < 4}
            <blockquote class="memory-scripture" lang={scriptureLang} data-testid="removal-passage">
              {#if cue === 'text'}{text}
              {:else if maskScope === 'phrases' && phrases.length > 1}
                {#each phrases as phrase, index}{#if index % 2 === 1 && draft.stage >= 1 || draft.stage >= 2 && index !== 0 || draft.stage >= 3}
                  <span class="memory-masked" aria-hidden="true">________ </span>{:else}{phrase}{/if}{/each}
              {:else}
                {#each plan.units as unit, id}
                  {#if hidden.has(id)}<span class="memory-masked" aria-hidden="true">{scriptureLang === 'en' ? '____' : '□'}</span>{:else}{unit.text}{/if}
                {/each}
              {/if}
            </blockquote>
            <div class="inline-actions">
              <button class="button primary" type="button" onclick={advanceCue}>{draft.stage < 3 ? t.hideMore : t.recallNow}<ArrowRight size={17} aria-hidden="true" /></button>
              {#if draft.stage > 0}<button class="button plain" type="button" aria-pressed={cue === 'text'} onclick={() => showCue('text')}>{cue === 'text' ? t.hideText : t.reveal}</button>{/if}
            </div>
            {#if phrases.length > 1}
              <Segmented label={t.concealAmount} value={maskScope}
                options={[{ id: 'words', label: t.maskWords }, { id: 'phrases', label: t.maskPhrases }]}
                onchange={(value) => { maskScope = value; }} />
            {/if}
          {:else}
            {#if mode === 'hints'}
              <blockquote class="memory-scripture memory-cues" lang={scriptureLang} data-testid="hint-passage">
                {#each plan.hints as unit}{unit.text}{/each}
              </blockquote>
            {:else if mode === 'reference'}
              <blockquote class="memory-scripture" lang={scriptureLang}>{text}</blockquote>
            {:else if focusStage && phrases.length > 1}
              <p class="memory-scripture" lang={scriptureLang}>{phrases[part - 1] ?? ''}<span aria-hidden="true"> ________ </span>{phrases[part + 1] ?? ''}</p>
            {/if}
            <label class="field memory-answer">
              <span>{mode === 'reference' ? t.referenceInput : t.answer}</span>
              {#if mode === 'reference'}
                <input autocomplete="off" maxlength="120" spellcheck="false" bind:value={draft.typed}
                  oninput={changed} disabled={draft.checked || advancing} />
              {:else}
                <textarea rows="4" maxlength="24000" lang={scriptureLang} spellcheck="false" autocapitalize="off"
                  bind:value={draft.typed} oninput={changed} oncompositionstart={() => { composing = true; }}
                  oncompositionend={() => { composing = false; }} disabled={draft.checked || advancing}></textarea>
              {/if}
            </label>
            {#if typing && !result}
              <details class="memory-options">
                <summary>{t.hintChoices}</summary>
                <div class="inline-actions">
                  <button class="button plain" type="button" aria-pressed={cue === 'initials'} onclick={() => showCue('initials')}>{cue === 'initials' ? t.hideHint : t.peek}</button>
                  <button class="button plain" type="button" aria-pressed={cue === 'text'} onclick={() => showCue('text')}>{cue === 'text' ? t.hideText : t.reveal}</button>
                  <label class="toggle"><input type="checkbox" bind:checked={liveChecks} /> {t.liveCorrection}</label>
                </div>
              </details>
              {#if cue}<p class="memory-scripture memory-cues" lang={scriptureLang}>{hint}</p>{/if}
              {#if liveChecks && draft.typed.trim() && !composing}<p class="muted" aria-live="polite">{liveMatch ? t.liveMatch : t.liveMismatch}</p>{/if}
            {/if}
          {/if}

          {#if result}
            <div class="memory-feedback" class:affirmation={result.correct} role="status">
              <h3>{result.correct ? t.correct : result.score >= .65 ? t.closeAnswer : t.tryCompare}</h3>
              <p class="muted">{mode === 'reference' ? t.expectedRef : t.expected}</p>
              <blockquote class="memory-scripture" lang={mode === 'reference' ? language : scriptureLang}
                data-testid="expected-answer">{mode === 'reference' ? ref : expected.trim()}</blockquote>
              {#if result.reference && !result.correct}
                <p class="muted">{t.referenceBook} · {result.reference.book ? t.correct : t.referenceNeedsReview}
                  / {t.referenceChapter} · {result.reference.chapter ? t.correct : t.referenceNeedsReview}
                  / {t.referenceRange} · {result.reference.range ? t.correct : t.referenceNeedsReview}</p>
              {/if}
              {#if result.missing.length && mode !== 'reference'}
                <p>{t.missing} <mark>{result.missing.join(scriptureLang === 'en' ? ' · ' : '')}</mark></p>
              {/if}
              {#if result.extra.length}
                <p>{t.extra} <mark>{result.extra.join(scriptureLang === 'en' ? ' · ' : '')}</mark></p>
              {/if}
            </div>
            <div class="inline-actions">
              <button class="button primary" type="submit" bind:this={submitButton} disabled={advancing}>{anotherStage ? accumulating ? t.nextPhrase : t.recallWhole : t.next}<ArrowRight size={17} aria-hidden="true" /></button>
              {#if mode === 'study' || (accumulating || focusStage || mode === 'progressive') && !result.correct}
                <button class="button outline" type="button" disabled={advancing} onclick={() => {
                  if (mode === 'study' || accumulating) draft.stage--;
                  if (mode === 'progressive') draft.stage = result!.score >= .65 ? 2 : 1;
                  restartAnswer();
                }}>{t.repeatRecall}</button>
              {/if}
            </div>
          {:else if mode !== 'progressive' || draft.stage >= 4}
            <button class="button primary" type="submit" disabled={!answerReady || advancing}>{t.check}<ArrowRight size={17} aria-hidden="true" /></button>
          {/if}
        </form>
      {/if}
      {#if recording}
        <details class="memory-options">
          <summary>{t.listenChapter}</summary>
          <p class="muted">{t.audioHelp}</p>
          <button class="button outline" type="button" onclick={listen}>{t.listenChapter}</button>
        </details>
      {/if}
    </div>
  {/if}
  {#if saveFailed}<p class="status error" role="alert">{t.saveError}</p>{/if}
</section>
