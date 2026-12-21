<script lang="ts">
  import { BookOpen, Plus } from '@lucide/svelte';
  import { Converter } from 'opencc-js/t2cn';
  import { onMount } from 'svelte';
  import { creatorCopy } from '../creator/copy';
  import { creatorLink } from '../creator/model';
  import { copyScripture } from '../bible/interaction';
  import { bibleCopy } from '../bible/copy';
  import { resolvePassage } from '../bible/passages';
  import { annotationKey, annotationsFrom, type AnnotationEdit } from '../bible/records';
  import { editionLanguage, formatPassage, verseKey, passageKey, type Passage } from '../bible/reference';
  import { translationLabels } from '../lib/i18n';
  import { translations, type Language, type Translation } from '../lib/profile';
  import { createBibleRepository, updateAnnotations, type BibleRecords, type BibleRepository } from '../platform/bible';
  import type { ResourceChange } from '../platform/resources';
  import { packages } from '../data/packages.svelte';
  import { themes } from '../resources/collections';
  import type { ResourceCopy } from '../resources/copy';
  import { localize, toPassage, type Collection, type ResourceData } from '../resources/model';
  import ScriptureStudy from './ScriptureStudy.svelte';

  let { data, language, primary, t, save, initial = '' }: { initial?: string; data: ResourceData; language: Language; primary: Translation; t: ResourceCopy;
    save: (change: ResourceChange) => Promise<boolean> } = $props();
  const simplify = Converter({ from: 't', to: 'cn' });
  const key = (text: string) => simplify(text.normalize('NFKC').toLowerCase());
  let query = $state('');
  let personal = $state(false);
  let selected = $state('');
  let editor = $state(false);
  let title = $state('');
  let refs = $state('');
  let invalid = $state(false);
  let passage = $state.raw<Passage>();
  let text = $state('');
  let open = $state(false);
  let busy = $state(false);
  let error = $state(false);
  let copied = $state(false);
  let translation = $state<Translation>('web');
  let repository: BibleRepository | undefined;
  let records = $state.raw<BibleRecords>({});
  let b = $derived(bibleCopy(language));
  let annotation = $derived(passage ? annotationsFrom(records).find((item) => annotationKey(item) === annotationKey(passage!)) : undefined);
  let list = $derived([...[...themes, ...packages.collections].map((item) => ({ ...item, title: localize(item.title, language), search: item.title.join(' ') })),
    ...Object.values(data.collections).map((item) => ({ ...item, search: item.title }))]);
  $effect(() => { selected = initial; passage = undefined; });
  let collection = $derived(list.find((item) => item.id === selected));
  let filtered = $derived(list.filter((item) => (!personal || data.collections[item.id]) &&
    key(item.search + ' ' + item.passages.map((range) => formatPassage(range, language)).join(' ')).includes(key(query.trim()))));

  onMount(() => {
    void packages.initialize().catch(() => {});
    translation = primary;
    void createBibleRepository().then(async (repo) => { repository = repo; records = await repo.load(); }).catch(() => { error = true; });
  });
  $effect(() => {
    if (!passage) return;
    const target = passage, choice = translation;
    let active = true;
    text = '';
    open = false;
    error = false;
    void resolvePassage(target, choice, language).then((payload) => {
      if (active) { text = payload.text; open = true; }
    }).catch(() => { if (active) { error = true; open = true; } });
    return () => { active = false; };
  });
  function edit(item?: Collection) {
    editor = true; title = item?.title ?? ''; invalid = false;
    refs = item?.passages.map((entry) => formatPassage(entry, language)).join('\n') ?? '';
  }
  async function commit(event: SubmitEvent) {
    event.preventDefault();
    try {
      const values = refs.trim().split(/\r?\n/).filter((entry) => entry.trim()).map((entry) => toPassage(entry.trim()));
      const passages = [...new Map(values.map((entry) => [passageKey(entry), entry])).values()];
      if (!title.trim() || !passages.length || passages.length > 100) throw Error('collection');
      const id = selected && data.collections[selected] ? selected : 'personal-' + crypto.randomUUID();
      const item = { id, title: title.trim(), passages };
      if (await save((state) => ({ ...state, collections: { ...state.collections, [id]: item } }))) { editor = false; selected = id; passage = undefined; }
    } catch { invalid = true; }
  }
  async function mark(edit: AnnotationEdit) {
    if (!repository || !passage || busy) return 'error' as const;
    busy = true;
    try {
      const result = await repository.annotate(passage, edit);
      records = updateAnnotations(records, result);
      return result.conflict ? 'conflict' as const : 'saved' as const;
    } catch { error = true; return 'error' as const; }
    finally { busy = false; }
  }
  function remove() {
    const id = selected;
    if (!collection || !confirm(t.remove + ' “' + collection.title + '”?')) return;
    void save((state) => { const collections = { ...state.collections }; delete collections[id]; return { ...state, collections }; })
      .then((ok) => { if (ok) { selected = ''; passage = undefined; } });
  }
</script>
{#if editor}
  <form class="resource-editor" onsubmit={commit}>
    <h2>{selected ? t.edit : t.newCollection}</h2>
    <label class="field"><span>{t.title}</span><input required maxlength="90" bind:value={title}/></label>
    <label class="field"><span>{t.references}</span><textarea required rows="7" maxlength="18000" bind:value={refs}></textarea></label>
    <p class="muted">{t.referenceHelp}</p>
    {#if invalid}<p role="alert">{t.invalid}</p>{/if}
    <div class="resource-actions"><button class="button primary">{t.save}</button><button type="button" class="button outline" onclick={() => { editor = false; }}>{t.cancel}</button></div>
  </form>
{:else if collection}
  <div class="resource-actions"><button class="button plain" onclick={() => { selected = ''; passage = undefined; }}>← {t.back}</button></div>
  <div class="resource-section-head"><h2>{collection.title}</h2>{#if data.collections[selected]}<div class="resource-actions"><button class="button plain" onclick={() => edit(data.collections[selected])}>{t.edit}</button><button class="button plain" onclick={remove}>{t.remove}</button></div>{/if}</div>
  <label class="field resource-compact-select"><span>{t.translation}</span><select bind:value={translation}>{#each translations as edition}<option value={edition}>{translationLabels[edition]}</option>{/each}</select></label>
  <ul class="resource-list collection-passages">
    {#each collection.passages as range (passageKey(range))}
      <li><button class="resource-row-button" aria-expanded={passage && passageKey(passage) === passageKey(range)} onclick={() => { passage = range; copied = false; }}><BookOpen size={17} aria-hidden="true"/><strong>{formatPassage(range, language)}</strong></button>
        <div class="resource-actions"><a class="button plain" href={'#/bible/' + verseKey(range.first)}>{t.openBible}</a>
          <a class="button plain" href={creatorLink(range, translation)}>{creatorCopy(language).open}</a></div></li>
    {/each}
  </ul>
  {#if passage}
    <div class="resource-passage collection-preview">
      <h3>{formatPassage(passage, language)}</h3>
      {#if error}<p role="alert">{t.error}</p>
      {:else if !open}<p role="status">{t.loading}</p>
      {:else if !text}<p>{t.noPassage}</p>
      {:else}<blockquote lang={editionLanguage[translation]}>{text}</blockquote>{/if}
      {#if copied}<p role="status">{b.copied}</p>{/if}
      <ScriptureStudy {passage} {annotation} hasHighlight={!!annotation?.color} bilingual={false} {language} edition={translation} t={b} {busy}
        onclose={() => { passage = undefined; }} onrange={(range) => { passage = range; }} onupdate={mark}
        onopen={(range) => { location.hash = '#/bible/' + verseKey(range.first); }}
        oncopy={(style) => { if (passage && text) void copyScripture(passage, [translation], language, style === 'numbered').then(() => { copied = true; }).catch(() => { error = true; }); }}/>
    </div>
  {/if}
{:else}
  <div class="resource-actions resource-toolbar">
    <label class="field grow"><span>{t.searchCollections}</span><input type="search" bind:value={query}/></label>
    <label class="toggle"><input type="checkbox" bind:checked={personal}/> {t.personal}</label>
    <button class="button outline" onclick={() => edit()}><Plus size={17}/>{t.newCollection}</button>
  </div>
  <ul class="resource-list">
    {#each filtered as item (item.id)}
      <li><button class="resource-row-button" onclick={() => { selected = item.id; passage = undefined; }}><strong>{item.title}</strong></button><span class="muted">{item.passages.length}</span></li>
    {:else}<li class="resource-empty">{t.empty}</li>{/each}
  </ul>
{/if}
