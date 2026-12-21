<script lang="ts">
  import { onDestroy } from 'svelte';
  import { Bookmark, StickyNote } from '@lucide/svelte';
  import type { Verse } from '../bible/corpus';
  import type { BibleCopy } from '../bible/copy';
  import { editionLanguage, type Ref } from '../bible/reference';
  import type { Highlight } from '../bible/records';
  import type { Translation } from '../lib/profile';

  let { verse, edition, location, t, selected, color, bookmarked, hasNote, shownumber = true, onselect, onextend }: {
    verse: Verse; edition: Translation; location: Ref; t: BibleCopy; selected: boolean;
    color?: Highlight | null; bookmarked?: boolean; hasNote?: boolean; shownumber?: boolean; onselect: (extend: boolean, launcher?: HTMLButtonElement) => void; onextend?: (step: -1 | 1) => void;
  } = $props();
  let gestureTimer: number | undefined;
  onDestroy(() => window.clearTimeout(gestureTimer));
  let press: { pointerId: number; x: number; y: number; at: number } | undefined;

  function start(event: PointerEvent) {
    window.clearTimeout(gestureTimer);
    press = event.button === 0 && event.isPrimary ? { pointerId: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now() } : undefined;
  }

  function finish(event: PointerEvent) {
    const initial = press;
    press = undefined;
    if (!initial || initial.pointerId !== event.pointerId || performance.now() - initial.at > 450 ||
      Math.hypot(event.clientX - initial.x, event.clientY - initial.y) > 7) return;
    if (event.pointerType !== 'mouse' || event.shiftKey) {
      if (window.getSelection()?.isCollapsed !== false) onselect(event.shiftKey);
    } else {
      gestureTimer = window.setTimeout(() => {
        if (window.getSelection()?.isCollapsed !== false) onselect(false);
      }, 240);
    }
  }

  function contextMenu(event: MouseEvent) {
    if (('pointerType' in event && event.pointerType === 'touch') || window.getSelection()?.isCollapsed === false) return;
    window.clearTimeout(gestureTimer);
    event.preventDefault();
    onselect(event.shiftKey);
  }

  let label = $derived(verse.source.chapter === location.chapter ? verse.label : verse.source.chapter + ':' + verse.label);
</script>

{#each verse.headings as heading}<span class="verse-heading" lang={editionLanguage[edition]}>{heading}</span>{/each}
<span class="scripture-verse" class:selected lang={editionLanguage[edition]} data-highlight={color ?? undefined}>
  {#if shownumber}
    <button type="button" class="verse-tag" aria-pressed={selected} aria-label={t.verse + ' ' + label + ' · ' + edition.toUpperCase()}
      data-edition={edition} data-canonical={verse.first} aria-keyshortcuts="Shift+ArrowUp Shift+ArrowDown"
      onclick={(event) => onselect(event.shiftKey, event.detail === 0 ? event.currentTarget : undefined)} onkeydown={(event) => {
        if (!event.shiftKey || event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        onextend?.(event.key === 'ArrowUp' ? -1 : 1);
      }}>{label}</button>
  {/if}
  {#if verse.text}
    <!-- svelte-ignore a11y_no_static_element_interactions (Selectable Scripture has the neighboring verse button for keyboard and assistive technology.) -->
    <span class="verse-body" onpointerdown={start} onpointerup={finish}
    onpointercancel={() => { press = undefined; }} oncontextmenu={contextMenu}>{verse.text}</span>{:else}<span class="verse-unavailable muted">{t.unavailable}</span>{/if}
  {#if bookmarked}<Bookmark size={13} aria-label={t.bookmark} />{/if}
  {#if hasNote}<StickyNote size={13} aria-label={t.note} />{/if}
  {#if verse.footnotes.length}
    <details class="verse-footnotes">
      <summary title={t.footnotes} aria-label={t.footnotes + ' ' + label}>{t.footnotes}</summary>
      <ul>{#each verse.footnotes as note}<li>{note}</li>{/each}</ul>
    </details>
  {/if}
</span>
