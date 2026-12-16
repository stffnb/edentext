<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { t } from '../i18n/i18n.svelte';
  import AlignIcon from './AlignIcon.svelte';
  import { shortcutHint, type ShortcutId } from '../editor/shortcuts';
  import { shownAlign, shownDir } from '../utils/selectionFormat';
  import Icon from './ribbon/Icon.svelte';

  import type { AlignValue } from './AlignIcon.svelte';

  let { editor, tick }: { editor: Editor | null; tick: number } = $props();

  const ALIGNMENTS: AlignValue[] = ['left', 'center', 'right', 'justify'];

  const ALIGN_SHORTCUTS: Record<AlignValue, ShortcutId> = {
    left: 'alignLeft', center: 'alignCenter', right: 'alignRight', justify: 'alignJustify',
  };

  // Empty string when the selection spans paragraphs/headings with different alignments.
  let currentAlign = $derived<AlignValue | ''>(tick < 0 || !editor ? 'left' : (shownAlign(editor.view) as AlignValue | ''));

  let canAlign = $derived<Record<string, boolean>>(tick < 0 || !editor ? {} : Object.fromEntries(ALIGNMENTS.map((a) => [a, editor.can().setTextAlign(a)])));
  let currentDir = $derived(tick < 0 || !editor ? 'ltr' : shownDir(editor.view));

  let alignOpen = $state(false);

  function openAlignPicker() {
    if (!editor) return;
    alignOpen = !alignOpen;
  }

  function pickAlign(value: AlignValue) {
    if (!editor) return;
    alignOpen = false;
    editor.chain().focus().setTextAlign(value).run();
  }

  function pickDir(value: 'ltr' | 'rtl') {
    if (!editor) return;
    alignOpen = false;
    editor.chain().focus().setTextDirection(value).run();
  }

  function alignPickerClickOutside(node: HTMLElement) {
    function handler(e: MouseEvent) {
      if (!node.contains(e.target as Node)) alignOpen = false;
    }
    window.addEventListener('mousedown', handler);
    return { destroy() { window.removeEventListener('mousedown', handler); } };
  }
</script>

<div class="align-picker" use:alignPickerClickOutside>
  <button class="align-trigger" data-cmd="alignMenu" onclick={openAlignPicker} title={t().align.title}>
    <AlignIcon value={currentAlign || 'left'} />
    <svg width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
      <path d="M1 2.5l3 3 3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </button>
  {#if alignOpen}
    <div class="align-dropdown">
      <div class="align-section-label">{t().align.section}</div>
      {#each ALIGNMENTS as a}
        <button
          class="align-option"
          data-cmd={`align-${a}`}
          class:active={currentAlign === a}
          disabled={!canAlign[a]}
          onclick={() => pickAlign(a)}
          title={`${t().align.alignTo(t().align[a])} (${shortcutHint(ALIGN_SHORTCUTS[a])})`}
        >
          <AlignIcon value={a} />
          <span>{t().align[a]}</span>
        </button>
      {/each}
      <div class="align-section-label">{t().paragraphDialog.textDirection}</div>
      {#each (['ltr', 'rtl'] as const) as d}
        <button
          class="align-option"
          data-cmd={`textDir-${d}`}
          class:active={currentDir === d}
          onclick={() => pickDir(d)}
          title={`${d === 'rtl' ? t().paragraphDialog.dirRtl : t().paragraphDialog.dirLtr} (${shortcutHint(d === 'rtl' ? 'textDirRtl' : 'textDirLtr')})`}
        >
          <Icon name={d === 'rtl' ? 'paraRtl' : 'paraLtr'} size={16} />
          <span>{d === 'rtl' ? t().paragraphDialog.dirRtl : t().paragraphDialog.dirLtr}</span>
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .align-picker {
    position: relative;
  }

  .align-trigger {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: var(--toolbar-btn-size);
    padding: 0 0.3rem;
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s;
  }

  .align-trigger:hover {
    background: var(--color-btn-hover);
    border-color: var(--color-primary);
  }

  .align-dropdown {
    position: absolute;
    top: calc(100% + 3px);
    inset-inline-start: 0;
    min-width: 130px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
    z-index: 200;
    padding: 2px;
    display: flex;
    flex-direction: column;
  }

  /* Ruled and pinned like the font list's headings. */
  .align-section-label {
    position: sticky;
    top: 0;
    z-index: 1;
    padding: 0.3rem 0.6rem;
    font-size: 0.65rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--color-text);
    background: var(--color-surface);
    border-bottom: 1px solid var(--color-text-muted);
    font-family: var(--font-sans);
    user-select: none;
  }

  .align-section-label:not(:first-child) {
    margin-top: 6px;
  }

  .align-option {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    padding: 0.35rem 0.6rem;
    border: none;
    border-radius: calc(var(--radius) - 2px);
    background: transparent;
    color: var(--color-text);
    font-size: 0.85rem;
    font-family: var(--font-sans);
    text-align: start;
    cursor: pointer;
    white-space: nowrap;
    transition: background 0.1s;
  }

  .align-option:hover:not(:disabled) {
    background: var(--color-btn-hover);
  }

  .align-option:disabled { opacity: 0.4; cursor: default; }

  .align-option.active {
    background: var(--color-primary);
    color: white;
  }
</style>
