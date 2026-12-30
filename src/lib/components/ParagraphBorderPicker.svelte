<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { backCloses } from '../utils/backButton.svelte';
  import { popover } from './ribbon/menu.svelte';
  import type { Editor } from '@tiptap/core';
  import { activeParagraphBorderPresets, linesBetween, type ParaBorderPreset } from '../editor/extensions/paragraphBox';
  import { t } from '../i18n/i18n.svelte';
  import BorderWidthBox from './BorderWidthBox.svelte';
  import Icon from './ribbon/Icon.svelte';

  let { editor, tick }: { editor: Editor | null; tick: number } = $props();

  let open = $state(false);
  backCloses(() => open, () => (open = false));
  // Pen settings: presets apply with the currently chosen width/color.
  let widthPt = $state(0.5);
  let color = $state('#000000');

  const WIDTHS = [0.5, 1, 1.5, 2.25, 3];
  const COLORS = [
    ['#000000', '#1A1A1A', '#333333', '#4D4D4D', '#666666', '#808080', '#999999', '#B3B3B3', '#CCCCCC', '#FFFFFF'],
    ['#C00000', '#FF0000', '#FFC000', '#FFFF00', '#92D050', '#00B050', '#00B0F0', '#0070C0', '#002060', '#7030A0'],
  ];

  // A paragraph box has only its four edges (no inner grid lines).
  type Seg = 'top' | 'right' | 'bottom' | 'left';
  const SEG_PATH: Record<Seg, string> = {
    top: 'M1 1H17', right: 'M17 1V17', bottom: 'M1 17H17', left: 'M1 1V17',
  };
  const ALL_SEGS: Seg[] = ['top', 'right', 'bottom', 'left'];
  const PRESETS: { id: ParaBorderPreset | 'none'; on: Seg[] }[] = [
    { id: 'all', on: ['top', 'right', 'bottom', 'left'] },
    { id: 'top', on: ['top'] },
    { id: 'bottom', on: ['bottom'] },
    { id: 'left', on: ['left'] },
    { id: 'right', on: ['right'] },
    { id: 'none', on: [] },
  ];

  const active = $derived(
    tick >= 0 && editor ? activeParagraphBorderPresets(editor.state, { widthPt, color }) : null,
  );

  const between = $derived(tick >= 0 && editor ? linesBetween(editor.state) : null);

  // Clicking an inactive preset applies the pen; an active one toggles those borders off.
  function apply(id: ParaBorderPreset | 'none') {
    if (!editor) return;
    if (id === 'none') editor.chain().focus().setParagraphBorders('all', null).run();
    else if (active?.[id]) editor.chain().focus().setParagraphBorders(id, null).run();
    else editor.chain().focus().setParagraphBorders(id, { widthPt, color }).run();
  }

</script>

<div class="border-picker" use:popover={() => (open = false)}>
  <button
    class="bp-trigger"
    class:active={open}
    title={t().toolbarExpanded.paragraphBorders}
    aria-label={t().toolbarExpanded.paragraphBorders}
    aria-haspopup="dialog" aria-expanded={open}
    onclick={() => (open = !open)}
  >
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <rect x="1.5" y="4" width="15" height="10" stroke="currentColor" stroke-width="1.3"/>
      <path d="M4 7H14M4 11H11" stroke="currentColor" stroke-width="1" opacity="0.5"/>
    </svg>
    <svg class="bp-chevron" width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
      <path d="M1 2.5l3 3 3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </button>

  {#if open}
    <div class="bp-dropdown">
      <div class="bp-title">{t().toolbarExpanded.paragraphBorders}</div>
      <div class="bp-presets">
        {#each PRESETS as preset}
          <button
            class="bp-preset"
            class:active={!!active?.[preset.id]}
            title={t().borders[preset.id]}
            aria-label={t().borders[preset.id]}
            aria-pressed={!!active?.[preset.id]}
            onclick={() => apply(preset.id)}
          >
            {#if preset.id === 'none'}
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                {#each ALL_SEGS as seg}
                  <path d={SEG_PATH[seg]} stroke="currentColor" stroke-width="1" opacity="0.22" stroke-dasharray="2 1.5"/>
                {/each}
                <circle cx="9" cy="9" r="5.5" fill="var(--color-surface)" stroke="currentColor" stroke-width="1.3"/>
                <path d="M5.2 12.8L12.8 5.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
              </svg>
            {:else}
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                {#each ALL_SEGS as seg}
                  {#if !preset.on.includes(seg)}
                    <path d={SEG_PATH[seg]} stroke="currentColor" stroke-width="1" opacity="0.22" stroke-dasharray="2 1.5"/>
                  {/if}
                {/each}
                {#each preset.on as seg}
                  <path d={SEG_PATH[seg]} stroke="currentColor" stroke-width="1.7"/>
                {/each}
              </svg>
            {/if}
          </button>
        {/each}
      </div>
      <button class="bp-item" class:active={!!between} data-cmd="linesBetween" aria-pressed={!!between} disabled={between === null}
        title={between === null ? t().borders.betweenHint : t().borders.between}
        onclick={() => editor?.chain().focus().setLinesBetween(!between).run()}>
        <Icon name="linesBetween" size={16} />{t().borders.between}
      </button>
      <!-- A rule between paragraphs is an insert, not a border, but lives here as in the usual word processors. -->
      <button class="bp-item" data-cmd="horizontalLine" onclick={() => { open = false; editor?.chain().focus().insertHorizontalLine().run(); }}>
        <Icon name="horizontalLine" size={16} />{t().ribbon.horizontalLine}
      </button>

      <div class="bp-title">{t().borders.lineWidth}</div>
      <BorderWidthBox value={String(widthPt)} presets={WIDTHS} none={false} onChange={(w) => (widthPt = Number(w))} />

      <div class="bp-title">{t().borders.lineColor}</div>
      <div class="bp-colors">
        {#each COLORS as row}
          <div class="bp-color-row">
            {#each row as c}
              <button
                class="bp-color"
                class:active={color === c}
                style="background: {c}"
                title={c}
                aria-label={c}
                onclick={() => (color = c)}
              ></button>
            {/each}
          </div>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .border-picker {
    position: relative;
  }

  .bp-trigger {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 1px;
    height: 1.7rem;
    min-width: unset;
    padding: 0 3px;
    border: none;
    border-radius: calc(var(--radius) - 2px);
    background: transparent;
    color: var(--color-text);
    cursor: pointer;
    transition: background 0.12s, color 0.12s;
  }

  .bp-trigger:hover,
  .bp-trigger.active {
    background: var(--color-btn-hover);
  }

  .bp-chevron {
    flex-shrink: 0;
  }

  .bp-dropdown {
    position: absolute;
    top: calc(100% + 3px);
    inset-inline-start: 0;
    z-index: 200;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
  }

  .bp-title {
    padding: 0.1rem 0.2rem 0.2rem;
    font-size: 0.65rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--color-text);
    font-family: var(--font-sans);
    user-select: none;
  }

  .bp-presets {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 2px;
  }

  .bp-preset {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.9rem;
    height: 1.9rem;
    min-width: unset;
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: calc(var(--radius) - 2px);
    background: transparent;
    color: var(--color-text);
    cursor: pointer;
    transition: background 0.1s;
  }

  .bp-preset:hover {
    background: var(--color-btn-hover);
  }

  .bp-item {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.3rem 0.35rem;
    border: none;
    border-radius: calc(var(--radius) - 2px);
    background: transparent;
    color: var(--color-text);
    font: inherit;
    font-size: 0.8rem;
    text-align: start;
    cursor: pointer;
  }

  .bp-item:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .bp-item:hover:not(:disabled) {
    background: var(--color-btn-hover);
  }

  .bp-preset.active,
  .bp-item.active {
    outline: 2px solid var(--color-primary);
    outline-offset: -1px;
  }


  .bp-colors {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .bp-color-row {
    display: flex;
    gap: 2px;
  }

  .bp-color {
    width: 18px;
    height: 18px;
    min-width: unset;
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: 2px;
    cursor: pointer;
    transition: transform 0.05s;
  }

  .bp-color:hover {
    transform: scale(1.15);
  }

  .bp-color.active {
    outline: 2px solid var(--color-primary);
    outline-offset: 1px;
  }
</style>
