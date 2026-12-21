<script lang="ts">
  import { checkpointBeforeRestart, trackWork } from '../data/restart-work';
  import './creator.css';
  import { Check, ChevronDown, Clipboard, Download, ImagePlus, Redo2, Save, SlidersHorizontal, Undo2, X } from '@lucide/svelte';
  import { onMount, untrack } from 'svelte';
  import { creatorCopy } from '../creator/copy';
  import { assetTitle } from '../creator/asset-title';
  import { applyTemplate, defaults, dimensions, formats, initialDesign, routePassage, templates, validDimensions, type Design, type Format, type Template } from '../creator/model';
  import { designs, importBackground, loadAssets, saveDesign, selectBackdrop, writeExport, type ArtAsset, type SavedDesign } from '../creator/library';
  import { encode, render } from '../creator/render';
  import { type VerseLayer } from '../creator/layout';
  import { editionLanguage, formatPassage, parseReference } from '../bible/reference';
  import { chaptersIn, imageScripture } from '../creator/scripture';
  import { translations, type Settings, type Translation } from '../lib/profile';
  import Segmented from '../components/Segmented.svelte';

  let { settings }: { settings: Settings } = $props();
  const editions: Record<Translation, string> = {
    web: 'World English Bible (WEB)', bsb: 'Berean Standard Bible (BSB)', kjv: 'King James Version (KJV)',
    cuvs: '简体新标点和合本 (CUV)', cuvt: '繁體新標點和合本 (CUV)',
  };
  const draftKey = 'stillbrook:creator:draft:v1';
  function readDraft(): { design?: unknown; id?: string; name?: string } {
    try {
      const value = JSON.parse(localStorage.getItem(draftKey) ?? 'null');
      return value && typeof value === 'object' ? ('design' in value ? value : { design: value }) : {};
    } catch { return {}; }
  }
  const savedDraft = readDraft();
  function boot() {
    const draft = savedDraft.design;
    const initial = initialDesign(draft);
    if (!draft && editionLanguage[settings.primary] !== 'en') {
      initial.mode = 'chinese'; initial.chinese = settings.primary;
    } else if (!draft) initial.english = settings.primary;
    return initial;
  }
  let design = $state.raw<Design>(untrack(boot));
  let copy = $derived(creatorCopy(settings.language));
  let photoTitle = $derived((asset: ArtAsset) => assetTitle(settings.language, asset.title, asset.zh));
  let reference = $state('');
  let invalid = $state(false);
  let customWidth = $state(1080), customHeight = $state(1350);
  let badSize = $state(false);
  let previous = $state.raw<Design[]>([]), future = $state.raw<Design[]>([]);
  let gesture: Design | undefined;
  let assets = $state.raw<ArtAsset[]>([]);
  let saved = $state.raw<SavedDesign[]>([]);
  let savedId = $state<string | undefined>(savedDraft.id);
  let savedName = $state(savedDraft.name ?? '');
  let naming = $state(false);
  let newCopy = $state(false);
  let saving = $state(false);
  let draftOk = $state(false);
  let message = $state<'saved' | 'storage' | 'importError' | 'exported' | 'copied' | 'exportError' | 'copyError'>();
  let backdrop = $state.raw<HTMLImageElement>();
  let photoFailed = $state(false), photoPending = $state(true);
  let layers = $state.raw<VerseLayer[]>([]);
  let versesPending = $state(true);
  let versesError = $state<'loadIssue' | 'missing' | 'long'>();
  let overflow = $state(false);
  let canvas = $state<HTMLCanvasElement>();
  let inspector: HTMLElement;
  let previewed = $state.raw<Design>();
  const templateIds = Object.keys(templates) as Template[];
  const formatIds: Format[] = ['square', 'portrait', 'landscape', 'phone', 'desktop', 'uhd', 'custom'];
  let gallery: HTMLDialogElement;
  let picker: HTMLInputElement;
  let group = $state<ArtAsset['group'] | 'all'>('all');
  let mime = $state<'image/png' | 'image/jpeg'>('image/png');
  let working = $state(false);
  let importBusy = $state(false);
  let drag: { y: number; value: number } | undefined;

  let asset = $derived(assets.find((item) => item.id === design.background));
  let backgroundId = $derived(design.background);
  let artSize = $derived(dimensions(design));
  let ready = $derived(previewed === design && !photoPending && !photoFailed && !versesPending && !versesError && !overflow && layers.length > 0);
  let selectionKey = $derived(JSON.stringify([design.passage, design.mode, design.english, design.chinese, design.chineseFirst]));
  const groups: ArtAsset['group'][] = ['lakes','mountains','forests','meadows','rivers','sunsets','coast','clouds','textures','devotional'];

  function remember(value: Design) { previous = [...previous.slice(-69), value]; future = []; }
  function flush() { if (gesture) { if (gesture !== design) remember(gesture); gesture = undefined; } }
  function set(patch: Partial<Design>) {
    flush(); remember(design); design = { ...design, ...patch };
  }
  function setSlider(key: keyof Design, value: number | string) {
    if (!gesture) gesture = design;
    design = { ...design, [key]: value };
  }
  function undo() {
    flush();
    const item = previous.at(-1);
    if (!item) return;
    future = [design, ...future]; previous = previous.slice(0, -1); design = item; syncFields();
  }
  function redo() {
    if (!future.length) return;
    previous = [...previous, design]; design = future[0]; future = future.slice(1); syncFields();
  }
  function syncFields() {
    reference = formatPassage(design.passage, settings.language);
    customWidth = design.width; customHeight = design.height; invalid = badSize = false;
  }
  function persist() {
    try { localStorage.setItem(draftKey, JSON.stringify({ design, id: savedId, name: savedName })); draftOk = true; }
    catch { draftOk = false; message = 'storage'; }
  }
  async function refreshDesigns() {
    try {
      saved = await designs();
      if (savedId && !saved.some((item) => item.id === savedId)) {
        savedId = undefined;
        savedName = '';
      }
    } catch { message = 'storage'; }
  }
  function follow() {
    const entry = routePassage(location.hash);
    if (entry) {
      const edition = entry.edition;
      savedId = undefined;
      savedName = '';
      naming = false;
      set({ passage: entry.passage, ...(edition && (editionLanguage[edition] === 'en'
        ? { english: edition, mode: design.mode === 'both' ? 'both' : 'english' }
        : { chinese: edition, mode: design.mode === 'both' ? 'both' : 'chinese' })) });
      history.replaceState(null, '', '#/creator');
    }
    syncFields();
  }
  onMount(() => {
    follow();
    void loadAssets().then((items) => { assets = items; }).catch(() => { photoPending = false; photoFailed = true; });
    void refreshDesigns();
    window.addEventListener('pagehide', persist);
    const stopCheckpoint = checkpointBeforeRestart(() => {
      persist();
      if (!draftOk) throw Error('update-snapshot-failed');
    });
    return () => {
      stopCheckpoint();
      window.removeEventListener('pagehide', persist);
      persist();
      if (canvas) canvas.width = canvas.height = 1;
    };
  });
  $effect(() => {
    const snapshot = design;
    const timer = window.setTimeout(() => { if (design === snapshot) persist(); }, 220);
    return () => window.clearTimeout(timer);
  });
  $effect(() => {
    const id = backgroundId, all = assets;
    if (!all.length) return;
    let active = true;
    photoPending = true; photoFailed = false;
    void selectBackdrop(id, all).then((image) => { if (active) backdrop = image; })
      .catch(() => { if (active) photoFailed = true; }).finally(() => { if (active) photoPending = false; });
    return () => { active = false; };
  });

  $effect(() => {
    if (!selectionKey) return;
    const selected = untrack(() => design);
    let active = true;
    versesPending = true; versesError = undefined;
    void (async () => {
      const order = selected.mode === 'both'
        ? selected.chineseFirst ? [selected.chinese, selected.english] : [selected.english, selected.chinese]
        : [selected.mode === 'chinese' ? selected.chinese : selected.english];
      const chapters = chaptersIn(selected.passage);
      if (!chapters) { if (active) versesError = 'long'; return; }
      const list = await Promise.all(order.map((edition) => imageScripture(selected.passage, edition, editions[edition], chapters)));
      if (list.some((layer) => !layer.text)) { if (active) versesError = 'missing'; return; }
      await Promise.all([
        document.fonts.load('400 40px "Studio Sans"'),
        ...list.map((line) => document.fonts.load('400 40px "' +
          (line.chinese ? (line.language === 'zh-Hant' ? 'Studio TC' : 'Studio SC') : 'Studio Serif') + '"', line.text)),
      ]);
      if (active) layers = list;
    })().catch(() => { if (active) versesError = 'loadIssue'; }).finally(() => { if (active) versesPending = false; });
    return () => { active = false; };
  });
  $effect(() => {
    const target = canvas, image = backdrop, content = layers, snapshot = design, credit = asset;
    if (!target || photoPending || photoFailed || versesPending || versesError || !content.length) return;
    const frame = requestAnimationFrame(() => {
      overflow = render(target, snapshot, content, image, true, credit).overflow;
      previewed = snapshot;
    });
    return () => cancelAnimationFrame(frame);
  });

  function chooseReference(event: SubmitEvent) {
    event.preventDefault();
    const edition = design.mode === 'chinese' ? design.chinese : design.english;
    const range = parseReference(reference, edition, true);
    invalid = !range;
    if (range) { set({ passage: range }); syncFields(); }
  }
  function resize() {
    badSize = !validDimensions(customWidth, customHeight);
    if (!badSize) set({ width: customWidth, height: customHeight, format: 'custom' });
  }
  function template(id: Template) {
    flush(); remember(design); design = applyTemplate(design, id);
  }
  function chooseAsset(id: string) {
    set({ background: id, zoom: 100, panX: 50, panY: 50, fit: 'cover' });
    gallery.close();
  }
  async function importPhoto(file?: File) {
    if (!file || importBusy) return;
    importBusy = true; message = undefined;
    try { chooseAsset(await importBackground(file)); persist(); }
    catch { message = 'importError'; }
    finally { importBusy = false; picker.value = ''; }
  }
  async function saveNamed(event: SubmitEvent) {
    event.preventDefault();
    const name = savedName.trim();
    if (!name || saving) return;
    saving = true;
    try {
      const id = newCopy || !savedId ? crypto.randomUUID() : savedId;
      await trackWork(saveDesign({ id, name, design, at: Date.now() }));
      savedId = id; naming = false; message = 'saved'; persist(); await refreshDesigns();
    } catch { message = 'storage'; }
    finally { saving = false; }
  }
  function openSaved(id: string) {
    const record = saved.find((item) => item.id === id);
    if (!record) return;
    flush(); remember(design); design = initialDesign(record.design);
    savedId = id; savedName = record.name; syncFields();
  }
  function exportArt(type: typeof mime) {
    const image = document.createElement('canvas');
    const result = render(image, design, layers, backdrop, false, asset);
    if (result.overflow) { image.width = image.height = 1; throw Error('overflow'); }
    return encode(image, type, design.jpeg / 100).finally(() => { image.width = image.height = 1; });
  }
  async function exportFile() {
    if (!ready || working) return;
    working = true; message = undefined;
    try {
      const ref = design.passage.first;
      const name = 'stillbrook-' + ref.book.toLowerCase() + '-' + ref.chapter + '-' + ref.verse + (mime === 'image/png' ? '.png' : '.jpg');
      if (await writeExport(await exportArt(mime), name)) message = 'exported';
    } catch { message = 'exportError'; }
    finally { working = false; }
  }
  async function copyPng() {
    if (!ready || working) return;
    working = true; message = undefined;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': exportArt('image/png') })]);
      message = 'copied';
    } catch { message = 'copyError'; }
    finally { working = false; }
  }
  function key(event: KeyboardEvent) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey ||
      (event.target instanceof HTMLElement && (event.target.matches('input, textarea, select') || event.target.isContentEditable))) return;
    if (event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); }
    else if (event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); }
  }
</script>

<svelte:window onhashchange={follow} onkeydown={key}/>

{#snippet range(key: 'zoom'|'panX'|'panY'|'x'|'y'|'size'|'chineseSize'|'spacing'|'gradient'|'jpeg', min: number, max: number, step = 1)}
  <div class="creator-range">
    <label class="field"><span>{key === 'jpeg' ? copy.quality : copy[key]} <output aria-hidden="true">{design[key]}{key === 'size' || key === 'chineseSize' ? '' : '%'}</output></span>
      <input type="range" aria-label={key === 'jpeg' ? copy.quality : copy[key]} {min} {max} {step} value={design[key]} oninput={(event) => setSlider(key, Number(event.currentTarget.value))}
        onchange={flush} onblur={flush}/>
    </label>
    <button class="button plain creator-reset" aria-label={copy.reset + ' ' + (key === 'jpeg' ? copy.quality : copy[key])}
      onclick={() => set({ [key]: defaults[key] })} type="button">{copy.reset}</button>
  </div>
{/snippet}

<div class="creator-page">
  <header class="creator-header">
    <div><h1>{copy.studio}</h1></div>
    <div class="creator-actions">
      <button class="button plain icon-button" aria-label={copy.undo} title={copy.undo} disabled={!previous.length} onclick={undo}><Undo2 size={19}/></button>
      <button class="button plain icon-button" aria-label={copy.redo} title={copy.redo} disabled={!future.length} onclick={redo}><Redo2 size={19}/></button>
      <button class="button outline" onclick={() => { newCopy = false; naming = true; }}><Save size={16} aria-hidden="true"/><span>{copy.save}</span></button>
      <button class="button primary" disabled={!ready || working} onclick={exportFile}><Download size={17}/>{copy.download}</button>
    </div>
  </header>
  {#if naming}
    <form class="creator-name" onsubmit={saveNamed}>
      <label class="field"><span>{copy.createName}</span><input required maxlength="90" bind:value={savedName}/></label>
      {#if savedId}<label class="creator-check"><input type="checkbox" bind:checked={newCopy}/>{copy.saveAs}</label>{/if}
      <button class="button primary" disabled={saving}>{copy.save}</button>
      <button class="button plain" type="button" onclick={() => { naming = false; }}>{copy.cancel}</button>
    </form>
  {/if}
  {#if message}<p class="status" class:error={['storage','importError','exportError','copyError'].includes(message)}
    role={['storage','importError','exportError','copyError'].includes(message) ? 'alert' : 'status'}>{copy[message]}</p>{/if}

  <div class="creator-workspace">
    <section class="creator-stage" aria-label={copy.preview} aria-busy={photoPending || versesPending}>
      <div class="creator-preview-head"><span>{copy.preview}</span><small>{artSize[0]} × {artSize[1]}</small></div>
      <div class="creator-frame" style:--creator-ratio={previewed ? dimensions(previewed)[0] / dimensions(previewed)[1] : artSize[0] / artSize[1]}>
        <canvas bind:this={canvas} aria-label={copy.preview} aria-describedby="creator-preview-description"></canvas>
        <div class="creator-drag" role="slider" tabindex="0" aria-label={copy.y} aria-valuemin="0" aria-valuemax="100" aria-valuenow={design.y}
          onkeydown={(event) => {
            const delta = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -5 : event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 5 : 0;
            if (!delta && event.key !== 'Home' && event.key !== 'End') return;
            event.preventDefault();
            set({ y: event.key === 'Home' ? 0 : event.key === 'End' ? 100 : Math.max(0, Math.min(100, design.y + delta)) });
          }}
          onpointerdown={(event) => { if (event.pointerType === 'touch' || event.button !== 0) return;
            drag = { y: event.clientY, value: design.y }; event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onpointermove={(event) => { if (drag) setSlider('y', Math.max(0, Math.min(100, Math.round(drag.value + (event.clientY - drag.y) / 2)))); }}
          onpointerup={() => { drag = undefined; flush(); }} onpointercancel={() => { drag = undefined; flush(); }}></div>
      </div>
      <div class="sr-only" id="creator-preview-description">
        {#each layers as layer}<p lang={layer.language}>{layer.text} {layer.reference}</p>{/each}
      </div>
      {#if versesError || overflow || photoFailed}
        <p class="creator-preview-status" role="alert">{versesError ? copy[versesError] : overflow ? copy.long : copy.backgroundError}</p>
      {:else if versesPending || photoPending}<p class="creator-preview-status" role="status">{copy.loading}</p>{/if}
      <div class="creator-export">
        <Segmented label={copy.exportFormat} value={mime} options={[{ id: 'image/png', label: 'PNG' }, { id: 'image/jpeg', label: 'JPEG' }]}
          onchange={(value) => { mime = value; }} />
        <button class="button plain" disabled={!ready || working} onclick={copyPng}><Clipboard size={16}/>{copy.clipboard}</button>
        <button class="button plain creator-edit-jump" onclick={() => { inspector.scrollIntoView({ block: 'start' }); inspector.focus({ preventScroll: true }); }}>
          <SlidersHorizontal size={16}/>{copy.editImage}
        </button>
        {#if mime === 'image/jpeg'}<div class="creator-quality">{@render range('jpeg', 55, 99)}</div>{/if}
      </div>
    </section>

    <aside class="creator-controls" aria-label={copy.editImage} tabindex="-1" bind:this={inspector}>
      <section class="creator-panel">
        <h2>{copy.passage}</h2>
        <form class="creator-reference" onsubmit={chooseReference}>
          <label class="field"><span class="sr-only">{copy.reference}</span><input bind:value={reference} aria-invalid={invalid} maxlength="140" placeholder={settings.language === 'en' ? 'Psalm 23:1–3' : assetTitle(settings.language, '', '诗篇 23:1–3')}/></label>
          <button class="button outline" type="submit" aria-label={copy.select} title={copy.select}><Check size={19}/></button>
        </form>
        {#if invalid}<p class="field-help" role="alert">{copy.invalid}</p>{/if}
        <Segmented label={copy.mode} value={design.mode}
          options={[{ id: 'english', label: copy.english }, { id: 'chinese', label: copy.chinese }, { id: 'both', label: copy.both }]}
          onchange={(mode) => set({ mode })} />
        <div class="creator-fields creator-editions">
          {#if design.mode !== 'chinese'}<label class="field"><span>{copy.englishEdition}</span><select value={design.english} onchange={(event) => set({ english: event.currentTarget.value as Translation })}>
            {#each translations.filter((value) => editionLanguage[value] === 'en') as edition}<option value={edition}>{editions[edition]}</option>{/each}
          </select></label>{/if}
          {#if design.mode !== 'english'}<label class="field"><span>{copy.chineseEdition}</span><select value={design.chinese} onchange={(event) => set({ chinese: event.currentTarget.value as Translation })}>
            <option value="cuvs">{editions.cuvs}</option><option value="cuvt">{editions.cuvt}</option>
          </select></label>{/if}
        </div>
        {#if design.mode === 'both'}<label class="creator-check"><input type="checkbox" checked={design.chineseFirst}
          onchange={(event) => set({ chineseFirst: event.currentTarget.checked })}/>{copy.chineseFirst}</label>{/if}
      </section>
      <section class="creator-panel">
        <h2>{copy.background}</h2>
        <div class="creator-background-select">
          <button class="button outline creator-image-button" onclick={() => gallery.showModal()}>
            {#if asset}<img src={asset.thumb} alt=""/>{:else}<ImagePlus size={19}/>{/if}
            <span>{copy.gallery}</span><ChevronDown size={15}/>
          </button>
          <button class="button plain icon-button" aria-label={copy.personal} title={copy.personal} disabled={importBusy} onclick={() => picker.click()}><ImagePlus size={20}/></button>
          <input type="file" class="sr-only" tabindex="-1" aria-hidden="true" accept="image/jpeg,image/png,image/webp" bind:this={picker}
            onchange={(event) => importPhoto(event.currentTarget.files?.[0])}/>
        </div>
        <fieldset class="creator-choices">
          <legend>{copy.templates}</legend>
          <div class="creator-templates">
            {#each templateIds as id (id)}
              {@const theme = applyTemplate(defaults, id)}
              {@const tile = assets.find((item) => item.id === theme.background)}
              <button class="button plain creator-template" type="button" data-template={id} aria-pressed={design.template === id} onclick={() => template(id)}>
                <span class="creator-template-sample" style:--sample-color={theme.color} style:--sample-image={tile ? 'url(' + tile.thumb + ')' : 'none'} aria-hidden="true">Aa</span>
                {copy[id]}{#if design.template === id}<Check size={13} aria-hidden="true"/>{/if}
              </button>
            {/each}
          </div>
        </fieldset>
      </section>
      <details class="creator-panel creator-details" open>
        <summary>{copy.format}<ChevronDown size={15} aria-hidden="true"/></summary>
        <fieldset class="creator-choices">
          <legend class="sr-only">{copy.format}</legend>
          <div class="creator-formats">
            {#each formatIds as id (id)}
              <button class="button plain" type="button" data-format={id} aria-pressed={design.format === id} onclick={() => set({ format: id })}>
                <span>{copy[id]}</span>
                {#if design.format === id}<Check size={13} aria-hidden="true"/>{/if}
              </button>
            {/each}
          </div>
        </fieldset>
        {#if design.format === 'custom'}
          <div class="creator-fields"><label class="field"><span>{copy.width}</span><input type="number" min="480" max="4096" bind:value={customWidth} onchange={resize}/></label>
            <label class="field"><span>{copy.height}</span><input type="number" min="480" max="4096" bind:value={customHeight} onchange={resize}/></label></div>
          {#if badSize}<p class="field-help" role="alert">{copy.invalidSize}</p>{/if}
        {/if}
      </details>
      <details class="creator-panel creator-details">
        <summary>{copy.focus}<ChevronDown size={15} aria-hidden="true"/></summary>
        <Segmented label={copy.fitMode} value={design.fit}
          options={[{ id: 'cover', label: copy.cover }, { id: 'contain', label: copy.contain }]}
          onchange={(fit) => set({ fit })} />
        {@render range('zoom', 100, 250)}{@render range('panX', 0, 100)}{@render range('panY', 0, 100)}
      </details>
      <details class="creator-panel creator-details">
        <summary>{copy.layout}<ChevronDown size={15} aria-hidden="true"/></summary>
        <Segmented label={copy.alignment} value={design.align}
          options={[{ id: 'left', label: copy.left }, { id: 'center', label: copy.center }, { id: 'right', label: copy.right }]}
          onchange={(align) => set({ align })} />
        <label class="field creator-color"><span>{copy.textColor}</span><input type="color" value={design.color} oninput={(event) => setSlider('color', event.currentTarget.value)} onchange={flush}/></label>
        {@render range('x',0,100)}{@render range('y',0,100)}
        {#if design.mode !== 'chinese'}<Segmented label={copy.latinFont} value={design.latinFont}
          options={[{ id: 'serif', label: copy.serif }, { id: 'sans', label: copy.sans }]} onchange={(latinFont) => set({ latinFont })} />{/if}
        {#if design.mode !== 'english'}<Segmented label={copy.chineseFont} value={design.chineseFont}
          options={[{ id: 'sans', label: copy.sans }, { id: 'serif', label: copy.serif }]} onchange={(chineseFont) => set({ chineseFont })} />{/if}
        {#if design.mode !== 'chinese'}{@render range('size',36,125)}{/if}
        {#if design.mode !== 'english'}{@render range('chineseSize',36,125)}{/if}
        {@render range('spacing',115,185)}
      </details>
      <details class="creator-panel creator-details">
        <summary>{copy.advanced}<ChevronDown size={15} aria-hidden="true"/></summary>
        <Segmented label={copy.referenceStyle} value={design.reference}
          options={[{ id: 'small', label: copy.small }, { id: 'classic', label: copy.classic }, { id: 'bold', label: copy.bold }]}
          onchange={(reference) => set({ reference })} />
        <Segmented label={copy.tintMode} value={design.overlayColor}
          options={[{ id: '#000000', label: copy.dim }, { id: '#ffffff', label: copy.light }]}
          onchange={(overlayColor) => set({ overlayColor })} />
        <div class="creator-range"><label class="field"><span>{copy.overlay} <output aria-hidden="true">{design.overlay}%</output></span>
          <input type="range" aria-label={copy.overlay} min="0" max="80" value={design.overlay} oninput={(event) => setSlider('overlay', Number(event.currentTarget.value))} onchange={flush} onblur={flush}/>
        </label><button class="button plain creator-reset" aria-label={copy.reset + ' ' + copy.overlay} onclick={() => set({ overlay: defaults.overlay })}>{copy.reset}</button></div>
        {@render range('gradient',0,85)}
        <label class="creator-check"><input type="checkbox" checked={design.shadow} onchange={(event) => set({ shadow: event.currentTarget.checked })}/>{copy.shadow}</label>
        <button class="button outline" onclick={() => template(design.template)}>{copy.restore}</button>
      </details>
      {#if saved.length}<section class="creator-panel"><label class="field"><span>{copy.designs}</span><select value={savedId ?? ''} onchange={(event) => openSaved(event.currentTarget.value)}>
        <option value="">—</option>{#each saved as item (item.id)}<option value={item.id}>{item.name}</option>{/each}
      </select></label></section>{/if}
      {#if design.mode !== 'english'}<p class="creator-storage muted">{copy.cuvRights}</p>{/if}
      {#if draftOk}<p class="creator-storage muted">{copy.draft}</p>{/if}
      {#if asset?.source}<div class="creator-storage"><a href={asset.source} target="_blank" rel="noreferrer">{copy.credits}</a><p class="muted">{asset.credit} · {asset.license}</p></div>{/if}
    </aside>
  </div>
</div>

<dialog class="creator-gallery" bind:this={gallery} aria-labelledby="creator-gallery-heading">
  <header><h2 id="creator-gallery-heading">{copy.gallery}</h2><button class="button plain icon-button" aria-label={copy.close} onclick={() => gallery.close()}><X size={22}/></button></header>
  <div class="creator-gallery-tools">
    <label class="field"><span class="sr-only">{copy.background}</span><select bind:value={group}>
      <option value="all">{copy.all}</option>{#each groups as category}<option value={category}>{copy[category]}</option>{/each}
    </select></label>
    <button class="button outline" disabled={importBusy} onclick={() => picker.click()}><ImagePlus size={17}/>{copy.personal}</button>
  </div>
  {#if message === 'importError'}<p class="status error" role="alert">{copy.importError}</p>{/if}
  <div class="creator-assets">
    {#each assets.filter((item) => group === 'all' || item.group === group) as item (item.id)}
      <button type="button" aria-pressed={backgroundId === item.id} onclick={() => chooseAsset(item.id)}>
        <img src={item.thumb} alt="" loading="lazy" decoding="async"/>
        <span>{photoTitle(item)}</span>
      </button>
    {/each}
  </div>
</dialog>
