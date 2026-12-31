<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { bindColumns, conditionVars, evalCondition, fieldToken, parseCondition, readsColumn } from '../utils/fieldCondition';
  import type { UserVariable } from '../editor/extensions/userFields';
  import { t } from '../i18n/i18n.svelte';

  // Conditional text: a condition over the user variables and the two texts it chooses
  // between. A new field, or (`initial` given) the one double-clicked; App.svelte applies.
  // As `hidden`, the condition that hides the paragraph at the caret: no texts, and an
  // empty condition shows the paragraph always. `columns` are the mail merge's, `record`
  // the one its preview shows: a click on a column puts it into the field last typed in.
  type Fields = { condition: string; then: string; else: string };
  let { open = $bindable(false), variables, columns = [], record = null, initial = null, hidden = false, onApply }: {
    open?: boolean;
    variables: UserVariable[];
    columns?: string[];
    record?: Record<string, string> | null;
    initial?: Fields | null;
    hidden?: boolean;
    /** False: nothing written, the dialog stays. */
    onApply: (fields: Fields) => boolean | void;
  } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let draft = $state<Fields>({ condition: '', then: '', else: '' });

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) { draft = initial ? { ...initial } : { condition: '', then: '', else: '' }; lastEl = null; el.showModal(); }
    else if (!open && el.open) el.close();
  });

  const values = $derived(new Map(variables.map((v) => [v.name, v.value])));
  const read = $derived(parseCondition(draft.condition));
  const parsed = $derived(read && bindColumns(read, values, columns));
  const unknown = $derived(parsed ? conditionVars(parsed).filter((n) => !variables.some((v) => v.name === n)) : []);
  const held = $derived(parsed ? readsColumn(parsed) && !record ? null
    : evalCondition(parsed, values, new Map(Object.entries(record ?? {}).map(([k, v]) => [k.toLowerCase(), v]))) : null);

  // A column at the caret of the condition or of a text, written as its field shows on the page.
  let conditionEl = $state<HTMLInputElement | null>(null);
  let lastEl: HTMLInputElement | null = null;
  function insertColumn(name: string) {
    const el = lastEl?.isConnected ? lastEl : conditionEl;
    if (!el) return;
    el.setRangeText(el !== conditionEl ? fieldToken(name) : name.includes('»') ? `[${name}]` : `«${name}»`, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, 'end');
    el.dispatchEvent(new InputEvent('input', { bubbles: true }));
    el.focus();
  }

  const ready = $derived(!!parsed || (hidden && !draft.condition.trim()));

  function apply() {
    if (!ready) return;
    if (onApply({ ...draft }) !== false) open = false;
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  onfocusin={(e) => e.target instanceof HTMLInputElement && (lastEl = e.target)}
  aria-label={hidden ? t().userFields.hiddenParagraphTitle : t().userFields.conditionalTitle}
>
  <div class="body">
    <h2>{hidden ? t().userFields.hiddenParagraphTitle : t().userFields.conditionalTitle}</h2>
    {#if hidden}<p class="note">{t().userFields.hiddenParagraphHint}</p>{/if}
    <label class="row">
      <span>{t().userFields.condition}</span>
      <input bind:this={conditionEl} dir="ltr" value={draft.condition} placeholder={t().userFields.conditionHint} oninput={(e) => (draft.condition = e.currentTarget.value)} />
    </label>
    {#if !hidden}
    <label class="row">
      <span>{t().userFields.then}</span>
      <input value={draft.then} oninput={(e) => (draft.then = e.currentTarget.value)} />
    </label>
    <label class="row">
      <span>{t().userFields.else}</span>
      <input value={draft.else} oninput={(e) => (draft.else = e.currentTarget.value)} />
    </label>
    {/if}
    {#if draft.condition.trim() && !parsed}
      <p class="error" role="alert">{t().userFields.badCondition}</p>
    {:else if unknown.length}
      <p class="note">{t().userFields.unknownVariables(unknown.join(', '))}</p>
    {:else if held !== null}
      <p class="note">{held ? t().userFields.holdsNow : t().userFields.failsNow}</p>
    {/if}
    {#if variables.length}
      <p class="note">{t().userFields.available(variables.map((v) => v.name).join(', '))}</p>
    {/if}
    {#if columns.length}
      <div class="columns">
        <span class="note">{t().mailMerge.source}:</span>
        {#each columns as name}<button type="button" onclick={() => insertColumn(name)}><bdi>{name}</bdi></button>{/each}
      </div>
    {/if}
    <div class="actions">
      <span class="spacer"></span>
      <button onclick={() => (open = false)}>{t().common.cancel}</button>
      <button class="primary" disabled={!ready} onclick={apply}>{t().common.ok}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 460px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }
  h2 { font-size: 1rem; }
  .row { display: flex; align-items: center; gap: 8px; }
  .row > span { width: 110px; color: var(--color-text-muted); }
  .note { color: var(--color-text-muted); margin: 0; }
  .error { color: var(--color-danger); margin: 0; }
  input {
    flex: 1;
    min-width: 0;
    height: 26px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }
  .actions { display: flex; align-items: center; gap: 8px; padding-top: 4px; }
  .spacer { flex: 1; }
  .columns { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; max-height: 96px; overflow-y: auto; }
  .actions button, .columns button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 5px 14px;
    font: inherit;
    cursor: pointer;
  }
  .columns button { padding: 2px 8px; }
  .actions button:hover:not(:disabled), .columns button:hover { background: var(--color-btn-hover); }
  .actions button:disabled { opacity: 0.5; cursor: default; }
  .actions .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .actions .primary:hover:not(:disabled) { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
