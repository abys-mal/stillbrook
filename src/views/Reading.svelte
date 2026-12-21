<script lang="ts">
  import { trackWork } from '../data/restart-work';
  import { creatorCopy } from '../creator/copy';
  import { creatorLink } from '../creator/model';
  import { Headphones } from '@lucide/svelte';
  import { audioEdition, bibleRecording, editionTitle } from '../audio/catalog';
  import { audioCopy } from '../audio/copy';
  import { audioPlayer } from '../audio/engine.svelte';
  import { activityRecorded } from '../platform/progress';
  import { ArrowLeft, ArrowRight, Bookmark, Check, ChevronDown, Highlighter, History, Play, Search, SlidersHorizontal, X } from '@lucide/svelte';
  import { onMount, tick, untrack } from 'svelte';
  import BibleSearch from '../components/BibleSearch.svelte';
  import ReaderNavigator from '../components/ReaderNavigator.svelte';
  import Segmented from '../components/Segmented.svelte';
  import ReaderAppearance from '../components/ReaderAppearance.svelte';
  import ReaderPreferences from '../components/ReaderPreferences.svelte';
  import ScriptureStudy from '../components/ScriptureStudy.svelte';
  import ScriptureVerse from '../components/ScriptureVerse.svelte';
  import { fold } from '../bible/search';
  import { copyScripture, parseReaderLink } from '../bible/interaction';
  import { bibleCopy } from '../bible/copy';
  import { alignVerses, chapterVerses, loadEdition, type Verse } from '../bible/corpus';
  import {
    adjacentChapter, bookMeta, chapterKey, compareRef, formatPassage, formatRef,
    initialPosition, isRef, maxVerse, parseReference, type Passage, type Ref,
  } from '../bible/reference';
  import {
    annotationKey, annotationsFrom, historyFrom, historyKey, localDay, manualKey,
    highlightColors, progressFrom, qualificationKey, ReadingSession, type Annotation, type AnnotationEdit, type ReadingQualification,
  } from '../bible/records';
  import { createBibleRepository, updateAnnotations, type BibleRecords, type BibleRepository } from '../platform/bible';
  import { translationLabels, type Copy } from '../lib/i18n';
  import { normalizeSettings, type Settings, type Translation } from '../lib/profile';
  import './reading.css';

  let { copy, settings, saving, onpreferences }: {
    copy: Copy; settings: Settings; saving: boolean; onpreferences: (value: Settings) => void;
  } = $props();
  let t = $derived(bibleCopy(settings.language));
  let editing = $state(normalizeSettings({}));
  let position = $state<Ref>(initialPosition);
  let selection = $state<Passage | null>(null);
  let selectedSavedKey = $state<string>();
  let selectionEdition = $state<Translation>();
  let selectionAnchor: { first: Ref; last: Ref } | undefined;
  let annotationButton = $state<HTMLButtonElement>();
  let selectionLauncher: HTMLButtonElement | undefined;
  let showHint = $state(false);
  let filterKind = $state<'allAnnotations' | 'highlights' | 'bookmarks' | 'notes'>('allAnnotations');
  let filterText = $state('');
  const hintKey = 'stillbrook:verse-actions-seen';
  let topVerse = $state(1);
  let records = $state.raw<BibleRecords>({});
  let repository: BibleRepository | undefined;
  let ready = $state(false);
  let loading = $state(true);
  let initialError = $state(false);
  let chapterError = $state(false);
  let loaded = $state.raw<{ edition: Translation; verses: Verse[] }[]>([]);
  let loadCounter = $state(0);
  type ReaderPanel = 'navigate' | 'search' | 'history' | 'saved' | 'appearance';
  let panel = $state<ReaderPanel | null>(null);
  let readerBar = $state<HTMLElement>();
  let navigationButton = $state<HTMLButtonElement>();
  let searchButton = $state<HTMLButtonElement>();
  let optionsButton = $state<HTMLButtonElement>();
  let notice = $state<'saveFailed' | 'copied' | 'copyFailed' | 'changesSaved' | null>(null);
  let refInput = $state('');
  let searchTerm = $state('');
  let invalidRef = $state(false);
  let changing = $state(false);
  let readList = $state<HTMLOListElement>();
  let writes = Promise.resolve();
  let generation = 0;
  let jump = true;
  let loadKey = '';
  let session: ReadingSession | undefined;
  let sessionChapter = '';
  let exit = false;
  let trackScroll = false;
  let scrollIntent = 0;
  let focusRequest = 0;
  let searchReturn = 0;

  let editionIds = $derived(settings.readingMode === 'single' || !settings.secondary
    ? [settings.primary] : [settings.primary, settings.secondary]);
  let groups = $derived(alignVerses(loaded.map(({ verses }) => verses), maxVerse(position.book, position.chapter)));
  let annotations = $derived(annotationsFrom(records));
  let savedAnnotations = $derived(annotations.filter((item) =>
    (filterKind === 'allAnnotations' || filterKind === 'highlights' && !!item.color || filterKind === 'bookmarks' && item.bookmarked ||
      filterKind === 'notes' && !!item.note.trim()) &&
    fold([formatPassage(item, settings.language), formatPassage(item, 'en'), formatPassage(item, 'zh-Hans'), item.note].join(' ')).includes(fold(filterText.trim()))));
  let hasHighlight = $derived(!!selection && annotations.some((item) => item.color &&
    compareRef(item.first, selection!.last) <= 0 && compareRef(item.last, selection!.first) >= 0));
  let chapterAnnotations = $derived(annotations.filter((item) =>
    compareRef(item.last, { ...position, verse: 1 }) >= 0 &&
    compareRef(item.first, { ...position, verse: maxVerse(position.book, position.chapter) }) <= 0));
  let currentAnnotation = $derived(selection
    ? annotations.find((item) => (item.storageKey ?? annotationKey(item)) === (selectedSavedKey ?? annotationKey(selection!))) : undefined);
  let listenCopy = $derived(audioCopy(settings.language));
  let chapterRecordings = $derived([...new Set(editionIds.map(audioEdition))].flatMap((edition) => {
    const track = edition && bibleRecording(edition, position);
    return track && edition ? [{ track, edition }] : [];
  }));
  let chapterTitle = $derived(formatRef(position, settings.language, false));
  let optionsOpen = $derived(panel === 'appearance' || panel === 'saved' || panel === 'history');
  let completion = $derived(progressFrom(records, position));
  let before = $derived(adjacentChapter(position, -1));
  let after = $derived(adjacentChapter(position, 1));
  let bookChapters = $derived(bookMeta(position.book)?.chapters ?? []);
  let bookRead = $derived(panel === 'appearance' ? bookChapters.filter((_, index) =>
    progressFrom(records, { book: position.book, chapter: index + 1, verse: 1 }) !== 'unread').length : 0);

  $effect(() => { editing = normalizeSettings(settings); });
  $effect.pre(() => {
    if (!ready) return;
    const { book, chapter } = position;
    const editions = [...editionIds];
    const mode = settings.readingMode;
    const request = loadCounter;
    untrack(() => { void loadChapter(book, chapter, editions, mode, request); });
  });

  onMount(() => {
    try { showHint = !localStorage.getItem(hintKey); } catch { showHint = true; }
    void open();
    const clock = window.setInterval(checkReading, 1000);
    const interact = () => session?.interact(performance.now());
    const markScroll = () => { trackScroll = true; scrollIntent++; };
    const scrollInteraction = () => { markScroll(); interact(); };
    const pointer = (event: PointerEvent) => {
      interact();
      if (event.clientX >= document.documentElement.clientWidth) markScroll();
    };
    const key = (event: KeyboardEvent) => {
      interact();
      if (!event.altKey && !(event.target instanceof HTMLElement && event.target.closest('input,select,textarea,button')) &&
          ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) markScroll();
    };
    window.addEventListener('wheel', scrollInteraction, { passive: true });
    window.addEventListener('touchmove', scrollInteraction, { passive: true });
    window.addEventListener('pointerdown', pointer);
    window.addEventListener('keydown', key);
    return () => {
      exit = true;
      window.clearInterval(clock);
      window.removeEventListener('wheel', scrollInteraction);
      window.removeEventListener('touchmove', scrollInteraction);
      window.removeEventListener('pointerdown', pointer);
      window.removeEventListener('keydown', key);
    };
  });

  async function open() {
    initialError = false;
    try {
      repository = await createBibleRepository();
      records = await repository.load();
      const restored = records.position;
      const deep = parseReaderLink(location.hash);
      if (deep) {
        history.replaceState(null, '', '#/bible');
        if (deep.actions) { selection = deep.passage; selectedSavedKey = deep.savedKey; }
      }
      position = deep?.passage.first ?? (isRef(restored) ? { ...restored } : initialPosition);
      topVerse = position.verse;
      ready = true;
      followSearch();
      if (panel !== 'search' && (deep || !isRef(restored))) await storePosition(position);
    } catch (error) {
      console.error('Stillbrook Bible storage:', error);
      initialError = true;
    }
  }

  function followSearch() {
    const query = new URLSearchParams(location.hash.split('?')[1]).get('search');
    if (!query || !location.hash.startsWith('#/bible?')) return;
    history.replaceState(null, '', '#/bible');
    searchTerm = query.slice(0, 220);
    searchReturn = window.scrollY;
    panel = 'search';
    window.scrollTo(0, 0);
  }

  function hashChanged() {
    if (ready) followSearch();
    const deep = parseReaderLink(location.hash);
    if (deep && ready) {
      history.replaceState(null, '', '#/bible');
      void navigate(deep.passage.first, deep.actions ? deep.passage : null);
      selectedSavedKey = deep.savedKey;
    }
  }

  async function loadChapter(book: string, chapter: number, editions: Translation[], mode: Settings['readingMode'], request: number) {
    const key = book + '.' + chapter;
    const keyForRequest = key + ':' + editions.join(',') + ':' + mode + ':' + request;
    if (loadKey === keyForRequest) return;
    loadKey = keyForRequest;
    const id = ++generation;
    if (!jump && sessionChapter === key && !loading) {
      const first = visibleLines()[0];
      if (first) {
        const verse = Number(first.dataset.first);
        if (verse !== topVerse) {
          topVerse = verse;
          void storePosition({ book, chapter, verse });
        }
      }
    }
    loading = true;
    chapterError = false;
    try {
      const versions = await Promise.all(editions.map(async (edition) => ({
        edition, verses: chapterVerses(edition, await loadEdition(edition), book, chapter),
      })));
      if (id !== generation || exit) return;
      loaded = versions;
      if (selectionEdition && !editions.includes(selectionEdition)) selectionEdition = editions[0];
      if (sessionChapter !== key) {
        const content = versions[0].verses.map((verse) => verse.text).join(' ');
        const han = content.match(/\p{Script=Han}/gu)?.length ?? 0;
        const equivalent = han ? han / 2 : content.trim().split(/\s+/).length;
        session = new ReadingSession(maxVerse(book, chapter), equivalent);
        sessionChapter = key;
      }
      loading = false;
      await tick();
      if (id === generation && !exit) {
        focusVerse({ book, chapter, verse: jump ? position.verse : topVerse });
        jump = false;
      }
    } catch (error) {
      if (id !== generation || exit) return;
      console.error('Stillbrook Bible chapter:', error);
      chapterError = true;
      loading = false;
    }
  }

  async function write(changes: BibleRecords, quiet = false) {
    const repo = repository;
    if (!repo) return false;
    const payload = JSON.parse(JSON.stringify(changes)) as BibleRecords;
    const task = trackWork(writes.then(() => repo.write(payload)));
    writes = task.catch(() => {});
    try {
      await task;
      if (!exit) {
        const next = { ...records };
        for (const [key, value] of Object.entries(payload)) {
          if (value === null) delete next[key];
          else next[key] = value;
        }
        records = next;
      }
      return true;
    } catch (error) {
      if (!exit && !quiet) notice = 'saveFailed';
      console.error('Stillbrook Bible update:', error);
      return false;
    }
  }

  function storePosition(ref: Ref) {
    return write({ position: { ...ref }, [historyKey(ref)]: { ref: { ...ref }, at: new Date().toISOString() } }, true);
  }

  function focusVerse(ref: Ref) {
    const request = ++focusRequest;
    if (ref.verse === 1) { window.scrollTo(0, 0); return; }
    const row = readList?.querySelector('[data-first="' + focusAnchor(ref) + '"]');
    if (!row) return;
    const intent = scrollIntent;
    const chapterRequest = generation;
    row.scrollIntoView({ block: 'start' });
    if (document.fonts.status !== 'loading') return;
    // Font metrics can move the saved verse after the chapter's first paint.
    void document.fonts.ready.then(() => {
      if (!exit && scrollIntent === intent && focusRequest === request && generation === chapterRequest && !panel && row.isConnected) {
        row.scrollIntoView({ block: 'start' });
      }
    });
  }

  async function navigate(ref: Ref, passage: Passage | null = null, keepNavigator = false) {
    if (!isRef(ref)) return;
    const returnFocus = panel === 'navigate' && !keepNavigator;
    if (!keepNavigator || panel !== 'navigate') panel = null;
    selection = passage;
    selectionLauncher = undefined;
    selectionAnchor = passage ?? undefined;
    selectedSavedKey = undefined;
    selectionEdition = undefined;
    invalidRef = false;
    notice = null;
    topVerse = ref.verse;
    trackScroll = false;
    const same = chapterKey(ref) === chapterKey(position);
    if (!same) {
      jump = true;
      position = { ...ref };
    } else {
      position.verse = ref.verse;
      await tick();
      focusVerse(ref);
    }
    if (returnFocus) navigationButton?.focus({ preventScroll: true });
    void storePosition(ref);
  }

  function focusAnchor(ref: Ref) {
    return groups.find(({ first, last }) => ref.verse >= first && ref.verse <= last)?.first ?? ref.verse;
  }

  function submitRef(event: SubmitEvent) {
    event.preventDefault();
    const passage = parseReference(refInput, settings.primary);
    if (!passage) {
      invalidRef = true;
      return;
    }
    refInput = '';
    openPassage(passage, compareRef(passage.first, passage.last) !== 0);
  }

  function openPassage(passage: Passage, actions = false, edition?: Translation) {
    void navigate(passage.first, actions || compareRef(passage.first, passage.last) !== 0 ? passage : null);
    if (edition) selectionEdition = edition;
  }

  function keydown(event: KeyboardEvent) {
    if (!ready || event.repeat || event.defaultPrevented || event.isComposing || document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape' && panel) {
      const closer = panel === 'navigate' ? navigationButton : panel === 'search' ? searchButton : optionsButton;
      event.preventDefault();
      void toggle(panel).then(() => closer?.focus({ preventScroll: true }));
      return;
    }
    if (event.key === 'Escape' && selection) {
      event.preventDefault();
      closeSelection(true);
      return;
    }
    if (!event.altKey) return;
    const next = event.key === 'PageUp' ? before : event.key === 'PageDown' ? after : null;
    if (!next) return;
    event.preventDefault();
    void navigate(next);
  }

  async function toggle(target: ReaderPanel) {
    const previous = panel;
    const next = previous === target ? null : target;
    if (next === 'search') { searchReturn = window.scrollY; searchTerm = ''; }
    panel = next;
    invalidRef = false;
    notice = null;
    if (next !== 'search' && previous !== 'search') return;
    await tick();
    if (panel === next) window.scrollTo(0, next === 'search' ? 0 : searchReturn);
  }

  function dismissPopover(event: PointerEvent) {
    if (panel && panel !== 'search' && event.target instanceof Node && !readerBar?.contains(event.target)) {
      panel = null;
      invalidRef = false;
    }
  }

  function dismissHint() {
    showHint = false;
    try { localStorage.setItem(hintKey, '1'); } catch { /* Reading remains available. */ }
  }

  function closeSelection(restoreFocus = false) {
    if (restoreFocus) (selectionLauncher?.isConnected ? selectionLauncher : annotationButton)?.focus({ preventScroll: true });
    selectionLauncher = undefined;
    selection = null;
    selectionAnchor = undefined;
    notice = null;
  }

  async function focusStudy(launcher: HTMLButtonElement) {
    selectionLauncher = launcher;
    await tick();
    if (selectionLauncher === launcher) {
      readList?.closest('.scripture-layout')?.querySelector<HTMLElement>('.study-heading h2')?.focus({ preventScroll: true });
    }
  }

  function select(first: number, last: number, extend: boolean, edition: Translation, launcher?: HTMLButtonElement) {
    if (!extend) selectionLauncher = undefined;
    if (launcher) void focusStudy(launcher);
    selectionEdition = edition;
    selectedSavedKey = undefined;
    const start = { ...position, verse: first };
    const end = { ...position, verse: last };
    notice = null;
    if (showHint) dismissHint();
    if (extend && selectionAnchor && chapterKey(selectionAnchor.first) === chapterKey(start)) {
      selection = { first: compareRef(start, selectionAnchor.first) < 0 ? start : selectionAnchor.first,
        last: compareRef(end, selectionAnchor.last) > 0 ? end : selectionAnchor.last };
      return;
    }
    selectionAnchor = { first: start, last: end };
    selection = selectionAnchor;
  }

  $effect(() => {
    const verse = selection?.last.verse;
    const list = readList;
    const bar = readerBar;
    if (verse === undefined || !list || !bar) return;
    const sheet = list.closest('.scripture-layout')?.querySelector<HTMLElement>('.scripture-study');
    const row = list.querySelector<HTMLElement>('[data-first="' + focusAnchor({ ...position, verse }) + '"]');
    if (!sheet || !row) return;
    const observer = new ResizeObserver(() => {
      const line = row.getBoundingClientRect();
      const upper = bar.getBoundingClientRect().bottom + 8;
      const lower = (getComputedStyle(sheet).position === 'fixed' ? sheet.getBoundingClientRect().top : window.innerHeight) - 10;
      if (line.top < upper || line.height > lower - upper && line.bottom > lower) {
        window.scrollBy(0, line.top - upper);
      } else if (line.bottom > lower) {
        window.scrollBy(0, line.bottom - lower);
      }
    });
    observer.observe(sheet);
    return () => observer.disconnect();
  });

  function extendWithKey(first: number, last: number, step: -1 | 1, edition: Translation) {
    const candidate = step === -1 ? first - 1 : last + 1;
    if (candidate < 1 || candidate > maxVerse(position.book, position.chapter)) return;
    if (!selectionAnchor) selectionAnchor = { first: { ...position, verse: first }, last: { ...position, verse: last } };
    const line = groups.find((row) => row.first <= candidate && row.last >= candidate);
    const column = editionIds.indexOf(edition);
    const source = line?.cells[column]?.find((verse) => verse.first <= candidate && verse.last >= candidate);
    select(source?.first ?? candidate, source?.last ?? candidate, true, edition);
    const buttons = readList?.querySelectorAll<HTMLButtonElement>('[data-first="' + (line?.first ?? candidate) + '"] .verse-tag[data-edition="' + edition + '"]');
    const button = buttons && [...buttons].find((item) => Number(item.dataset.canonical) === (source?.first ?? candidate));
    button?.focus();
  }

  function marksAt(first: number, last: number) {
    const start = { ...position, verse: first };
    const end = { ...position, verse: last };
    const overlaps = (passage: Passage) => compareRef(passage.first, end) <= 0 && compareRef(passage.last, start) >= 0;
    const marks = chapterAnnotations.filter(overlaps);
    return {
      selected: !!selection && overlaps(selection),
      color: marks.find((item) => item.color)?.color,
      bookmarked: marks.some((item) => item.bookmarked),
      hasNote: marks.some((item) => item.note.trim()),
    };
  }

  async function annotate(edit: AnnotationEdit) {
    if (!repository || !selection || changing) return 'error' as const;
    changing = true;
    notice = null;
    try {
      const result = await repository.annotate(selection, edit, selectedSavedKey);
      if (!exit) records = updateAnnotations(records, result);
      if (result.conflict) return 'conflict' as const;
      if (!exit) notice = 'changesSaved';
      return 'saved' as const;
    } catch (error) {
      if (!exit) notice = 'saveFailed';
      console.error('Stillbrook Bible update:', error);
      return 'error' as const;
    } finally { changing = false; }
  }

  async function copyPassage(style?: 'numbered' | 'both') {
    if (!selection) return;
    const passage = selection;
    try {
      await copyScripture(passage, style === 'both' ? editionIds : [selectionEdition ?? settings.primary], settings.language, style === 'numbered');
      notice = 'copied';
    } catch {
      notice = 'copyFailed';
    }
  }

  function visibleLines() {
    if (!readList) return [];
    const bottom = window.innerHeight;
    const top = Math.max(0, readerBar?.getBoundingClientRect().bottom ?? 0);
    return [...readList.querySelectorAll<HTMLElement>('[data-first]')].filter((line) => {
      const box = line.getBoundingClientRect();
      return Math.min(bottom, box.bottom) - Math.max(top, box.top) >= 14;
    });
  }

  function checkReading() {
    if (loading || chapterError || panel || !session || sessionChapter !== chapterKey(position)) return;
    const lines = visibleLines();
    const closest = Number(lines[0]?.dataset.first ?? 0);
    const visible: number[] = [];
    for (const line of lines) {
      for (let number = Number(line.dataset.first); number <= Number(line.dataset.last); number++) visible.push(number);
    }
    const active = document.visibilityState === 'visible' && document.hasFocus();
    if (active && trackScroll && closest && closest !== topVerse) {
      topVerse = closest;
      void storePosition({ ...position, verse: closest });
    }
    const qualified = session.sample(performance.now(), active, visible);
    if (qualified === null) return;
    const date = new Date();
    const local = localDay(date);
    const key = qualificationKey(position, local);
    if (records[key]) return;
    const qualification: ReadingQualification = {
      ref: { ...position, verse: 1 }, at: date.toISOString(), localDay: local, offsetMinutes: date.getTimezoneOffset(), activeSeconds: qualified, method: 'estimated-reading',
    };
    void write({ [key]: qualification }).then(async (saved) => {
      if (!saved) return;
      try { await (await import('../resources/service')).settleActivePlans(); }
      catch (error) { console.error('Stillbrook reading plan progress:', error); }
      activityRecorded();
    });
  }

  async function markChapter() {
    if (changing) return;
    changing = true;
    await write({ [manualKey(position)]: { read: completion === 'unread', at: new Date().toISOString() } });
    changing = false;
  }
</script>

<svelte:window onkeydown={keydown} onhashchange={hashChanged} onpointerdown={dismissPopover} />
{#if initialError}
  <header class="page-heading"><h1>{copy.bible}</h1></header>
  <p role="alert" class="status error">{t.failed}</p>
  <button class="button outline" type="button" onclick={open}>{copy.retry}</button>
{:else if !ready}
  <p class="status" role="status">{copy.loading}</p>
{:else}
  <div class="bible-reader">
    <header class="reader-toolbar" bind:this={readerBar}>
      <div class="chapter-controls">
        <button class="button plain reader-icon" type="button" aria-label={t.previous} title={t.previous + ' (Alt+PageUp)'}
          aria-keyshortcuts="Alt+PageUp" disabled={!before} onclick={() => before && navigate(before)}>
          <ArrowLeft size={17} aria-hidden="true" />
        </button>
        <h1 aria-label={chapterTitle}>
          <button class="button plain passage-picker" type="button" bind:this={navigationButton}
            aria-label={t.goToPassage + ', ' + chapterTitle} aria-expanded={panel === 'navigate'}
            title={t.goToPassage} onclick={() => toggle('navigate')}>
            <span>{chapterTitle}</span><ChevronDown size={14} aria-hidden="true" />
          </button>
        </h1>
        <button class="button plain reader-icon" type="button" aria-label={t.next} title={t.next + ' (Alt+PageDown)'}
          aria-keyshortcuts="Alt+PageDown" disabled={!after} onclick={() => after && navigate(after)}>
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </div>
      <div class="reader-tools">
        {#if chapterRecordings.length === 1}
          <button class="button plain reader-icon" type="button" aria-label={listenCopy.playChapter} title={listenCopy.playChapter + ' · ' + editionTitle(chapterRecordings[0].edition, settings.language)}
            onclick={() => audioPlayer.load(chapterRecordings[0].track, [])}><Play size={16} aria-hidden="true"/></button>
        {/if}
        <a class="button plain reader-icon" href={'#/audio?book=' + position.book + '&chapter=' + position.chapter + (chapterRecordings[0] ? '&edition=' + chapterRecordings[0].edition : '')}
          aria-label={listenCopy.audioBible} title={chapterRecordings.length ? listenCopy.audioBible : listenCopy.unavailable}><Headphones size={17} aria-hidden="true"/></a>
        <button class="button plain reader-icon" type="button" bind:this={searchButton} aria-label={t.search}
          title={t.search} aria-expanded={panel === 'search'} onclick={() => toggle('search')}>
          <Search size={18} aria-hidden="true" />
        </button>
        <button class="button plain reader-icon" type="button" bind:this={annotationButton}
          aria-label={t.highlight} title={t.highlight} aria-pressed={!!selection} disabled={loading || panel === 'search'}
          onclick={(event) => { if (selection) closeSelection(); else {
            panel = null;
            const line = visibleLines()[0];
            const first = Number(line?.dataset.first ?? topVerse);
            select(first, Number(line?.dataset.last ?? first), false, settings.primary, event.detail === 0 ? event.currentTarget : undefined);
          } }}>
          <Highlighter size={17} aria-hidden="true" />
        </button>
        <button class="button plain reader-icon" type="button" bind:this={optionsButton} aria-label={t.readingOptions}
          title={t.readingOptions} aria-expanded={optionsOpen} onclick={() => toggle(panel === 'saved' || panel === 'history' ? panel : 'appearance')}>
          <SlidersHorizontal size={18} aria-hidden="true" />
        </button>
      </div>

      {#if panel === 'navigate'}
        <section class="reader-popover reference-popover" aria-label={t.goToPassage}>

          <form class="search-form reference-form" onsubmit={submitRef}>
            <label class="field"><span>{t.reference}</span><input maxlength="80" bind:value={refInput} placeholder="John 3:16" aria-invalid={invalidRef} /></label>
            <button class="button outline" type="submit">{t.go}</button>
          </form>
          {#if invalidRef}<p class="status error" role="alert">{t.badReference}</p>{/if}
          <ReaderNavigator {position} {topVerse} {t} language={settings.language} onpick={(ref, keep) => navigate(ref, null, keep)} />
        </section>
      {:else if optionsOpen}
        <section class="reader-popover" aria-label={t.readingOptions}>
          <div class="reader-option-tabs">
            <button class="button plain" type="button" aria-pressed={panel === 'appearance'} onclick={() => { panel = 'appearance'; }}>
              <SlidersHorizontal size={15} aria-hidden="true" />{t.readingAppearance}
            </button>
            <button class="button plain" type="button" aria-pressed={panel === 'saved'} onclick={() => { panel = 'saved'; }}>
              <Bookmark size={15} aria-hidden="true" />{t.saved}
            </button>
            <button class="button plain" type="button" aria-pressed={panel === 'history'} onclick={() => { panel = 'history'; }}>
              <History size={15} aria-hidden="true" />{t.history}
            </button>
          </div>
          {#if panel === 'appearance'}
            <ReaderPreferences bind:settings={editing} {copy} disabled={saving} compact onchange={() => onpreferences(normalizeSettings(editing))} />
            <fieldset class="flat-fieldset" disabled={saving}>
              <legend class="sr-only">{t.readingAppearance}</legend>
              <ReaderAppearance bind:appearance={editing.reader} language={settings.language} compact onchange={() => onpreferences(normalizeSettings(editing))} />
            </fieldset>
            <p class="muted">{t.bookRead} · {bookRead} / {bookChapters.length}</p>
            <button class="button outline" type="button" disabled={changing} onclick={markChapter}>
              {completion === 'unread' ? t.mark : t.unmark}
            </button>
          {:else}
            {#if panel === 'saved'}
              <div class="annotation-filters">
                <Segmented label={t.annotationFilter} value={filterKind} options={(['allAnnotations', 'highlights', 'bookmarks', 'notes'] as const).map((id) => ({ id, label: t[id] }))}
                  onchange={(value) => { filterKind = value; }} />
                <label class="field"><span>{t.filterNotes}</span><input type="search" maxlength="100" bind:value={filterText} /></label>
              </div>
            {:else if historyFrom(records).length}
              <button class="text-button" type="button" onclick={() => {
                void write(Object.fromEntries(Object.keys(records).filter((key) => key.startsWith('history:')).map((key) => [key, null])));
              }}>{t.clearHistory}</button>
            {/if}
            <ul class="reader-activity">
              {#if panel === 'saved'}
                {#each savedAnnotations as item (item.storageKey ?? annotationKey(item))}
                  <li><button class="text-button" type="button" onclick={() => { openPassage(item, true); selectedSavedKey = item.storageKey; }}>{formatPassage(item, settings.language)}</button>
                    {#if item.color && highlightColors.includes(item.color)}<span data-highlight={item.color} class="saved-mark">{t[item.color]}</span>{/if}
                    {#if item.note}<span class="muted saved-note">{item.note}</span>{/if}
                    <a class="creator-list-link" href={creatorLink(item, settings.primary)}>{creatorCopy(settings.language).open}</a></li>
                {:else}<li class="muted">{t.nothingSaved}</li>{/each}
              {:else}
                {#each historyFrom(records) as visit (chapterKey(visit.ref))}
                  <li><button class="text-button" type="button" onclick={() => navigate(visit.ref)}>{formatRef(visit.ref, settings.language)}</button>
                    <span class="muted">{new Date(visit.at).toLocaleDateString(settings.language)}</span></li>
                {:else}<li class="muted">{t.nothingRead}</li>{/each}
              {/if}
            </ul>
          {/if}
        </section>
      {/if}
    </header>

    {#if notice === 'changesSaved'}<p class="sr-only" role="status">{t.changesSaved}</p>
    {:else if notice}<p class="status reader-notice" class:error={notice === 'saveFailed' || notice === 'copyFailed'} role="status">{t[notice]}</p>{/if}
    {#if panel === 'search'}
      {#key searchTerm}<BibleSearch {settings} {copy} initial={searchTerm} onopen={openPassage} />{/key}
    {:else}
      {#if loading}
        <p role="status" class="muted">{copy.loading}</p>
      {:else if chapterError}
        <p role="alert" class="status error">{t.failed}</p>
        <button class="button outline" type="button" onclick={() => { loadCounter++; }}>{copy.retry}</button>
      {:else}
        <div class="scripture-layout" class:with-study={!!selection}
          class:can-dock={editionIds.length === 1 && settings.reader.width !== 'wide'}>
          <article class="scripture-page" data-font={settings.reader.font} data-width={settings.reader.width}
                   data-spacing={settings.reader.spacing} style:--verse-size={settings.reader.size + 'px'}>
            <div class="edition-headings" class:parallel={settings.readingMode === 'parallel'}>
              {#each loaded as column (column.edition)}
                <span>{translationLabels[column.edition]}</span>
              {/each}
            </div>
            {#if showHint}
              <div class="verse-hint"><p>{t.annotationHint}</p><button type="button" class="button plain icon-button" aria-label={t.close} onclick={dismissHint}><X size={16} aria-hidden="true" /></button></div>
            {/if}
            <ol bind:this={readList} class={'scripture-list ' + settings.readingMode}
                class:paragraphs={settings.reader.layout === 'byParagraph'} aria-label={formatRef(position, settings.language, false)}>
              {#each groups as row (row.first)}
                <li data-first={row.first} data-last={row.last} class:paragraph-start={row.cells[0]?.[0]?.paragraph || !!row.cells[0]?.[0]?.headings.length}>
                  {#each row.cells as cells, index}
                    {@const edition = loaded[index].edition}
                    <div class="verse-cell">
                      {#if !cells.length}
                        {@const marks = marksAt(row.first, row.last)}
                        <span class="scripture-verse" class:selected={marks.selected} data-highlight={marks.color}>
                          <button class="verse-tag" type="button" aria-label={t.verse + ' ' + row.first + ' · ' + edition.toUpperCase()}
                            aria-pressed={marks.selected} data-edition={edition} data-canonical={row.first} onclick={(event) => select(row.first, row.last, event.shiftKey, edition, event.detail === 0 ? event.currentTarget : undefined)}>{row.first}</button>
                          <span class="verse-unavailable muted" title={t.unavailable}>—<span class="sr-only">{t.unavailable}</span></span>
                        </span>
                      {/if}
                      {#each cells as verse (verse.source.chapter + ':' + verse.label + ':' + verse.first)}
                        {@const marks = marksAt(verse.first, verse.last)}
                        <ScriptureVerse {verse} {edition} location={position} {t} {...marks} onselect={(extend, launcher) => select(verse.first, verse.last, extend, edition, launcher)}
                          onextend={(step) => extendWithKey(verse.first, verse.last, step, edition)} />
                      {/each}
                    </div>
                  {/each}
                </li>
              {/each}
            </ol>
            {#if completion !== 'unread'}
              <p class="chapter-status muted" role="status"><Check size={14} aria-hidden="true" />{t[completion]}</p>
            {/if}
          </article>
          {#if selection}
            <ScriptureStudy passage={selection} annotation={currentAnnotation} {hasHighlight} bilingual={editionIds.length > 1}
              language={settings.language} edition={selectionEdition ?? settings.primary} {t} busy={changing}
              onclose={() => closeSelection(true)}
              onrange={(range) => { selectedSavedKey = undefined; selection = range; }} onupdate={annotate} onopen={openPassage} oncopy={copyPassage} />
          {/if}
        </div>
      {/if}
    {/if}
  </div>
{/if}
