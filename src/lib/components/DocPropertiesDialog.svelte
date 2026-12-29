<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { localDay } from '../utils/changeTime';
  import { untrack } from 'svelte';
  import { CUSTOM_PROPERTY_TYPES, EMPTY_DOC_PROPERTIES, cleanCustom, type CustomProperty, type CustomPropertyType, type DocProperties } from '../storage/docProperties';
  import type { TextStats } from '../utils/wordCount';
  import { t } from '../i18n/i18n.svelte';

  // LibreOffice's File ▸ Properties ▸ Description, Word's File ▸ Info. The values
  // travel as ODF meta.xml and DOCX docProps/core.xml.
  // `stats` is the document's count when the dialog opens (LibreOffice's Statistics tab).
  // `focus` names the property whose input gets the cursor on opening.
  let { open = $bindable(false), props, stats = null, onApply, focus = null }: {
    open?: boolean;
    focus?: string | null;
    props: DocProperties;
    stats?: (TextStats & { pages: number }) | null;
    onApply: (next: DocProperties) => void;
  } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let draft = $state<DocProperties>({ ...EMPTY_DOC_PROPERTIES });
  let custom = $state<CustomProperty[]>([]);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) { draft = { ...props }; custom = (props.custom ?? []).map((p) => ({ ...p })); el.showModal(); focusInput(); }
    else if (!open && el.open) el.close();
  });

  function focusInput() {
    const key = untrack(() => focus);
    if (key) queueMicrotask(() => dialogEl?.querySelector<HTMLElement>(`[data-prop="${key}"]`)?.focus());
  }

  const TYPE_LABEL = (k: CustomPropertyType) => t().docProps.types[k];

  function addCustom() {
    custom = [...custom, { name: '', type: 'text', value: '' }];
  }

  // A new type starts from a value it can hold.
  function setType(i: number, type: CustomPropertyType) {
    const value = type === 'boolean' ? 'false' : type === 'number' ? '0' : type === 'date' ? localDay(new Date()) : '';
    custom[i] = { ...custom[i], type, value: custom[i].type === type ? custom[i].value : value };
  }

  const FIELDS = [
    { key: 'title', label: () => t().docProps.docTitle },
    { key: 'subject', label: () => t().docProps.subject },
    { key: 'author', label: () => t().docProps.author },
    { key: 'keywords', label: () => t().docProps.keywords, hint: () => t().docProps.keywordsHint },
  ] as const;

  function apply() {
    const own = cleanCustom(custom);
    // The user variables have their own dialog: Clear here leaves them alone.
    const next: DocProperties = { ...draft, ...(props.variables ? { variables: props.variables } : {}) };
    if (own.length) next.custom = own; else delete next.custom;
    onApply(next);
    open = false;
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().docProps.title}
>
  <div class="body">
    <h2>{t().docProps.title}</h2>

    {#each FIELDS as f}
      <label class="row">
        <span>{f.label()}</span>
        <input data-prop={f.key} value={draft[f.key]} placeholder={'hint' in f ? f.hint() : ''} oninput={(e) => (draft[f.key] = e.currentTarget.value)} />
      </label>
    {/each}

    <label class="row area">
      <span>{t().docProps.description}</span>
      <textarea data-prop="description" rows="3" value={draft.description} oninput={(e) => (draft.description = e.currentTarget.value)}></textarea>
    </label>

    <h3>{t().docProps.custom}</h3>
    {#if custom.length}
      <div class="custom-grid">
        <span class="head">{t().docProps.propName}</span>
        <span class="head">{t().docProps.propType}</span>
        <span class="head">{t().docProps.propValue}</span>
        <span></span>
        {#each custom as p, i}
          <input aria-label={t().docProps.propName} value={p.name} oninput={(e) => (custom[i].name = e.currentTarget.value)} />
          <select aria-label={t().docProps.propType} value={p.type} onchange={(e) => setType(i, e.currentTarget.value as CustomPropertyType)}>
            {#each CUSTOM_PROPERTY_TYPES as k}<option value={k}>{TYPE_LABEL(k)}</option>{/each}
          </select>
          {#if p.type === 'boolean'}
            <label class="bool"><input type="checkbox" checked={p.value === 'true'} onchange={(e) => (custom[i].value = String(e.currentTarget.checked))} />{t().docProps.yes}</label>
          {:else}
            <input aria-label={t().docProps.propValue} type={p.type === 'number' ? 'number' : p.type === 'date' ? 'date' : 'text'}
              value={p.type === 'date' ? p.value.slice(0, 10) : p.value} oninput={(e) => (custom[i].value = e.currentTarget.value)} />
          {/if}
          <button class="remove" title={t().docProps.removeProperty} aria-label={t().docProps.removeProperty} onclick={() => (custom = custom.filter((_, j) => j !== i))}>×</button>
        {/each}
      </div>
    {/if}
    <div><button class="add" onclick={addCustom}>{t().docProps.addProperty}</button></div>

    {#if stats}
      <h3>{t().status.statistics}</h3>
      <dl class="stats">
        <dt>{t().status.pages}</dt><dd>{t().status.num(stats.pages)}</dd>
        <dt>{t().status.wordsLabel}</dt><dd>{t().status.num(stats.words)}</dd>
        <dt>{t().status.charsWithSpaces}</dt><dd>{t().status.num(stats.charsWithSpaces)}</dd>
        <dt>{t().status.charsNoSpaces}</dt><dd>{t().status.num(stats.charsNoSpaces)}</dd>
        <dt>{t().status.paragraphs}</dt><dd>{t().status.num(stats.paragraphs)}</dd>
      </dl>
    {/if}

    <div class="actions">
      <button class="reset" onclick={() => { draft = { ...EMPTY_DOC_PROPERTIES }; custom = []; }}>{t().docProps.clear}</button>
      <span class="spacer"></span>
      <button onclick={() => (open = false)}>{t().common.cancel}</button>
      <button class="primary" onclick={apply}>{t().common.ok}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 460px;
    max-height: calc(80vh / var(--zoomed, 1));
    overflow-y: auto;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; }
  h3 { font-size: 0.85rem; margin-top: 4px; }

  .custom-grid { display: grid; grid-template-columns: 1fr 110px 1fr 26px; gap: 6px; align-items: center; }
  .custom-grid .head { color: var(--color-text-muted); }
  .custom-grid select { height: 26px; min-width: 0; border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); font: inherit; }
  .bool { display: flex; align-items: center; gap: 4px; }
  .bool input { flex: none; height: auto; }
  .remove, .add {
    border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface);
    color: var(--color-text); font: inherit; cursor: pointer;
  }
  .remove { height: 26px; padding: 0; }
  .add { padding: 4px 10px; }
  .remove:hover, .add:hover { background: var(--color-btn-hover); }
  .stats { display: grid; grid-template-columns: max-content auto; gap: 2px 16px; margin: 0; }
  .stats dt { color: var(--color-text-muted); }
  .stats dd { margin: 0; font-variant-numeric: tabular-nums; }

  .row { display: flex; align-items: center; gap: 8px; }
  .row > span { width: 110px; color: var(--color-text-muted); }
  .row.area { align-items: flex-start; }
  .row.area > span { padding-top: 5px; }

  input, textarea {
    flex: 1;
    min-width: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }
  input { height: 26px; }
  textarea { padding: 4px 6px; resize: vertical; }

  .actions { display: flex; align-items: center; gap: 8px; padding-top: 4px; }
  .spacer { flex: 1; }

  .actions button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 5px 14px;
    font: inherit;
    cursor: pointer;
  }
  .actions button:hover { background: var(--color-btn-hover); }
  .actions .primary {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: #fff;
  }
  .actions .reset { color: var(--color-text-muted); }
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
