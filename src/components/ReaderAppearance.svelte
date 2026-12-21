<script lang="ts">
  import './reader-preferences.css';
  import { ChevronDown, Minus, Plus } from '@lucide/svelte';
  import { bibleCopy } from '../bible/copy';
  import type { Language, Settings } from '../lib/profile';
  import Segmented from './Segmented.svelte';
  let { appearance = $bindable(), language, compact = false, onchange = () => {} }: {
    appearance: Settings['reader']; language: Language; compact?: boolean; onchange?: () => void;
  } = $props();
  let t = $derived(bibleCopy(language));

  function change<K extends keyof Settings['reader']>(key: K, value: Settings['reader'][K]) {
    appearance[key] = value;
    onchange();
  }
</script>

{#snippet additional()}
  <div class="reader-appearance-options">
    <Segmented label={t.font} value={appearance.font} options={[{ id: 'serif', label: t.serif }, { id: 'sans', label: t.sans }]} onchange={(value) => change('font', value)} />
    <Segmented label={t.spacing} value={appearance.spacing} options={[{ id: 'tight', label: t.tight }, { id: 'comfortable', label: t.comfortable }, { id: 'airy', label: t.airy }]} onchange={(value) => change('spacing', value)} />
    <Segmented label={t.width} value={appearance.width} options={[{ id: 'focused', label: t.focused }, { id: 'standard', label: t.standard }, { id: 'wide', label: t.wide }]} onchange={(value) => change('width', value)} />
    <Segmented label={t.layout} value={appearance.layout} options={[{ id: 'byVerse', label: t.byVerse }, { id: 'byParagraph', label: t.byParagraph }]} onchange={(value) => change('layout', value)} />
  </div>
{/snippet}

<div class="reader-appearance">
  <div class="reader-size">
    <span>{t.size}</span>
    <div class="number-stepper" role="group" aria-label={t.size}>
      <button type="button" class="button plain" aria-label={t.sizeDown} disabled={appearance.size <= 16} onclick={() => change('size', appearance.size - 2)}><Minus size={16} aria-hidden="true" /></button>
      <output aria-label={t.size}>{appearance.size} px</output>
      <button type="button" class="button plain" aria-label={t.sizeUp} disabled={appearance.size >= 32} onclick={() => change('size', appearance.size + 2)}><Plus size={16} aria-hidden="true" /></button>
    </div>
  </div>
  {#if compact}
    <details class="reader-advanced"><summary>{t.advanced}<ChevronDown size={15} aria-hidden="true" /></summary>{@render additional()}</details>
  {:else}
    {@render additional()}
  {/if}
</div>

