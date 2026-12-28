<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { autoTextClash } from '../storage/autoText';
  import { autoTextEntries, autoTextFolders } from '../storage/autoText.svelte';
  import { MAX_FOLDER_DEPTH, folderLabel, folderNamed } from '../storage/folders';
  import { t } from '../i18n/i18n.svelte';

  // An AutoText entry's name, shortcut and folder (as `folderLabel` spells it), with what another entry already uses
  // said under the field. `own` is the entry being edited; `ok` whether it can be stored.
  let { name = $bindable(''), shortcut = $bindable(''), category = $bindable(''), ok = $bindable(false), own = null, nameEl = $bindable(null) }: {
    name?: string; shortcut?: string; category?: string; ok?: boolean; own?: string | null; nameEl?: HTMLInputElement | null;
  } = $props();

  const uid = $props.id();
  const clash = $derived(autoTextClash(autoTextEntries(), name, shortcut, own));
  const categories = $derived([...new Set(autoTextFolders().map(folderLabel))]);
  const tooDeep = $derived(folderNamed(category, autoTextFolders()).length > MAX_FOLDER_DEPTH);
  $effect(() => { ok = !tooDeep && !!name.trim() && !clash.name && !clash.shortcut; });
</script>

<div class="fields">
  <label for="{uid}-name">{t().autoText.name}</label>
  <input id="{uid}-name" data-field="name" bind:this={nameEl} bind:value={name} dir="auto" autocomplete="off"
    aria-invalid={clash.name} aria-describedby={clash.name ? `${uid}-name-taken` : undefined} />
  {#if clash.name}<p class="warn" id="{uid}-name-taken" role="alert">{t().autoText.nameTaken}</p>{/if}
  <label for="{uid}-key">{t().autoText.shortcut}</label>
  <!-- F3 reads the one word before the caret, so a shortcut holds no space. -->
  <input id="{uid}-key" data-field="shortcut" value={shortcut} dir="auto" autocomplete="off" spellcheck="false"
    oninput={(e) => { shortcut = e.currentTarget.value.replace(/\s/g, ''); if (e.currentTarget.value !== shortcut) e.currentTarget.value = shortcut; }}
    aria-invalid={!!clash.shortcut} aria-describedby={clash.shortcut ? `${uid}-key-taken` : undefined} />
  {#if clash.shortcut}<p class="warn" id="{uid}-key-taken" role="alert">{t().autoText.shortcutTaken(clash.shortcut.name)}</p>{/if}
  <label for="{uid}-cat">{t().autoText.category}</label>
  <input id="{uid}-cat" data-field="category" bind:value={category} dir="auto" autocomplete="off" list="{uid}-cats" placeholder={t().autoText.noCategory}
    aria-invalid={tooDeep} aria-describedby={tooDeep ? `${uid}-cat-deep` : undefined} />
  {#if tooDeep}<p class="warn" id="{uid}-cat-deep" role="alert">{t().folders.tooDeep(MAX_FOLDER_DEPTH)}</p>{/if}
  <datalist id="{uid}-cats">{#each categories as c (c)}<option value={c}></option>{/each}</datalist>
</div>

<style>
  .fields { display: grid; grid-template-columns: minmax(0, auto) minmax(0, 1fr); align-items: center; gap: 6px 10px; }
  label { max-width: 9rem; color: var(--color-text-muted); overflow-wrap: break-word; }
  input {
    min-width: 0;
    height: 26px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }
  input[aria-invalid='true'] { border-color: var(--color-danger); }
  .warn { grid-column: 2; margin: 0; color: var(--color-danger); font-size: 0.8rem; overflow-wrap: anywhere; }
</style>
