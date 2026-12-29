<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { backCloses } from '../utils/backButton.svelte';
  import type { Editor } from '@tiptap/core';
  import CharGrid from './CharGrid.svelte';
  import { t } from '../i18n/i18n.svelte';
  import { popover } from './ribbon/menu.svelte';

  let {
    editor,
    open = $bindable(false),
    onOpen,
    onInsert,
  }: {
    editor: Editor | null;
    open?: boolean;
    onOpen?: () => void;
    // Mirrors TablePicker's onInsert: the parent runs the editor command against
    // the saved selection range (focus is stolen by the popover).
    onInsert: (char: string, range: { from: number; to: number }) => void;
  } = $props();
  backCloses(() => open, () => (open = false));

  let savedFrom: number | null = null;
  let savedTo: number | null = null;

  function openPicker() {
    if (!editor) return;
    onOpen?.();
    if (open) {
      open = false;
      return;
    }
    savedFrom = editor.state.selection.from;
    savedTo = editor.state.selection.to;
    open = true;
  }

  // Insert at the saved range, then keep the popover open and advance the saved
  // caret to just after the glyph so consecutive picks type out in sequence.
  function pick(char: string) {
    if (!editor) return;
    const from = savedFrom ?? editor.state.selection.from;
    const to = savedTo ?? editor.state.selection.to;
    onInsert(char, { from, to });
    savedFrom = savedTo = editor.state.selection.to;
  }

</script>

<div class="char-picker" use:popover={() => (open = false)}>
  <button class="char-trigger" onclick={openPicker} title={t().special.insertChar} aria-haspopup="dialog" aria-expanded={open}>
    <svg width="18" height="18" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <text x="8" y="12.5" font-size="14" font-weight="700" font-family="var(--font-serif, serif)" fill="currentColor" text-anchor="middle">Ω</text>
    </svg>
  </button>

  {#if open}
    <div class="char-dropdown" role="dialog" aria-label={t().special.insertChar} tabindex="-1">
      <CharGrid onPick={pick} />
    </div>
  {/if}
</div>

<style>
  .char-picker {
    position: relative;
  }

  .char-trigger {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: var(--toolbar-btn-size);
    height: var(--toolbar-btn-size);
    padding: 0 0.3rem;
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s;
  }

  .char-trigger:hover {
    background: var(--color-btn-hover);
    border-color: var(--color-primary);
  }

  .char-trigger[aria-expanded='true'] {
    background: var(--color-primary);
    color: white;
  }

  .char-dropdown {
    position: absolute;
    top: calc(100% + 3px);
    inset-inline-end: 0;
    width: 312px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
    z-index: 200;
    padding: 8px;
  }

</style>
