<script lang="ts">
  import { BookOpen, Bookmark, Check, Copy, Ellipsis, Minus, Plus, StickyNote, X } from '@lucide/svelte';
  import { loadCrossReferences, type CrossReferenceIndex } from '../bible/corpus';
  import type { BibleCopy } from '../bible/copy';
  import { creatorCopy } from '../creator/copy';
  import { onMount, untrack } from 'svelte';
  import { watchRestartDraft } from '../data/restart-work';
  import { creatorLink } from '../creator/model';
  import { chapterKey, formatPassage, fromKey, isRef, maxVerse, passageKey, verseKey, type Passage } from '../bible/reference';
  import { highlightColors, type Annotation, type AnnotationEdit } from '../bible/records';
  import { memoryCopy } from '../memory/copy';
  import type { Language, Translation } from '../lib/profile';

  let { passage, annotation, hasHighlight, language, edition, bilingual, t, busy, onclose, onrange, onupdate, onopen, oncopy }: {
    passage: Passage; annotation: Annotation | undefined; hasHighlight: boolean; language: Language; edition: Translation; bilingual: boolean; t: BibleCopy; busy: boolean;
    onclose: () => void; onrange: (passage: Passage) => void;
    onupdate: (change: AnnotationEdit) => Promise<'saved' | 'conflict' | 'error'>;
    onopen: (passage: Passage) => void; oncopy: (style?: 'numbered' | 'both') => void;
  } = $props();

  let entered = $state('');
  let noteBase = $state('');
  let noteConflict = $state(false);
  let section = $state<'note' | 'range' | 'more'>();
  onMount(() => watchRestartDraft(() => entered !== noteBase));
  let maximum = $derived(maxVerse(passage.first.book, passage.first.chapter));

  function toggle(target: typeof section) {
    if (target === 'note' && section !== target && entered === noteBase && !noteConflict) useSavedNote();
    section = section === target ? undefined : target;
  }
  function range(end: number) {
    if (!Number.isInteger(end) || end < passage.first.verse || end > maximum) return;
    onrange({ first: passage.first, last: { ...passage.last, verse: end } });
  }
  let m = $derived(memoryCopy(language));
  let addingMemory = $state(false);
  let memoryResult = $state<'addedReader' | 'duplicateReader' | 'noText' | 'saveError' | null>(null);
  let target = $derived(edition + ':' + passageKey(passage));

  async function addMemory() {
    if (addingMemory) return;
    const selected = target;
    const reference = passage;
    const translation = edition;
    addingMemory = true;
    memoryResult = null;
    try {
      const { addPassageToMemory } = await import('../memory/library');
      const result = await addPassageToMemory(reference, translation, language);
      if (selected === target) memoryResult = result;
    } catch (error) {
      console.error('Stillbrook add passage to memory', error);
      if (selected === target) memoryResult = 'saveError';
    } finally { addingMemory = false; }
  }

  $effect(() => { if (target) memoryResult = null; });

  let savedNote = $derived(annotation?.note ?? '');
  let selectedKey = $derived(annotation?.storageKey ?? passageKey(passage));
  let links = $state.raw<CrossReferenceIndex>();
  let showLinks = $state(false);
  let showAll = $state(false);
  let loading = $state(false);
  let failed = $state(false);
  let results = $derived((links?.[verseKey(passage.first)] ?? []).map(([a, b = a]) => ({
    first: fromKey(a), last: fromKey(b),
  })).filter((item) => isRef(item.first) && isRef(item.last)));
  $effect(() => {
    if (selectedKey) untrack(useSavedNote);
  });

  function useSavedNote() {
    noteBase = entered = savedNote;
    noteConflict = false;
  }

  async function saveNote(event: SubmitEvent) {
    event.preventDefault();
    const key = selectedKey;
    const submitted = entered;
    const note = submitted.trim() ? submitted : '';
    const result = await onupdate({ note, expectedNote: noteConflict ? savedNote : noteBase });
    if (key !== selectedKey) return;
    if (result === 'saved') {
      noteBase = note;
      if (entered === submitted) entered = note;
      noteConflict = false;
    }
    if (result === 'conflict') noteConflict = true;
  }

  async function toggleLinks() {
    showLinks = !showLinks;
    if (!showLinks || links || loading) return;
    loading = true;
    failed = false;
    try { links = await loadCrossReferences(); }
    catch { failed = true; }
    finally { loading = false; }
  }
</script>

<aside class="scripture-study" class:expanded={!!section} aria-label={t.study}>
  <header class="study-heading">
    <h2 tabindex="-1">{formatPassage(passage, language)}</h2>
    <button type="button" class="button plain icon-button" aria-label={t.close} title={t.close} onclick={onclose}><X size={18} aria-hidden="true" /></button>
  </header>

  <fieldset class="flat-fieldset study-palette" disabled={busy}>
    <legend class="sr-only">{t.highlight}</legend>
    <div class="highlight-options">
      {#each highlightColors as color}
        <button type="button" class="highlight-color" data-highlight={color} aria-label={t[color]} title={t[color]}
          aria-pressed={annotation?.color === color} onclick={() => onupdate({ color })}>
          {#if annotation?.color === color}<Check size={15} aria-hidden="true" />{/if}
        </button>
      {/each}
      {#if hasHighlight}<button type="button" class="button plain highlight-clear" onclick={() => onupdate({ color: null })}>{t.clearHighlight}</button>{/if}
    </div>
  </fieldset>

  <div class="study-actions">
    <button type="button" class="button plain icon-button" aria-label={annotation?.bookmarked ? t.unbookmark : t.bookmark}
      title={annotation?.bookmarked ? t.unbookmark : t.bookmark} disabled={busy} aria-pressed={!!annotation?.bookmarked}
      onclick={() => onupdate({ bookmarked: !annotation?.bookmarked })}><Bookmark size={17} class="state-icon" aria-hidden="true" /></button>
    <button type="button" class="button plain icon-button" aria-label={savedNote ? t.editNote : t.note}
      title={savedNote ? t.editNote : t.note} aria-expanded={section === 'note'} onclick={() => toggle('note')}>
      <StickyNote size={17} class={savedNote.trim() ? 'note-present' : undefined} aria-hidden="true" />
    </button>
    <button type="button" class="button plain icon-button" aria-label={t.copy} title={t.copy}
      onclick={() => oncopy()}><Copy size={17} aria-hidden="true" /></button>
    {#if chapterKey(passage.first) === chapterKey(passage.last)}
      <button type="button" class="button plain study-range-trigger" aria-expanded={section === 'range'}
        onclick={() => toggle('range')}>{t.chooseRange}</button>
    {/if}
    <button type="button" class="button plain icon-button study-more" aria-label={t.moreStudy} title={t.moreStudy}
      aria-expanded={section === 'more'} onclick={() => toggle('more')}><Ellipsis size={20} aria-hidden="true" /></button>
  </div>

  {#if section === 'range'}
    <div class="study-content">
      <div class="number-stepper" role="group" aria-label={t.endVerse}>
        <button class="button plain" type="button" aria-label={t.endEarlier} disabled={passage.last.verse <= passage.first.verse} onclick={() => range(passage.last.verse - 1)}><Minus size={15} aria-hidden="true" /></button>
        <input aria-label={t.endVerse} type="number" min={passage.first.verse} max={maximum} value={passage.last.verse}
          onchange={(event) => {
            const value = event.currentTarget.valueAsNumber;
            if (Number.isInteger(value) && value >= passage.first.verse && value <= maximum) range(value);
            else event.currentTarget.value = String(passage.last.verse);
          }} />
        <button class="button plain" type="button" aria-label={t.endLater} disabled={passage.last.verse >= maximum} onclick={() => range(passage.last.verse + 1)}><Plus size={15} aria-hidden="true" /></button>
      </div>
    </div>
  {:else if section === 'note'}
    <form class="study-content" onsubmit={saveNote}>
      <label class="field"><span>{t.note}</span><textarea rows="3" maxlength="12000" bind:value={entered}></textarea></label>
      {#if noteConflict}
        <p class="status error" role="alert">{t.noteConflict}</p>
        <p class="muted" style="white-space: pre-wrap; overflow-wrap: anywhere;">{savedNote || t.noteWasRemoved}</p>
        <button type="button" class="button outline" onclick={useSavedNote}>{t.useSavedNote}</button>
      {/if}
      <button type="submit" class="button primary" disabled={busy || (!noteConflict && noteBase === entered)}>{noteConflict ? t.saveEditedNote : t.saveNote}</button>
    </form>
  {:else if section === 'more'}
    <div class="study-content study-menu">
      <button type="button" class="button plain" disabled={addingMemory} onclick={addMemory}>
        <BookOpen size={16} aria-hidden="true" />{m.addReader}<span class="muted">· {edition.toUpperCase()}</span>
      </button>
      {#if memoryResult}<p class="field-help" role={memoryResult === 'saveError' ? 'alert' : 'status'}>{m[memoryResult]}</p>{/if}
      <a class="button plain" href={creatorLink(passage, edition)}>{creatorCopy(language).open}</a>
      <button type="button" class="button plain" onclick={() => oncopy('numbered')}>{t.copyNumbered}</button>
      {#if bilingual}<button type="button" class="button plain" onclick={() => oncopy('both')}>{t.copyBoth}</button>{/if}
      <button type="button" class="button plain" aria-expanded={showLinks} onclick={toggleLinks}>{t.links}</button>
      {#if showLinks}
        {#if failed}<p role="alert">{t.failed}</p>
        {:else if loading}<p aria-busy="true">…</p>
        {:else if !results.length}<p>{t.noLinks}</p>
        {:else}
          <ul class="reference-results">
            {#each results.slice(0, showAll ? undefined : 12) as item}
              <li><button type="button" class="text-button" onclick={() => onopen(item)}>{formatPassage(item, language)}</button></li>
            {/each}
          </ul>
          {#if !showAll && results.length > 12}
            <button type="button" class="text-button" onclick={() => { showAll = true; }}>{t.allLinks}</button>
          {/if}
        {/if}
      {/if}
    </div>
  {/if}
</aside>
