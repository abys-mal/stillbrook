<script lang="ts">
  import { BookOpen, ChevronRight, Search } from '@lucide/svelte';
  import { fold } from '../bible/search';
  import { books, bookMeta, maxVerse, testamentOf, type Ref } from '../bible/reference';
  import type { BibleCopy } from '../bible/copy';
  import type { Language } from '../lib/profile';

  let { position, topVerse, t, language, onpick }: {
    position: Ref; topVerse: number; t: BibleCopy; language: Language;
    onpick: (value: Ref, keep: boolean) => void;
  } = $props();
  const testaments = ['old', 'new'] as const;
  let step = $state<'book' | 'chapter' | 'verse'>();
  let query = $state('');
  let meta = $derived(bookMeta(position.book));
  let needle = $derived(fold(query.trim()));
  let filtered = $derived(books.filter((item) => fold([item.id, ...Object.values(item.names), ...item.aliases].join(' ')).includes(needle)));
  let numbers = $derived(step === 'chapter' ? meta?.chapters.length ?? 0 : maxVerse(position.book, position.chapter));
</script>

<div class="reader-navigation-choices" role="group" aria-label={t.goToPassage}>
  <button class="button plain" type="button" aria-expanded={step === 'book'} aria-label={t.book + ' · ' + meta?.names[language]}
    onclick={() => { step = step === 'book' ? undefined : 'book'; query = ''; }}>
    <BookOpen size={14} aria-hidden="true" /><span>{meta?.names[language]}</span><ChevronRight size={13} aria-hidden="true" />
  </button>
  <button class="button plain" type="button" aria-expanded={step === 'chapter'} aria-label={t.chapter + ' ' + position.chapter}
    onclick={() => { step = step === 'chapter' ? undefined : 'chapter'; }}>{t.chapter} {position.chapter}</button>
  <button class="button plain" type="button" aria-expanded={step === 'verse'} aria-label={t.verse + ' ' + topVerse}
    onclick={() => { step = step === 'verse' ? undefined : 'verse'; }}>{t.verse} {topVerse}</button>
</div>
{#if step === 'book'}
  <label class="field reader-book-search"><span class="sr-only">{t.findBook}</span>
    <Search size={16} aria-hidden="true" /><input type="search" bind:value={query} placeholder={t.findBook} /></label>
  <div class="reader-book-list">
    {#each testaments as testament}
      {@const group = filtered.filter((item) => testamentOf(item.id) === testament)}
      {#if group.length}<section aria-label={t[testament]}><h3>{t[testament]}</h3>
        <div>{#each group as book (book.id)}
          <button class="button plain" type="button" aria-pressed={book.id === position.book} onclick={() => {
            onpick({ book: book.id, chapter: 1, verse: 1 }, true); step = 'chapter';
          }}>{book.names[language]}</button>
        {/each}</div>
      </section>{/if}
    {/each}
    {#if !filtered.length}<p class="muted">{t.none}</p>{/if}
  </div>
{:else if step}
  <div class="reader-number-grid" role="group" aria-label={t[step]}>
    {#each Array.from({ length: numbers }, (_, index) => index + 1) as number (number)}
      <button class="button plain" type="button" aria-label={t[step] + ' ' + number}
        aria-pressed={number === (step === 'chapter' ? position.chapter : topVerse)} onclick={() => {
          if (step === 'chapter') { onpick({ ...position, chapter: number, verse: 1 }, true); step = 'verse'; }
          else onpick({ ...position, verse: number }, false);
        }}>{number}</button>
    {/each}
  </div>
{/if}

