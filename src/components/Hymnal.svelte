<script lang="ts">
  import { ChevronDown, ChevronUp, Headphones, ListPlus, Play } from '@lucide/svelte';
  import { audioPlayer } from '../audio/engine.svelte';
  import { audioCopy } from '../audio/copy';
  import { hymnRecordings } from '../audio/catalog';
  import { FileMusic, Heart, ListMusic, Maximize2, Music2, Pencil, Trash2, X } from '@lucide/svelte';
  import { Converter as toSimplified } from 'opencc-js/t2cn';
  import { Converter as toTraditional } from 'opencc-js/cn2t';
  import { onMount, onDestroy, tick, untrack } from 'svelte';
  import type { Language } from '../lib/profile';
  import type { ResourceCopy } from '../resources/copy';
  import { attachmentUrl, readAttachment } from '../resources/media';
  import type { Hymn, MediaChange, MediaKind, ResourceData } from '../resources/model';
  import type { ResourceChange } from '../platform/resources';
  import ResourceScore from './ResourceScore.svelte';
  import HymnPlaylistDialog, { type PlaylistAction } from './HymnPlaylistDialog.svelte';
  import { loadHymns } from '../resources/hymns';
  import { hymnalCopy } from '../resources/hymnal-copy';
  import Segmented from './Segmented.svelte';

  let { data, language, t, save, initial = '' }: { initial?: string; data: ResourceData; language: Language; t: ResourceCopy;
    save: (change: ResourceChange, media?: MediaChange[]) => Promise<boolean> } = $props();
  const simplified = toSimplified({ from: 't', to: 'cn' });
  const traditional = toTraditional({ from: 'cn', to: 't' });
  const searchKey = (value: string) => simplified(value.normalize('NFKC').toLowerCase());
  let bundled = $state.raw<Hymn[]>([]);
  let index = $derived([...bundled, ...Object.values(data.hymns)].map((h) => ({
    hymn: h, search: searchKey([h.title, h.author, h.number, ...(h.tags ?? []), ...h.verses].join(' ')),
  })));
  let failed = $state(false);
  let ready = $state(false);
  let search = $state('');
  let filter = $state('all');
  let edition = $state<'all' | 'en' | 'zh'>('all');
  let limit = $state(36);
  let selected = $state('');
  const historyKey = 'stillbrook:recent-hymns';
  let recent = $state.raw<string[]>([]);
  let followed = '';
  let recentHymns = $derived(recent.flatMap((id) => {
    const entry = index.find(({ hymn }) => hymn.id === id);
    return entry ? [entry.hymn] : [];
  }));
  let listRoot = $state<HTMLUListElement>();
  let playlistFilter = $state<HTMLSelectElement>();
  let hymnHeading = $state<HTMLHeadingElement>();
  let listPosition = 0;
  let listFocus = '';
  let viewTransition = 0;
  let editorPosition = 0;
  let playlistAction = $state<PlaylistAction>();
  let playlistNotice = $state(false);
  let overlayReturn: { button: HTMLElement; top: number; transition: number } | undefined;
  let bilingual = $state(false);
  let script = $state<'zh-Hans' | 'zh-Hant'>('zh-Hant');
  let size = $state(22);
  let dialog = $state<HTMLDialogElement>();
  let edit = $state<Hymn>();
  let lyricError = $state(false);
  let lyrics = $state('');
  let media = $state.raw<MediaChange[]>([]);
  let mediaError = $state(false);
  let saving = $state(false);
  let attachmentBusy = $state(false);
  let scoreVisible = $state(false);
  let audio = $state<string>();
  let assetGeneration = 0;
  let songList = $derived(data.playlists[filter]);
  let songsById = $derived(new Map(index.map((entry) => [entry.hymn.id, entry])));
  let playlistEntries = $derived((songList?.hymns ?? []).flatMap((id) => {
    const entry = songsById.get(id);
    return entry ? [entry] : [];
  }));
  let visible = $derived((songList ? playlistEntries : index).filter(({ hymn: row, search: text }) =>
    (filter !== 'favorites' || data.favorites.includes(row.id))
    && (filter !== 'personal' || !!data.hymns[row.id])
    && (edition === 'all' || (edition === 'en' ? row.language === 'en' : row.language !== 'en'))
    && searchKey(search).split(/\s+/).every((word) => text.includes(word))).map((row) => row.hymn));
  let hymn = $derived(index.find((item) => item.hymn.id === selected)?.hymn);
  let a = $derived(audioCopy(language));
  let h = $derived(hymnalCopy(language));
  let recordings = $derived(hymn ? hymnRecordings(hymn) : []);
  let playable = $derived((songList ? playlistEntries.map(({ hymn }) => hymn) : visible)
    .flatMap((row) => hymnRecordings(row).slice(0, 1)));
  let companion = $derived(index.find((item) => item.hymn.id === hymn?.related)?.hymn);

  onMount(() => {
    size = data.lyricsSize;
    script = language === 'zh-Hans' ? 'zh-Hans' : 'zh-Hant';
    try {
      const value: unknown = JSON.parse(localStorage.getItem(historyKey) ?? '[]');
      if (Array.isArray(value)) recent = value.filter((id): id is string => typeof id === 'string' && id.length <= 160).slice(0, 8);
    } catch { /* The Hymnal stays available without recent history. */ }
    void loadHymns().then((items) => { bundled = items; }).catch(() => { failed = true; }).finally(() => { ready = true; });
  });
  onDestroy(() => { viewTransition++; clearAssets(); });
  $effect(() => {
    const id = initial;
    if (id !== followed && index.some(({ hymn }) => hymn.id === id)) {
      followed = id;
      untrack(() => { void open(id); });
    } else if (!id) followed = '';
  });
  function saveRecent(ids: string[]) {
    recent = ids;
    try { localStorage.setItem(historyKey, JSON.stringify(recent)); } catch { /* History is optional. */ }
  }
  function title(row: Hymn) { return display(row.title, row); }
  function display(value: string, row: Hymn) { return row.language === 'en' || row.language === script ? value : script === 'zh-Hans' ? simplified(value) : traditional(value); }
  function clearAssets() {
    assetGeneration++;
    if (audio) URL.revokeObjectURL(audio);
    audio = undefined;
  }
  const restorePage = (top: number) => window.scrollTo({ top, behavior: 'instant' });
  async function open(id: string, remember = true) {
    if (id === selected && remember) return;
    if (id) saveRecent([id, ...recent.filter((value) => value !== id)].slice(0, 8));
    if (id && !selected && remember) { listPosition = window.scrollY; listFocus = id; }
    const transition = ++viewTransition;
    clearAssets(); scoreVisible = false; bilingual = false; selected = id; mediaError = false; playlistNotice = false;
    await tick();
    if (transition !== viewTransition) return;
    if (id) hymnHeading?.focus({ preventScroll: true });
    else if (listFocus) listRoot?.querySelector<HTMLElement>('[data-hymn="' + CSS.escape(listFocus) + '"]')?.focus({ preventScroll: true });
    restorePage(id ? 0 : listPosition);
  }
  function rememberOverlay(button: HTMLElement) { overlayReturn = { button, top: window.scrollY, transition: viewTransition }; }
  async function restoreOverlay() {
    const previous = overlayReturn;
    overlayReturn = undefined;
    if (!previous) return;
    await tick();
    if (previous.transition !== viewTransition) return;
    const target = previous.button.isConnected ? previous.button : playlistFilter;
    target?.focus({ preventScroll: true });
    restorePage(previous.top);
  }
  function playlists(action: PlaylistAction, button: HTMLElement) {
    playlistNotice = false;
    rememberOverlay(button);
    playlistAction = action;
  }
  function start(existing?: Hymn) {
    editorPosition = window.scrollY;
    if (!selected) listPosition = editorPosition;
    clearAssets();
    media = []; mediaError = false; lyricError = false;
    edit = existing ? { ...existing, attachments: { ...existing.attachments } }
      : { id: 'personal-' + crypto.randomUUID(), title: '', language: 'en', author: '', verses: [], attachments: {} };
    lyrics = existing?.verses.join('\n\n') ?? '';
    void tick().then(() => restorePage(0));
  }
  async function cancelEditor() {
    edit = undefined;
    await tick();
    restorePage(editorPosition);
  }
  async function audioFile() {
    if (!hymn?.attachments?.audio) return;
    const generation = assetGeneration;
    try {
      const { url } = await attachmentUrl(hymn.id, 'audio', hymn.attachments.audio.type);
      if (generation !== assetGeneration) { URL.revokeObjectURL(url); return; }
      if (audio) URL.revokeObjectURL(audio);
      audio = url;
    } catch { mediaError = true; }
  }
  async function importLyrics(file?: File) {
    if (!edit || !file) return;
    const id = edit.id;
    lyricError = false;
    try {
      if (!file.size || file.size > 102400) throw Error('lyrics-size');
      const value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()).trim();
      if (!value || value.length > 50000 || value.includes('\0')) throw Error('invalid-lyrics');
      if (edit?.id !== id) return;
      lyrics = value;
      if (!edit.title.trim()) edit.title = file.name.replace(/\.txt$/i, '').slice(0, 140);
    } catch { lyricError = true; }
  }
  async function pick(file: File | undefined, kind: MediaKind) {
    if (!edit || !file) return;
    const id = edit.id;
    attachmentBusy = true;
    try {
      const attachment = await readAttachment(file, kind);
      if (edit?.id !== id) return;
      edit.attachments = { ...edit.attachments, [kind]: attachment.file };
      const key = id + ':' + kind;
      media = [...media.filter((item) => item.key !== key), { key, data: attachment.data }];
      mediaError = false;
    } catch { mediaError = true; }
    finally { attachmentBusy = false; }
  }
  function detach(kind: MediaKind) {
    if (!edit) return;
    const key = edit.id + ':' + kind;
    delete edit.attachments?.[kind];
    media = [...media.filter((item) => item.key !== key), { key, data: null }];
    mediaError = false;
  }
  async function saveHymn(event: SubmitEvent) {
    event.preventDefault();
    if (!edit || saving || attachmentBusy) return;
    const item = { ...edit, title: edit.title.trim(), author: edit.author.trim(), verses: lyrics.trim().split(/\n\s*\n/).filter(Boolean) };
    if (!item.title || !item.verses.length) return;
    saving = true;
    try {
      if (await save((state) => ({ ...state, hymns: { ...state.hymns, [item.id]: item } }), media)) {
        edit = undefined; void open(item.id, false);
      }
    } finally { saving = false; }
  }
  async function removeHymn(item: Hymn) {
    if (!confirm(t.remove + ' “' + item.title + '”?')) return;
    if (await save((state) => {
      const hymns = { ...state.hymns };
      delete hymns[item.id];
      return { ...state, hymns, favorites: state.favorites.filter((id) => id !== item.id),
        playlists: Object.fromEntries(Object.entries(state.playlists).map(([id, list]) => [id, { ...list, hymns: list.hymns.filter((id) => id !== item.id) }])) };
    }, ['score', 'audio'].map((kind) => ({ key: item.id + ':' + kind, data: null })))) open('');
  }
  function favorite(id: string) {
    void save((state) => ({ ...state, favorites: state.favorites.includes(id) ? state.favorites.filter((item) => item !== id) : [...state.favorites, id] }));
  }
  function removeFromList(id: string, song: string) {
    if (!id) return;
    void save((state) => {
      const list = state.playlists[id];
      if (!list) return null;
      const hymns = list.hymns.filter((value) => value !== song);
      return { ...state, playlists: { ...state.playlists, [id]: { ...list, hymns } } };
    });
  }
  async function moveInList(id: string, song: string, direction: -1 | 1) {
    const focused = document.activeElement as HTMLElement | null;
    await save((state) => {
      const list = state.playlists[id];
      if (!list) return null;
      const current = list.hymns.indexOf(song);
      const next = current + direction;
      if (current < 0 || next < 0 || next >= list.hymns.length) return null;
      const hymns = [...list.hymns];
      [hymns[current], hymns[next]] = [hymns[next], hymns[current]];
      return { ...state, playlists: { ...state.playlists, [id]: { ...list, hymns } } };
    });
    await tick();
    if (focused && document.activeElement === document.body && (focused as HTMLButtonElement).disabled) {
      listRoot?.querySelector<HTMLElement>('[data-hymn="' + CSS.escape(song) + '"]')?.focus({ preventScroll: true });
    }
  }
</script>

{#snippet stanzas(row: Hymn)}
  <section lang={row.language === 'en' ? 'en' : script}>
    {#each row.verses as verse}
      {@const text = display(verse, row)}
      {@const stanza = /^(\d+)[.)]\s+/.exec(text)}
      <p class:numbered-stanza={!!stanza}>
        {#if stanza}<span class="hymn-stanza-number">{stanza[1]}.</span><span>{text.slice(stanza[0].length)}</span>
        {:else}{text}{/if}
      </p>
    {/each}
  </section>
{/snippet}

{#if edit}
  <form class="resource-editor" onsubmit={saveHymn}>
    <h2>{t.importHymn}</h2>
    <div class="resource-form-grid">
      <label class="field"><span>{t.title}</span><input required maxlength="140" bind:value={edit.title} /></label>
      <label class="field"><span>{t.author}</span><input maxlength="140" bind:value={edit.author} /></label>
      <label class="field"><span>{t.language}</span><select bind:value={edit.language}><option value="en">{t.en}</option><option value="zh-Hans">{t.simplified}</option><option value="zh-Hant">{t.traditional}</option></select></label>
      <label class="field"><span>{t.number}</span><input maxlength="30" bind:value={edit.number} /></label>
    </div>
    <label class="field"><span>{t.lyricFile}</span><input type="file" accept="text/plain,.txt" onchange={(event) => importLyrics(event.currentTarget.files?.[0])}/></label>
    {#if lyricError}<p role="alert">{t.lyricFileError}</p>{/if}
    <label class="field"><span>{t.verses}</span><textarea rows="8" required maxlength="50000" bind:value={lyrics}></textarea></label>
    {#each ['score','audio'] as kind}
      {@const type = kind === 'score' ? 'score' : 'audio'}
      <label class="field"><span>{type === 'score' ? t.sheet : t.audio}</span>
        <input type="file" disabled={attachmentBusy} accept={type === 'score' ? '.pdf,.png,.jpg,.jpeg,.gif' : '.mp3,.wav,.m4a,.ogg,.flac,.mid,.midi'} onchange={(event) => pick(event.currentTarget.files?.[0], type)} />
      </label>
      {#if edit.attachments?.[type]}<div class="resource-actions"><small>{edit.attachments[type]?.name}</small><button type="button" class="button plain" onclick={() => detach(type)}>{t.remove}</button></div>{/if}
    {/each}
    {#if mediaError}<p role="alert">{t.mediaError}</p>{/if}
    <div class="resource-actions"><button class="button primary" disabled={saving || attachmentBusy}>{saving ? t.saving : t.save}</button><button type="button" class="button outline" onclick={cancelEditor}>{t.cancel}</button></div>
  </form>
{:else if hymn}
  <article class="resource-reading hymn-detail">
    <header class="hymn-title">
      <button type="button" class="button plain hymn-back" onclick={() => open('')}>← {t.back}</button>
      <div class="hymn-title-line">
        <h2 tabindex="-1" bind:this={hymnHeading}>{title(hymn)}</h2>
        <button type="button" class="button plain icon-button hymn-heart" aria-label={data.favorites.includes(hymn.id) ? t.unfavorite : t.favorite}
          title={data.favorites.includes(hymn.id) ? t.unfavorite : t.favorite}
          aria-pressed={data.favorites.includes(hymn.id)} onclick={() => favorite(hymn!.id)}><Heart size={21} class="state-icon" aria-hidden="true" /></button>
      </div>
      <p class="muted">{[hymn.number, hymn.author].filter(Boolean).join(' · ')}</p>
    </header>
    <div class="resource-actions hymn-commands">
      <button type="button" class="button plain" onclick={(event) => { rememberOverlay(event.currentTarget); dialog?.showModal(); }}><Maximize2 size={16} />{t.present}</button>
      {#if hymn.score || hymn.attachments?.score}<button type="button" class="button plain" aria-haspopup="dialog"
        onclick={(event) => { rememberOverlay(event.currentTarget); scoreVisible = true; }}><FileMusic size={16}/>{h.viewScore}</button>{/if}
      <button type="button" class="button plain" aria-haspopup="dialog"
        onclick={(event) => { if (hymn) playlists({ kind: 'add', hymn: { id: hymn.id, title: title(hymn) } }, event.currentTarget); }}><ListPlus size={16}/>{t.addPlaylist}</button>
      {#if data.hymns[hymn.id]}<details class="hymn-personal-actions">
        <summary>{h.personalOptions}</summary>
        <div class="resource-actions">
          <button type="button" class="button plain" onclick={() => start(hymn)}>{t.edit}</button>
          <button type="button" class="button plain" onclick={() => removeHymn(hymn!)}>{t.remove}</button>
          {#if hymn.attachments?.audio}<button type="button" class="button plain" onclick={audioFile}>{t.audio}</button>{/if}
          {#if audio}<a class="button plain" href={audio} download={hymn.attachments?.audio?.name}>{hymn.attachments?.audio?.name}</a>{/if}
        </div>
      </details>{/if}
    </div>
    {#if recordings.length}
      <section class="hymn-recordings" aria-label={a.recordings}>
        <Headphones class="hymn-recordings-mark" size={17} aria-hidden="true"/>
        {#each recordings as track (track.id)}
          {@const kind = track.kind as 'instrumental' | 'vocal' | 'personal' | 'midi'}
          <div class="audio-actions">
            <button class="button outline" type="button" onclick={() => audioPlayer.load(track, [track])}><Play size={15}/>{a[kind]}</button>
            <button class="button plain icon-button" type="button" aria-label={a.playNext + ' · ' + a[kind]} title={a.playNext} onclick={() => audioPlayer.queueNext(track)}><ListPlus size={16}/></button>
          </div>
        {/each}
      </section>
    {/if}

    <details class="hymn-lyric-options">
      <summary>{h.lyricOptions}</summary>
      <div class="resource-actions">
        <label class="field"><span>{t.font} · {size}</span><input type="range" min="16" max="42" bind:value={size} onchange={() => save((state) => ({ ...state, lyricsSize: size }))}/></label>
        {#if hymn.language !== 'en' || companion}
          <Segmented label={t.chinese} value={script} options={[{ id: 'zh-Hant', label: t.traditional }, { id: 'zh-Hans', label: t.simplified }]}
            onchange={(value) => { script = value; }} />
        {/if}
        {#if companion}<label class="toggle"><input type="checkbox" bind:checked={bilingual} /> {t.bilingual}</label>{/if}
      </div>
    </details>
    {#if mediaError}<p role="alert">{t.mediaError}</p>{/if}
    {#if playlistNotice}<p class="resource-soft" role="status">{h.added}</p>{/if}
    {#if scoreVisible}
      <ResourceScore hymnId={hymn.id} title={title(hymn)} path={hymn.score} attachment={hymn.attachments?.score}
        portable={!!hymn.attachments?.score || !!hymn.rights?.startsWith('Public domain')} {language} {t}
        onclose={() => { scoreVisible = false; void restoreOverlay(); }}/>
    {/if}
    <div class="resource-lyrics" class:paired={bilingual && companion} style:--lyric-size={size + 'px'}>
      {@render stanzas(hymn)}
      {#if bilingual && companion}{@render stanzas(companion)}{/if}
    </div>
    {#if hymn.source}<details class="resource-details"><summary>{t.source}</summary><p>{hymn.rights}</p>{#each hymn.credits ?? [] as credit}<p>{credit}</p>{/each}<a href={hymn.source} target="_blank" rel="noreferrer">{t.source}</a></details>{/if}
    <dialog class="hymn-presentation" bind:this={dialog} aria-label={title(hymn)} onclose={restoreOverlay}>
      <div class="resource-section-head"><h2>{title(hymn)}</h2><button class="button outline icon-button" aria-label={t.close} onclick={() => dialog?.close()}><X size={20}/></button></div>
      <div class="resource-lyrics" class:paired={bilingual && companion} style:--lyric-size={Math.max(32, size + 9) + 'px'}>
        {@render stanzas(hymn)}
        {#if bilingual && companion}{@render stanzas(companion)}{/if}
      </div>
    </dialog>
  </article>
{:else}
  <div class="resource-actions resource-toolbar">
    <label class="field grow"><span>{t.searchHymns}</span><input type="search" bind:value={search} oninput={() => { limit = 36; }} /></label>
    <Segmented label={t.language} value={edition} options={[{ id: 'all', label: t.all }, { id: 'en', label: t.en }, { id: 'zh', label: t.chinese }]}
      onchange={(value) => { edition = value; limit = 36; }} />
    <button type="button" class="button outline" onclick={() => start()}><Music2 size={17} />{t.importHymn}</button>
  </div>
  {#if recentHymns.length && !search.trim()}
    <details class="recent-hymns">
      <summary>{h.recent}</summary>
      <div class="inline-actions">
        {#each recentHymns as row (row.id)}<button class="button plain" type="button" onclick={() => open(row.id)}>{title(row)}</button>{/each}
        <button class="button plain" type="button" onclick={() => saveRecent([])}>{h.clearRecent}</button>
      </div>
    </details>
  {/if}
  <div class="resource-actions resource-toolbar hymn-list-toolbar">
    <label class="field"><span>{t.playlists}</span><select bind:this={playlistFilter} bind:value={filter} onchange={() => { limit = 36; }}><option value="all">{t.all}</option><option value="favorites">{t.favorites}</option><option value="personal">{t.personal}</option>
      {#each Object.values(data.playlists) as list (list.id)}<option value={list.id}>{list.title}</option>{/each}</select></label>
    <button type="button" class="button outline" aria-haspopup="dialog" onclick={(event) => playlists({ kind: 'create' }, event.currentTarget)}><ListMusic size={17}/>{t.newPlaylist}</button>
    {#if data.playlists[filter]}
      <button type="button" class="button plain" aria-haspopup="dialog" onclick={(event) => playlists({ kind: 'rename', id: filter }, event.currentTarget)}><Pencil size={15}/>{h.rename}</button>
      <button type="button" class="button plain" aria-haspopup="dialog" onclick={(event) => playlists({ kind: 'delete', id: filter }, event.currentTarget)}><Trash2 size={15}/>{h.delete}</button>
    {/if}
  </div>
  {#if songList}<div class="hymn-playlist-heading"><h2>{songList.title}</h2><span>{h.hymnCount.replace('{count}', String(songList.hymns.length))}</span></div>{/if}
  {#if (filter === 'favorites' || songList) && playable.length}
    <button class="button outline" type="button" onclick={() => audioPlayer.load(playable[0], playable)}><Play size={15}/>{a.playList}</button>
  {/if}
  {#if failed}<p role="alert">{t.error}</p>{:else if !ready}<p role="status">{t.loading}</p>{/if}
  <ul class="resource-list" bind:this={listRoot}>
    {#each visible.slice(0, limit) as row (row.id)}
      <li>
        <button type="button" class="resource-row-button" data-hymn={row.id} onclick={() => open(row.id)}>
          <strong>{title(row)}</strong><small>{[row.number, row.author].filter(Boolean).join(' · ')}</small>
        </button>
        <div class="hymn-row-actions">
          <button class="button plain icon-button" type="button" aria-label={data.favorites.includes(row.id) ? t.unfavorite : t.favorite} aria-pressed={data.favorites.includes(row.id)} onclick={() => favorite(row.id)}><Heart size={19} class="state-icon" aria-hidden="true"/></button>
          {#if songList}
            {@const index = songList.hymns.indexOf(row.id)}
            <button type="button" class="button plain icon-button" aria-label={a.up + ' · ' + title(row)} title={a.up} disabled={index <= 0}
              onclick={() => moveInList(songList.id, row.id, -1)}><ChevronUp size={17} aria-hidden="true"/></button>
            <button type="button" class="button plain icon-button" aria-label={a.down + ' · ' + title(row)} title={a.down} disabled={index >= songList.hymns.length - 1}
              onclick={() => moveInList(songList.id, row.id, 1)}><ChevronDown size={17} aria-hidden="true"/></button>
            <button type="button" class="button plain icon-button" aria-label={t.remove + ' · ' + title(row)} title={t.remove}
              onclick={() => removeFromList(songList.id, row.id)}><X size={17} aria-hidden="true"/></button>
          {/if}
        </div>
      </li>
    {:else}
      {#if ready}<li class="resource-empty"><p>{search || edition !== 'all' ? t.empty : songList ? h.emptyPlaylist : t.none}</p></li>{/if}
    {/each}
  </ul>
  {#if visible.length > limit}<button class="button outline" onclick={() => { limit += 36; }}>{t.next} · {visible.length - limit}</button>{/if}
{/if}
{#if playlistAction}
  <HymnPlaylistDialog action={playlistAction} {data} {language} {t} {save}
    onclose={(result) => {
      playlistAction = undefined;
      if (result?.kind === 'create' && !result.hymn) { filter = result.id; search = ''; edition = 'all'; limit = 36; }
      if (result?.kind === 'delete' && filter === result.id) filter = 'all';
      if (result?.hymn && result.hymn === selected) playlistNotice = true;
      void restoreOverlay();
    }}/>
{/if}
