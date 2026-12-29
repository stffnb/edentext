<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import type { DocumentLanguage } from '../storage/documentLanguage';
  import { languageChoice } from './spellLanguage.svelte';
  import { t, uiRtl } from '../i18n/i18n.svelte';
  import type { MenuEntry } from '../editor/contextMenuItems';
  import { borrowAnchor, pickerAnchor } from './ribbon/menu.svelte';
  import ContextMenu from './ContextMenu.svelte';
  import { viewHeight } from '../utils/visibleHeight';

  let {
    value,
    other = null,
    onChange,
    editor = null,
    tick = -1,
  }: {
    value: DocumentLanguage;
    other?: string | null;
    /** Sets the whole document's language, clearing what paragraphs and runs name. */
    onChange: (code: DocumentLanguage) => void;
    editor?: Editor | null;
    tick?: number;
  } = $props();

  const choice = languageChoice(() => ({ value, other, editor, tick, onChange }));

  function entries(): MenuEntry[] {
    const detected = choice.applyDetected();
    const here = choice.here();
    return [
      ...(detected ? [detected, { kind: 'sep' }] satisfies MenuEntry[] : []),
      choice.none(),
      { kind: 'sep' },
      { kind: 'item', label: t().spellPicker.forAllText, disabled: true, run: () => {} },
      ...choice.forDocument(),
      ...(here ? [{ kind: 'sep' }, { kind: 'sub', ...here }] satisfies MenuEntry[] : []),
      { kind: 'sep' },
      choice.auto(),
    ];
  }

  // A menu of our own rather than a native list: macOS centres that on the chosen entry,
  // which in the status bar leaves it a sliver that has to be scrolled.
  let menu = $state<{ items: MenuEntry[]; x: number; y: number } | null>(null);
  let button: HTMLButtonElement | undefined = $state();
  let closedAt = 0;

  function close() {
    // A press on the button closes the menu ahead of its own click, which must not reopen it.
    if (button?.matches(':hover')) closedAt = performance.now();
    menu = null;
    queueMicrotask(() => { if (!document.activeElement || document.activeElement === document.body) button?.focus(); });
  }

  function toggle() {
    if (menu || performance.now() - closedAt < 300 || !button) { menu = null; return; }
    const at = pickerAnchor(button);
    if (!at) return;
    const { box, bottom } = at;
    // In the lower half the menu opens upward: placed at the top edge, it flips above it.
    const up = box.top > viewHeight() / 2;
    menu = { items: entries(), x: uiRtl() ? box.right : box.left, y: up ? box.top - 2 : bottom + 2 };
  }
</script>

<button class="lang-picker" class:open={!!menu} bind:this={button} onclick={toggle}
  aria-haspopup="menu" aria-expanded={!!menu} aria-label={t().spellPicker.label} title={t().spellPicker.label}>
  <svg width="13" height="13" viewBox="0 0 18 18" fill="none" aria-hidden="true">
    <path d="M2 13l3-8 3 8M3.2 10.5h3.6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M11 14.5l1.6-1.6 1.6 1.6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
  <span>{choice.shown}</span>
</button>
{#if menu}
  <div class="menu-layer" use:borrowAnchor>
    <ContextMenu top={menu.y} left={menu.x} items={menu.items} onClose={close} heading={t().spellPicker.label} />
  </div>
{/if}

<style>
  .lang-picker {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    border: none;
    background: transparent;
    color: var(--color-text);
    font-family: var(--font-sans);
    font-size: 0.75rem;
    padding: 1px 2px;
    border-radius: 2px;
    cursor: pointer;
    white-space: nowrap;
  }

  .lang-picker svg {
    flex: none;
    opacity: 0.8;
  }

  .lang-picker:hover:not(:disabled), .lang-picker.open {
    background: var(--color-btn-hover);
  }

  .lang-picker:disabled { opacity: 0.4; cursor: default; }

  .menu-layer { position: fixed; inset: 0; z-index: 300; pointer-events: none; }
  .menu-layer :global(.cm-menu) { pointer-events: auto; }
</style>
