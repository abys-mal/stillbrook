<script lang="ts">
  import './reader-preferences.css';
  import { translationLabels, type Copy } from '../lib/i18n';
  import Segmented from './Segmented.svelte';
  import { readingModes, translations, type Settings, type Translation } from '../lib/profile';

  let { settings = $bindable(), copy, editions = translations, disabled = false, compact = false, onchange = () => {} }: {
    settings: Settings; copy: Copy; editions?: readonly Translation[];
    disabled?: boolean; compact?: boolean; onchange?: () => void;
  } = $props();

  function primary(value: Translation) {
    const previous = settings.primary;
    settings.primary = value;
    if (value === settings.secondary) settings.secondary = previous;
    onchange();
  }

  function secondary(value: Settings['secondary']) {
    settings.secondary = value;
    if (!value) settings.readingMode = 'single';
    onchange();
  }

  const pairKey = 'stillbrook:paired-reading-layout';
  function rememberedPair() {
    try { return localStorage.getItem(pairKey) === 'interleaved' ? 'interleaved' : 'parallel'; }
    catch { return 'parallel'; }
  }
  function mode(value: Settings['readingMode']) {
    settings.readingMode = value;
    if (value !== 'single') try { localStorage.setItem(pairKey, value); } catch { /* Session settings still work. */ }
    if (value !== 'single' && !settings.secondary) {
      settings.secondary = editions.find((item) =>
        item !== settings.primary && item.startsWith('cuv') !== settings.primary.startsWith('cuv')) ??
        editions.find((item) => item !== settings.primary) ?? '';
    }
    onchange();
  }
</script>

<fieldset class="flat-fieldset reader-preferences" {disabled}>
  <legend class="sr-only">{copy.translation}</legend>
  {#if compact}
    <div class="reader-editions-mode">
      <Segmented label={copy.readingMode} value={settings.readingMode === 'single' ? 'single' : 'pair'}
        options={[{ id: 'single', label: copy.single }, { id: 'pair', label: copy.twoEditions }]}
        onchange={(value) => mode(value === 'single' ? 'single' : rememberedPair())} />
      {#if settings.readingMode !== 'single'}
        <Segmented label={copy.pairedLayout} value={settings.readingMode}
          options={[{ id: 'parallel', label: copy.parallel }, { id: 'interleaved', label: copy.interleaved }]}
          onchange={mode} />
      {/if}
    </div>
  {:else}
    <label class="field">
      <span>{copy.readingMode}</span>
      <select value={settings.readingMode} onchange={(event) => mode(event.currentTarget.value as Settings['readingMode'])}>
        {#each readingModes as item}<option value={item}>{copy[item]}</option>{/each}
      </select>
    </label>
  {/if}
  <label class="field">
    <span>{copy.primary}</span>
    <select value={settings.primary} onchange={(event) => primary(event.currentTarget.value as Translation)}>
      {#each [false, true] as chinese}
        {@const group = editions.filter((edition) => edition.startsWith('cuv') === chinese)}
        {#if group.length}<optgroup label={chinese ? '中文' : 'English'}>{#each group as edition}<option value={edition}>{translationLabels[edition]}</option>{/each}</optgroup>{/if}
      {/each}
    </select>
  </label>
  {#if settings.readingMode !== 'single'}
    <label class="field">
      <span>{copy.secondary}</span>
      <select value={settings.secondary} onchange={(event) => secondary(event.currentTarget.value as Settings['secondary'])}>
        <option value="">{copy.none}</option>
        {#each [false, true] as chinese}
          {@const group = editions.filter((edition) => edition.startsWith('cuv') === chinese)}
          {#if group.length}<optgroup label={chinese ? '中文' : 'English'}>{#each group as edition}
            <option value={edition} disabled={edition === settings.primary}>{translationLabels[edition]}</option>
          {/each}</optgroup>{/if}
        {/each}
      </select>
    </label>
  {/if}
</fieldset>
