<script lang="ts">
  import { ArrowRight, Play } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import { resolvePassage } from '../bible/passages';
  import { editionLanguage, formatPassage, parseReference } from '../bible/reference';
  import { translationLabels } from '../lib/i18n';
  import { translations, type Language, type Translation } from '../lib/profile';
  import { presetCards, presetCollections } from '../memory/collections';
  import type { MemoryCopy } from '../memory/copy';
  import Segmented from './Segmented.svelte';
  import { difficulties, exercises, makeCard, strictnessLevels, type Difficulty, type Exercise, type MemoryCard, type MemoryState, type Question, type Strictness } from '../memory/model';

  let { data, t, language, primary, defaultStrictness, initialCard, initialFocus, suspended, onstart, onresume }: {
    data: MemoryState; t: MemoryCopy; language: Language; primary: Translation; defaultStrictness: Strictness;
    initialCard?: MemoryCard; initialFocus?: number; suspended: boolean; onstart: (questions: Question[], strictness: Strictness) => Promise<void>; onresume: () => void;
  } = $props();
  const techniqueName = $props.id();
  const practiceKey = 'stillbrook:practice-preferences';
  const primaryTechniques = ['study', 'cumulative', 'blanks'] as const;
  const primaryDescriptions = { study: 'studyDescription', cumulative: 'cumulativeDescription', blanks: 'blanksDescription' } as const;
  const techniqueGroups = [
    { label: 'techniqueStudy', items: ['flashcard', 'progressive', 'hints', 'targeted'] },
    { label: 'techniqueRecall', items: ['recall', 'reference'] },
    { label: 'techniqueOrder', items: ['scramble', 'sequence'] },
  ] as const;

  function techniqueLabel(value: Exercise) {
    return value === 'hints' && editionLanguage[translation] !== 'en' ? t.characterHints : t[value];
  }

  const selectedCard = untrack(() => initialCard);
  const original = untrack(() => selectedCard ? formatPassage(selectedCard.passage, language) : '');
  let showSetup = $state(untrack(() => !suspended || !!selectedCard));
  let source = $state<'reference' | 'collection'>('reference');
  let translation = $state(untrack(() => selectedCard?.translation ?? primary));
  let reference = $state(original);
  let collectionId = $state('');
  let picked = $state('');
  const focused = untrack(() => initialFocus);
  function readPracticeDefaults() {
    try {
      const saved = JSON.parse(localStorage.getItem(practiceKey) ?? 'null');
      return {
        exercise: exercises.find((item) => item === saved?.exercise) ?? 'study',
        difficulty: difficulties.find((item) => item === saved?.difficulty) ?? 'steady',
      };
    } catch { return { exercise: 'study', difficulty: 'steady' } as const; }
  }

  const defaults = readPracticeDefaults();
  let exercise = $state<Exercise>(focused === undefined ? defaults.exercise : 'targeted');
  let difficulty = $state<Difficulty>(defaults.difficulty);
  let strictness = $state(untrack(() => defaultStrictness));
  let advancedHelp = $derived(({
    flashcard: t.flashPrompt, progressive: t.progressivePrompt, hints: editionLanguage[translation] === 'en' ? t.hintsEnglish : t.hintsChinese,
    targeted: t.targetPrompt, recall: t.recallPrompt, reference: t.referencePrompt, scramble: t.scramblePrompt, sequence: t.scramblePrompt,
    study: '', cumulative: '', blanks: '',
  })[exercise]);
  let working = $state(false);
  let error = $state<'invalidPassage' | 'noText' | 'saveError' | null>(null);
  let personal = $derived(Object.values(data.collections).sort((a, b) => a.name.localeCompare(b.name, language)));
  let preset = $derived(presetCollections.some((item) => item.id === collectionId));
  let candidates = $derived(preset ? presetCards(collectionId, translation, new Date())
    : collectionId ? (data.collections[collectionId]?.cards ?? []).flatMap((id) => data.cards[id] ? [data.cards[id]] : [])
    : Object.values(data.cards));

  async function start(event: SubmitEvent) {
    event.preventDefault();
    if (working) return;
    working = true;
    error = null;
    try {
      let cards: MemoryCard[];
      if (source === 'reference') {
        const passage = selectedCard && reference === original && selectedCard.translation === translation
          ? selectedCard.passage : parseReference(reference, translation);
        if (!passage) { error = 'invalidPassage'; return; }
        const text = await resolvePassage(passage, translation, language);
        if (!text.text) { error = 'noText'; return; }
        cards = [makeCard(passage, translation, new Date())];
      } else {
        cards = picked ? candidates.filter((card) => card.id === picked) : [...candidates];
      }
      if (cards.length) {
        await onstart(cards.map((card) => ({ card, exercise, difficulty, ...(exercise === 'targeted' && card.id === selectedCard?.id ? { focus: focused } : {}) })), strictness);
        try {
          localStorage.setItem(practiceKey, JSON.stringify({ exercise: focused === undefined ? exercise : defaults.exercise, difficulty }));
        } catch { /* The session is saved independently of device preferences. */ }
      }
    } catch (reason) {
      console.error('Stillbrook free practice', reason);
      error = 'saveError';
    } finally { working = false; }
  }
</script>

<section class="memory-practice-card">
  <header>
    <h2>{t.practice}</h2>
    <p class="muted">{t.practiceHelp}</p>
  </header>
  {#if suspended}
    <div class="inline-actions">
      <button class="button primary" type="button" onclick={onresume}><Play size={16} aria-hidden="true" />{t.resumePractice}</button>
      {#if !showSetup}<button class="button plain" type="button" onclick={() => { showSetup = true; }}>{t.replacePractice}</button>{/if}
    </div>
  {/if}
  {#if showSetup}
    <form class="memory-fields" onsubmit={start}>
      <Segmented label={t.source} value={source}
        options={[{ id: 'reference', label: t.fromReference }, { id: 'collection', label: t.fromCollection }]}
        onchange={(value) => { source = value; }} />
      <div class="memory-form-grid">
        {#if source === 'collection'}
          <label class="field"><span>{t.collection}</span>
            <select bind:value={collectionId} onchange={() => { picked = ''; }}>
              <option value="">{t.all}</option>
              {#if personal.length}<optgroup label={t.personal}>{#each personal as group (group.id)}<option value={group.id}>{group.name}</option>{/each}</optgroup>{/if}
              <optgroup label={t.presets}>{#each presetCollections as group (group.id)}<option value={group.id}>{group.title[language]}</option>{/each}</optgroup>
            </select>
          </label>
        {:else}
          <label class="field"><span>{t.referenceInput}</span>
            <input maxlength="120" required bind:value={reference} placeholder="John 3:16–17" />
          </label>
        {/if}
        {#if source === 'reference' || preset}
          <label class="field"><span>{t.translation}</span>
            <select bind:value={translation} onchange={() => { picked = ''; }}>
              {#each translations as item}<option value={item}>{translationLabels[item]}</option>{/each}
            </select>
          </label>
        {/if}
        {#if source === 'collection'}
          <label class="field"><span>{t.item}</span>
            <select bind:value={picked} disabled={!candidates.length}><option value="">{t.wholeCollection}</option>
              {#each candidates as card (card.id)}
                <option value={card.id}>{formatPassage(card.passage, language)} · {card.translation.toUpperCase()}</option>
              {/each}
            </select>
          </label>
        {/if}
      </div>
        <fieldset class="flat-fieldset technique-picker">
          <legend>{t.exercise}</legend>
          <div class="technique-grid">
            {#each primaryTechniques as value (value)}
              <label class="memory-technique" data-exercise={value}>
                <input class="sr-only" type="radio" name={techniqueName} bind:group={exercise} {value} />
                <strong>{t[value]}</strong><span>{t[primaryDescriptions[value]]}</span>
              </label>
            {/each}
          </div>
          <details class="memory-options technique-options" open={focused !== undefined}>
            <summary>{t.recallTechniques}{#if !primaryTechniques.some((item) => item === exercise)}<span> · {techniqueLabel(exercise)}</span>{/if}</summary>
            {#each techniqueGroups as group (group.label)}
              <h3>{t[group.label]}</h3>
              <div class="technique-grid secondary-techniques">
                {#each group.items as value (value)}
                  <label class="memory-technique" data-exercise={value}>
                    <input class="sr-only" type="radio" name={techniqueName} bind:group={exercise} {value} />
                    <strong>{techniqueLabel(value)}</strong>
                  </label>
                {/each}
              </div>
            {/each}
            {#if advancedHelp}<p class="field-help" aria-live="polite">{advancedHelp}</p>{/if}
          </details>
        </fieldset>
        <details class="memory-options practice-options">
          <summary>{t.practiceOptions}</summary>
          <div class="memory-form-grid">
            <Segmented label={t.difficulty} value={difficulty} options={difficulties.map((id) => ({ id, label: t[id] }))} onchange={(value) => { difficulty = value; }} />
            <Segmented label={t.strictness} value={strictness} options={strictnessLevels.map((id) => ({ id, label: t[id] }))} onchange={(value) => { strictness = value; }} />
          </div>
        </details>
      {#if source === 'collection' && !candidates.length}<p class="muted">{t.noCards}</p>{/if}
      {#if error}<p role="alert" class="status error">{t[error]}</p>{/if}
      <button class="button primary" type="submit" disabled={working || (source === 'collection' && !candidates.length)}>
        {working ? t.working : t.startPractice}<ArrowRight size={17} aria-hidden="true" />
      </button>
    </form>
  {/if}
</section>
