<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { BookOpen, CalendarDays, Plus } from '@lucide/svelte';
  import { formatPassage, verseKey } from '../bible/reference';
  import type { Language } from '../lib/profile';
  import type { ResourceChange } from '../platform/resources';
  import { observe } from '../progress/model';
  import type { ResourceCopy } from '../resources/copy';
  import { dueDate, localize, pausePlan, scheduleDay, toPassage, usableDay, type Enrollment, type ResourceData } from '../resources/model';
  import { packages } from '../data/packages.svelte';
  import { plans } from '../resources/plans';
  import { assignments, planDefinition, proofFor, type ReadingFacts } from '../resources/service';
  let { data, language, t, reading, today, save, initial = '' }: { initial?: string; data: ResourceData; language: Language; t: ResourceCopy; reading: ReadingFacts; today: string;
    save: (change: ResourceChange) => Promise<boolean> } = $props();
  let selected = $state('');
  let index = $state(0);
  let start = $state(observe(new Date()).day);
  let chosen = $state('');
  let creating = $state(false);
  let name = $state('');
  let lines = $state('');
  let invalid = $state(false);
  let current = $derived(data.enrollments[selected]);
  let steps = $derived(current ? assignments(current) : []);
  let intake = $derived(current ? proofFor(current, reading, today) : []);
  let done = $derived(steps.filter((_, i) => intake[i] || current?.completed.includes(i)).length);
  let scheduled = $derived(current ? scheduleDay(current, today, steps.length) : -1);
  let firstRemaining = $derived(steps.findIndex((_, i) => !intake[i] && !current?.completed.includes(i)));
  onMount(() => { void packages.initialize().catch(() => {}); });
  let allPlans = $derived([...plans, ...packages.plans]);
  let chosenPlan = $derived(allPlans.find((plan) => plan.id === chosen));
  const nameFor = (item: Enrollment) => item.title ?? (planDefinition(item) ? localize(planDefinition(item)!.title, language) : '');

  let followed = '';
  $effect(() => {
    const id = initial;
    if (id === followed) return;
    const item = data.enrollments[id];
    if (item) { followed = id; untrack(() => open(item)); }
    else if (allPlans.some((plan) => plan.id === id)) {
      followed = id; selected = ''; chosen = id; creating = false;
    } else if (!id) { followed = ''; }
  });

  function open(item: Enrollment) {
    selected = item.id;
    const verified = proofFor(item, reading, today);
    const next = assignments(item).findIndex((_, i) => !verified[i] && !item.completed.includes(i));
    index = Math.max(0, next);
  }
  async function enroll(event: SubmitEvent) {
    event.preventDefault();
    invalid = false;
    if (!usableDay(start) || (!creating && !chosenPlan)) { invalid = true; return; }
    try {
      const customDays = creating ? lines.trim().split(/\r?\n/).filter((line) => line.trim())
        .map((line) => line.split(';').map((entry) => toPassage(entry.trim()))) : undefined;
      if (creating && (!name.trim() || !customDays?.length || customDays.length > 365 || customDays.some((list) => list.length > 12))) {
        invalid = true; return;
      }
      const item: Enrollment = { id: crypto.randomUUID(), definition: creating ? 'custom' : chosen,
        ...(creating ? { title: name.trim(), days: customDays } : packages.plans.some((plan) => plan.id === chosen)
          ? { title: localize(chosenPlan!.title, language), days: chosenPlan!.days } : {}), start, createdAt: new Date().toISOString(),
        pausedOn: null, pauseDays: 0, completed: [] };
      if (await save((state) => ({ ...state, enrollments: { ...state.enrollments, [item.id]: item } }))) {
        creating = false; chosen = ''; name = ''; lines = ''; open(item);
      }
    } catch { invalid = true; }
  }
  function update(id: string, modify: (item: Enrollment) => Enrollment) {
    return save((state) => state.enrollments[id] ? ({ ...state, enrollments: { ...state.enrollments, [id]: modify(state.enrollments[id]) } }) : null);
  }
  async function mark() {
    const day = index;
    const id = current?.id;
    if (!id) return;
    await update(id, (item) => ({ ...item, completed: item.completed.includes(day) ? item.completed.filter((i) => i !== day) : [...item.completed, day] }));
  }
  function remove(item: Enrollment) {
    if (!confirm(t.remove + ' “' + nameFor(item) + '”?')) return;
    void save((state) => { const enrollments = { ...state.enrollments }; delete enrollments[item.id]; return { ...state, enrollments }; })
      .then((saved) => { if (saved) selected = ''; });
  }
</script>

{#if current}
  <article class="resource-reading reading-plan-detail">
    <button class="button plain" onclick={() => { selected = ''; }}>← {t.back}</button>
    <div class="resource-section-head reading-plan-heading"><h2>{nameFor(current)}</h2><span class="muted">{done} / {steps.length} {t.days} · {t.completed}</span></div>
    <progress value={done} max={steps.length || 1} aria-label={t.completed}></progress>
    <div class="resource-actions">
      <button class="button outline" onclick={() => update(current!.id, (item) => pausePlan(item, today))}>{current.pausedOn ? t.resume : t.pause}</button>
      {#if current.pausedOn}<span class="muted">{t.paused}</span>{/if}
      {#if scheduled >= 0}<button class="button plain" onclick={() => { index = scheduled; }}>{t.due}{intake[scheduled] || current.completed.includes(scheduled) ? ' ✓' : ''}</button>{/if}
      {#if firstRemaining >= 0 && firstRemaining !== scheduled}<button class="button plain" onclick={() => { index = firstRemaining; }}>{t.nextReading}</button>{/if}
    </div>
    {#if done === steps.length}<p role="status" class="resource-soft">{t.done}</p>
    {:else if scheduled > firstRemaining && firstRemaining >= 0}<p class="muted">{t.catchUp}</p>{/if}
    <div class="resource-section-head">
      <label class="field"><span>{t.assignment}</span><select bind:value={index}>
        {#each steps as _, i}<option value={i}>{i + 1} · {dueDate(current, i)}{intake[i] || current.completed.includes(i) ? ' ✓' : ''}</option>{/each}
      </select></label>
      <div class="resource-actions"><button class="button outline" disabled={index === 0} onclick={() => index--}>{t.prev}</button><button class="button outline" disabled={index + 1 >= steps.length} onclick={() => index++}>{t.next}</button></div>
    </div>
    <ul class="resource-list plan-reading-list" aria-label={t.assignment}>
      {#each steps[index] ?? [] as passage, number}
        <li class:recommended-reading={number === 0}><a class="resource-row-button" href={'#/bible/' + verseKey(passage.first)}><BookOpen size={17} aria-hidden="true" /><strong>{formatPassage(passage, language)}</strong></a></li>
      {/each}
    </ul>
    <div class="resource-actions">
      {#if intake[index]}<span class="resource-soft">{t.qualified}</span>
      {:else}<button class="button outline" onclick={mark}>{current.completed.includes(index) ? t.undo : t.mark}</button>{/if}
      <button class="button plain" onclick={() => remove(current!)}>{t.remove}</button>
    </div>
  </article>
{:else}
  <div class="resource-section-head"><h2>{t.active}</h2><button class="button outline" onclick={() => { creating = !creating; chosen = ''; invalid = false; }}><Plus size={17}/>{t.custom}</button></div>
  <ul class="resource-list">
    {#each Object.values(data.enrollments) as item (item.id)}
      {@const total = assignments(item).length}
      {@const proof = proofFor(item, reading, today)}
      {@const count = proof.filter((value, i) => value || item.completed.includes(i)).length}
      <li><button class="resource-row-button" onclick={() => open(item)}><strong>{nameFor(item)}</strong><small>{count} / {total} {t.days}{item.pausedOn ? ' · ' + t.paused : ''}</small></button></li>
    {:else}<li class="resource-empty">{t.none}</li>{/each}
  </ul>
  {#if creating || chosenPlan}
    <form class="resource-editor" onsubmit={enroll}>
      <h2>{creating ? t.custom : localize(chosenPlan!.title, language)}</h2>
      {#if creating}
        <label class="field"><span>{t.title}</span><input required maxlength="100" bind:value={name}/></label>
        <label class="field"><span>{t.references}</span><textarea required maxlength="24000" rows="6" bind:value={lines}></textarea></label>
        <p class="muted">{t.customHelp}</p>
      {/if}
      <label class="field"><span>{t.startDate}</span><input type="date" required min="1900-01-01" max="2200-12-31" bind:value={start}/></label>
      {#if invalid}<p role="alert">{t.invalid}</p>{/if}
      <div class="resource-actions"><button class="button primary">{t.start}</button><button type="button" class="button outline" onclick={() => { creating = false; chosen = ''; }}>{t.cancel}</button></div>
    </form>
  {/if}
  <h2 class="resource-list-head">{t.presets}</h2>
  <ul class="resource-list">
    {#each allPlans as item (item.id)}
      <li><button class="resource-row-button" aria-expanded={chosen === item.id} onclick={() => { chosen = item.id; creating = false; invalid = false; }}>
        <strong>{localize(item.title, language)}</strong><small>{localize(item.description, language)} · {item.days.length} {t.days}</small></button><CalendarDays size={18} aria-hidden="true"/></li>
    {/each}
  </ul>
{/if}
