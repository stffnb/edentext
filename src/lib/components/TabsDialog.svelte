<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { untrack } from 'svelte';
  import { formatLength, parseLength, unitSymbol } from '../i18n/lengthUnit.svelte';
  import type { Editor } from '@tiptap/core';
  import { activeTabStops, type TabStop } from '../editor/extensions/tabStops';
  import { holdSelection } from '../editor/held';
  import TabStopList from './TabStopList.svelte';
  import { DEFAULT_TAB_INTERVAL_CM } from '../storage/tabInterval';
  import { t } from '../i18n/i18n.svelte';

  // Word's Tabs dialog. The ruler can already place and drag a stop; only here can
  // one be typed exactly, and only here can it be given a leader.
  let { open = $bindable(false), editor, tick, tabIntervalCm = $bindable(DEFAULT_TAB_INTERVAL_CM) }: {
    open?: boolean;
    editor: Editor | null;
    tick: number;
    tabIntervalCm?: number;
  } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let list = $state<TabStopList | null>(null);
  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  let stops = $derived.by<TabStop[]>(() => {
    if (tick < 0 || !editor) return [];
    return activeTabStops(editor.state)?.stops ?? [];
  });

  // Each change goes to the paragraphs the dialog opened on, none once others deleted them.
  let kept: (() => boolean) | null = null, refused = false;
  $effect(() => { if (open) kept = untrack(() => editor && holdSelection(editor)); });

  function write(next: TabStop[]) {
    refused = !kept?.();
    if (!refused) editor?.chain().focus().setTabStops(next).run();
  }

  const fmt = (v: number) => formatLength(v);
</script>

<dialog bind:this={dialogEl} onclose={() => !dialogEl?.open && (open = false)} onclick={(e) => e.target === dialogEl && (open = false)} aria-label={t().tabsDialog.title}>
  <div class="body">
    <h2>{t().tabsDialog.title}</h2>

    {#key open}<TabStopList bind:this={list} {stops} onchange={write} />{/key}

    <label class="row">
      <span>{t().tabsDialog.defaultInterval}</span>
      <input
        type="text"
        inputmode="decimal"
        value={fmt(tabIntervalCm)}
        onchange={(e) => {
          const v = parseLength((e.currentTarget as HTMLInputElement).value);
          if (!isNaN(v) && v >= 0.05 && v <= 10) tabIntervalCm = v;
        }}
      />
      <em>{unitSymbol()}</em>
    </label>

    <div class="actions">
      <button class="secondary" disabled={stops.length === 0} onclick={() => write([])}>{t().tabsDialog.clearAll}</button>
      <span class="spacer"></span>
      <!-- A stop typed but not added counts too. -->
      <button class="primary" onclick={() => { refused = false; list?.add(); if (!refused) open = false; }}>{t().common.close}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: 440px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; }

  .row { display: flex; align-items: center; gap: 8px; }
  .row > span { flex: 1; color: var(--color-text-muted); }
  .row em { font-style: normal; color: var(--color-text-muted); }

  input {
    width: 72px;
    height: 26px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
    text-align: right;
  }

  .actions { display: flex; align-items: center; gap: 8px; }
  .spacer { flex: 1; }

  .actions button {
    border: 1px solid var(--color-primary);
    border-radius: var(--radius);
    background: var(--color-primary);
    color: #fff;
    padding: 5px 14px;
    font: inherit;
    cursor: pointer;
  }

  .actions .secondary {
    border-color: var(--color-border);
    background: var(--color-surface);
    color: var(--color-text);
  }

  .actions .secondary:disabled { opacity: 0.5; cursor: default; }
</style>
