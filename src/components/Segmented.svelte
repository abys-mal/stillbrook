<script lang="ts" generics="Value extends string">
  import { Check } from '@lucide/svelte';
  let { label, value, options, disabled = false, onchange }: {
    label: string; value: Value; options: readonly { id: Value; label: string }[]; disabled?: boolean;
    onchange: (value: Value) => void;
  } = $props();
  const name = $props.id();
</script>

<fieldset class="segmented" {disabled}>
  <legend>{label}</legend>
  <div class="segments">
    {#each options as option (option.id)}
      <label>
        <input class="sr-only" type="radio" {name} value={option.id} checked={value === option.id} onchange={() => onchange(option.id)} />
        <Check class="segment-check" size={12} aria-hidden="true" />
        <span>{option.label}</span>
      </label>
    {/each}
  </div>
</fieldset>

