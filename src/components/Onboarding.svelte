<script lang="ts">
  import { publicAsset } from "../lib/public-asset";
  import { ArrowLeft, ArrowRight, Check } from '@lucide/svelte';
  import { tick } from 'svelte';
  import type { Copy } from '../lib/i18n';
  import type { Settings } from '../lib/profile';
  import PreferenceFields from './PreferenceFields.svelte';

  let { settings = $bindable(), copy, saving, oncomplete, onskip }: {
    settings: Settings;
    copy: Copy;
    saving: boolean;
    oncomplete: () => void;
    onskip: () => void;
  } = $props();

  let step = $state(0);
  let stepHeading: HTMLHeadingElement;
  const steps = ['stepOne', 'stepTwo', 'stepThree'] as const;

  async function go(index: number) {
    step = index;
    await tick();
    stepHeading.focus({ preventScroll: true });
    stepHeading.scrollIntoView({ block: 'nearest' });
  }
</script>

<section class="onboarding">
  <div class="welcome-panel">
    <img class="welcome-brand" src={publicAsset('icons/stillbrook-wordmark-dark.svg')} alt="" width="198" height="52" />
    <p class="overline">{copy.tagline}</p>
    <h1>{copy.welcome}</h1>
    <p>{copy.welcomeIntro}</p>
  </div>
  <form class="setup-form" onsubmit={(event) => {
    event.preventDefault();
    if (step === 2) oncomplete();
    else void go(step + 1);
  }}>
    <ol class="step-indicators" aria-label={copy.setup}>
      {#each steps as label, index}
        <li class:current={step === index} class:past={step > index} aria-current={step === index ? 'step' : undefined}>
          {#if step > index}<Check size={14} aria-hidden="true" />{:else}{index + 1}{/if}
          <span class="step-name">{copy[label]}</span>
        </li>
      {/each}
    </ol>
    <h2 tabindex="-1" bind:this={stepHeading}>{copy[steps[step]]}</h2>
    {#if step === 0}<p class="field-help">{copy.setupIntro}</p>{/if}
    {#key step}
    <fieldset class="flat-fieldset form-fields setup-step" disabled={saving}>
      <legend class="sr-only">{copy[steps[step]]}</legend>
      {#if step === 0}
        <PreferenceFields bind:settings {copy} section="appearance" />
      {:else if step === 1}
        <PreferenceFields bind:settings {copy} section="translation" />
        <div class="section-space"><PreferenceFields bind:settings {copy} section="goals" /></div>
      {:else}
        <PreferenceFields bind:settings {copy} section="notifications" />
      {/if}
    </fieldset>
    {/key}
    <div class="setup-actions">
      {#if step > 0}
        <button class="button plain" type="button" onclick={() => go(step - 1)} disabled={saving}><ArrowLeft size={16} />{copy.back}</button>
      {/if}
      <button class="button plain skip-button" type="button" onclick={onskip} disabled={saving}>{copy.skip}</button>
      <button class="button primary" type="submit" disabled={saving}>
        {saving ? copy.running : step === 2 ? copy.finish : copy.next}
        <ArrowRight size={17} aria-hidden="true" />
      </button>
    </div>
  </form>
</section>
