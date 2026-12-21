<script module lang="ts">
  export type PlaylistAction =
    | { kind: 'add' | 'create'; hymn?: { id: string; title: string } }
    | { kind: 'rename' | 'delete'; id: string };
</script>

<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { hymnalCopy } from '../resources/hymnal-copy';
  import type { Language } from '../lib/profile';
  import type { ResourceData } from '../resources/model';
  import type { ResourceCopy } from '../resources/copy';
  import type { ResourceChange } from '../platform/resources';

  let { action, data, language, t, save, onclose }: {
    action: PlaylistAction; data: ResourceData; language: Language; t: ResourceCopy;
    save: (change: ResourceChange) => Promise<boolean>;
    onclose: (result?: { id: string; kind: PlaylistAction['kind']; hymn?: string }) => void;
  } = $props();
  let a = $derived(hymnalCopy(language));
  let dialog: HTMLDialogElement;
  let field = $state<HTMLInputElement | HTMLSelectElement>();
  let mode = $state<PlaylistAction['kind']>(untrack(() => action.kind === 'add' && !Object.keys(data.playlists).length ? 'create' : action.kind));
  let heading = $derived(mode === 'add' ? t.addPlaylist : mode === 'create' ? t.newPlaylist : a[mode]);
  let name = $state(untrack(() => 'id' in action ? data.playlists[action.id]?.title ?? '' : ''));
  let chosen = $state(untrack(() => Object.keys(data.playlists)[0] ?? ''));
  let busy = $state(false);
  let error = $state<'nameRequired' | 'nameTaken' | 'saveFailed'>();
  let result: Parameters<typeof onclose>[0];
  const normalized = (value: string) => value.trim().replace(/\s+/g, ' ');
  const compareName = (value: string) => normalized(value.normalize('NFKC')).toLowerCase();

  onMount(() => {
    dialog.showModal();
    field?.focus({ preventScroll: true });
  });
  async function createInstead() {
    mode = 'create';
    await tick();
    field?.focus({ preventScroll: true });
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const kind = mode;
    const id = kind === 'create' ? crypto.randomUUID() : 'id' in action ? action.id : chosen;
    const hymn = 'hymn' in action ? action.hymn?.id : undefined;
    const title = normalized(name);
    const naming = kind === 'create' || kind === 'rename';
    if (naming && (!title || title.length > 80)) {
      error = 'nameRequired';
      field?.focus({ preventScroll: true });
      return;
    }
    busy = true;
    error = undefined;
    let rejected: 'nameTaken' | 'saveFailed' | undefined;
    try {
      const saved = await save((state) => {
        rejected = undefined;
        const list = state.playlists[id];
        if (kind !== 'create' && !list) { rejected = 'saveFailed'; return null; }
        if (naming && Object.values(state.playlists).some((entry) => entry.id !== id && compareName(entry.title) === compareName(title))) {
          rejected = 'nameTaken';
          return null;
        }
        const playlists = { ...state.playlists };
        switch (kind) {
          case 'create': playlists[id] = { id, title, hymns: hymn ? [hymn] : [] }; break;
          case 'rename': playlists[id] = { ...list, title }; break;
          case 'delete': delete playlists[id]; break;
          case 'add': playlists[id] = { ...list, hymns: hymn ? [...new Set([...list.hymns, hymn])] : list.hymns }; break;
        }
        return { ...state, playlists };
      });
      if (saved && !rejected) {
        result = { id, kind, hymn };
        dialog.close();
      } else {
        error = rejected ?? 'saveFailed';
        field?.focus({ preventScroll: true });
      }
    } finally { busy = false; }
  }
</script>

<dialog class="hymn-playlist-dialog" bind:this={dialog} aria-labelledby="hymn-playlist-title"
  oncancel={(event) => { if (busy) event.preventDefault(); }}
  onclose={() => onclose(result)}>
  <form onsubmit={submit} novalidate>
    <header><h2 id="hymn-playlist-title">{heading}</h2>
      {#if 'hymn' in action && action.hymn}<p class="muted">{action.hymn.title}</p>{/if}
    </header>
    {#if mode === 'create' || mode === 'rename'}
      <label class="field"><span>{t.playlistName}</span>
        <input bind:this={field} maxlength="80" bind:value={name} required aria-invalid={error === 'nameRequired' || error === 'nameTaken'}
          aria-describedby={error ? 'hymn-playlist-error' : undefined} oninput={() => { error = undefined; }}/>
      </label>
    {:else if mode === 'add'}
      <label class="field"><span>{t.playlists}</span><select bind:this={field} bind:value={chosen}>
        {#each Object.values(data.playlists) as list (list.id)}<option value={list.id}>{list.title}</option>{/each}
      </select></label>
      <button class="button plain playlist-create-in-picker" type="button" disabled={busy} onclick={createInstead}>{t.newPlaylist}</button>
    {:else if 'id' in action}
      <p class="playlist-delete-name">{data.playlists[action.id]?.title}</p>
      <p class="muted">{a.deleteExplain}</p>
    {/if}
    {#if error}<p id="hymn-playlist-error" role="alert" class="status error">{a[error]}</p>{/if}
    <footer>
      <button class="button outline" type="button" disabled={busy} onclick={() => dialog.close()}>{t.cancel}</button>
      <button class="button primary" type="submit" disabled={busy || mode === 'add' && !chosen}>
        {busy ? t.saving : mode === 'create' ? ('hymn' in action && action.hymn ? a.createAndAdd : a.create)
        : mode === 'rename' ? t.save : mode === 'delete' ? a.delete : a.add}
      </button>
    </footer>
  </form>
</dialog>
