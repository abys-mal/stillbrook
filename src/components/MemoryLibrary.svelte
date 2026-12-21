<script lang="ts">
  import { BookOpen, Plus } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import { resolvePassage } from '../bible/passages';
  import { formatPassage, parseReference } from '../bible/reference';
  import { translationLabels } from '../lib/i18n';
  import { translations, type Language, type Translation } from '../lib/profile';
  import { presetCards, presetCollections } from '../memory/collections';
  import type { MemoryCopy } from '../memory/copy';
  import { addCard, deleteCollection, makeCard, removeFromCollection, saveCollection, type MemoryCard, type MemoryState } from '../memory/model';
  import { cardStatus } from '../memory/schedule';
  import type { MemoryChange } from '../platform/memory';

  let { data, t, language, primary, transact, onpractice }: {
    data: MemoryState; t: MemoryCopy; language: Language; primary: Translation;
    transact: <T>(update: (state: MemoryState) => MemoryChange<T> | null) => Promise<T | null>;
    onpractice: (card: MemoryCard) => void;
  } = $props();
  let selected = $state('');
  let translation = $state<Translation>(untrack(() => primary));
  let reference = $state('');
  let editingName = $state<'new' | 'rename' | null>(null);
  let name = $state('');
  let confirming = $state(false);
  let showAdd = $state(false);
  let busy = $state(false);
  let message = $state<keyof MemoryCopy | null>(null);
  let isError = $state(false);
  let customs = $derived(Object.values(data.collections).sort((a, b) => a.name.localeCompare(b.name, language)));
  let current = $derived(data.collections[selected]);
  let preset = $derived(presetCollections.find(({ id }) => id === selected));
  let heading = $derived(current?.name ?? preset?.title[language] ?? t.all);
  let cards = $derived(preset ? presetCards(preset.id, translation, new Date()) : current
    ? current.cards.flatMap((id) => data.cards[id] ? [data.cards[id]] : [])
    : Object.values(data.cards).sort((a, b) => b.addedAt.localeCompare(a.addedAt)));

  function choose(id: string) {
    selected = id;
    editingName = null;
    confirming = false;
    message = null;
  }

  async function run(action: () => Promise<keyof MemoryCopy | null>) {
    if (busy) return;
    busy = true;
    isError = false;
    message = null;
    try { message = await action(); }
    catch (error) {
      isError = true;
      const detail = String(error);
      message = detail.includes('duplicate-collection-name') ? 'duplicateName'
        : detail.includes('invalid-memory-passage') ? 'invalidPassage'
        : detail.includes('empty-memory-passage') ? 'noText' : 'saveError';
      if (message === 'saveError') console.error('Stillbrook memory library', error);
    } finally { busy = false; }
  }

  async function addReference(event: SubmitEvent) {
    event.preventDefault();
    const passage = parseReference(reference, translation);
    const collection = current?.id ?? '';
    await run(async () => {
      if (!passage) throw new Error('invalid-memory-passage');
      const payload = await resolvePassage(passage, translation, language);
      if (!payload.text) throw new Error('empty-memory-passage');
      const card = makeCard(passage, translation, new Date());
      const saved = await transact((state) => addCard(state, card, collection));
      if (saved) reference = '';
      return saved ? 'saved' : 'duplicate';
    });
  }

  async function saveName(event: SubmitEvent) {
    event.preventDefault();
    const id = editingName === 'rename' && current ? current.id : crypto.randomUUID();
    await run(async () => {
      await transact((state) => saveCollection(state, id, name));
      choose(id);
      return null;
    });
  }

  function savePreset() {
    const referenceCards = cards;
    return run(async () => {
      const saved = await transact((state) => {
        let next = state;
        for (const card of referenceCards) next = addCard(next, card)?.data ?? next;
        return next === state ? null : { data: next, result: true };
      });
      return saved ? 'addedGroup' : 'duplicate';
    });
  }

  function addMembership(card: MemoryCard, id: string) {
    if (id) void run(async () => (await transact((state) => addCard(state, card, id))) ? 'saved' : 'duplicate');
  }

  function removeMembership(card: MemoryCard) {
    const id = current?.id;
    if (id) void run(async () => (await transact((state) => removeFromCollection(state, id, card.id))) ? 'removed' : null);
  }

  function removeCollection() {
    const id = current?.id;
    if (id) void run(async () => {
      await transact((state) => deleteCollection(state, id));
      choose('');
      return 'removed';
    });
  }
</script>

<div class="memory-library">
  <aside class="memory-collection-picker">
    <label class="field">
      <span>{t.collection}</span>
      <select value={selected} disabled={busy} onchange={(event) => choose(event.currentTarget.value)}>
        <option value="">{t.all}</option>
        {#if customs.length}
          <optgroup label={t.personal}>
            {#each customs as item (item.id)}<option value={item.id}>{item.name}</option>{/each}
          </optgroup>
        {/if}
        <optgroup label={t.presets}>
          {#each presetCollections as item (item.id)}<option value={item.id}>{item.title[language]}</option>{/each}
        </optgroup>
      </select>
    </label>
    <button class="button outline" type="button" disabled={busy} onclick={() => {
      editingName = 'new'; name = ''; confirming = false;
    }}><Plus size={16} aria-hidden="true" />{t.newCollection}</button>
    {#if editingName}
      <form class="memory-fields" onsubmit={saveName}>
        <label class="field"><span>{t.collectionName}</span><input required maxlength="70" bind:value={name} /></label>
        <div class="inline-actions">
          <button class="button primary" type="submit" disabled={busy}>{editingName === 'new' ? t.create : t.saveName}</button>
          <button class="button plain" type="button" onclick={() => { editingName = null; }}>{t.cancel}</button>
        </div>
      </form>
    {/if}
  </aside>

  <section class="memory-library-page">
    <header class="memory-section-header">
      <h2>{heading}</h2>
      {#if current}
        <div class="inline-actions">
          <button class="button plain" type="button" onclick={() => {
            editingName = 'rename'; name = current.name; confirming = false;
          }}>{t.rename}</button>
          <button class="button plain" type="button" onclick={() => { confirming = !confirming; }}>{t.removeCollection}</button>
        </div>
      {/if}
    </header>

    {#if confirming}
      <div class="memory-inline-confirm">
        <p>{t.removeQuestion}</p>
        <button class="button outline" type="button" disabled={busy} onclick={removeCollection}>{t.confirm}</button>
        <button class="button plain" type="button" onclick={() => { confirming = false; }}>{t.cancel}</button>
      </div>
    {/if}
    {#if message}
      <p class="status" class:error={isError} role={isError ? 'alert' : 'status'}>{t[message]}</p>
    {/if}
    {#if preset}
      <div class="memory-preset-actions">
        <label class="field"><span>{t.translation}</span>
          <select bind:value={translation} disabled={busy}>
            {#each translations as item}<option value={item}>{translationLabels[item]}</option>{/each}
          </select>
        </label>
        <button class="button primary" type="button" disabled={busy} onclick={savePreset}>{t.saveGroup}</button>
      </div>
    {:else}
      <div class="memory-add">
        <button class="button outline" type="button" aria-expanded={showAdd}
          onclick={() => { showAdd = !showAdd; }}>
          <Plus size={16} aria-hidden="true" />{t.add}
        </button>
        {#if showAdd}
          <form class="memory-fields" onsubmit={addReference}>
            <div class="memory-form-grid">
              <label class="field"><span>{t.referenceInput}</span><input maxlength="120" required bind:value={reference} placeholder="John 3:16–17" /></label>
              <label class="field"><span>{t.translation}</span><select bind:value={translation}>
                {#each translations as item}<option value={item}>{translationLabels[item]}</option>{/each}
              </select></label>
            </div>
            <button class="button primary" type="submit" disabled={busy}>{t.add}</button>
          </form>
        {/if}
      </div>
    {/if}

    <ul class="memory-card-list">
      {#each cards as card (card.id)}
        <li>
          <div>
            <strong>{formatPassage(card.passage, language)}</strong>
            <p class="muted">{card.translation.toUpperCase()} · {t[cardStatus(data.schedules[card.id])]}</p>
          </div>
          <div class="memory-row-actions">
            <button class="button plain" type="button" onclick={() => onpractice(card)}>{t.practiceCard}</button>
            {#if current}
              <button class="button plain" type="button" disabled={busy} onclick={() => removeMembership(card)}>{t.remove}</button>
            {:else if customs.length}
              <details>
                <summary>{t.addToCollection}</summary>
                <select aria-label={t.addToCollection} value="" disabled={busy} onchange={(event) => {
                  addMembership(card, event.currentTarget.value);
                  event.currentTarget.value = '';
                }}>
                  <option value="" disabled>{t.chooseCollection}</option>
                  {#each customs as item (item.id)}
                    <option value={item.id} disabled={item.cards.includes(card.id)}>{item.name}</option>
                  {/each}
                </select>
              </details>
            {/if}
          </div>
        </li>
      {:else}
        <li class="memory-empty"><BookOpen size={21} aria-hidden="true" /><p class="muted">{current ? t.noCards : t.empty}</p></li>
      {/each}
    </ul>
  </section>
</div>
