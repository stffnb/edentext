<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { fitPanel } from './toolbar/island';
  import { backCloses } from '../utils/backButton.svelte';
  import { popover } from './ribbon/menu.svelte';
  import type { Editor } from '@tiptap/core';
  import type { EditorState } from '@tiptap/pm/state';
  import type { DraftStep } from '../editor/draft';
  import { BORDER_LINES, activeBorderPresets, cellDiagonals, parseBorderAttr, type BorderLine, type BorderPreset, type Diagonal } from '../editor/extensions/tableCellBorders';
  import { selectionTableRtl } from '../editor/extensions/tableView';
  import { t } from '../i18n/i18n.svelte';
  import ColorPicker from './ColorPicker.svelte';
  import BorderWidthBox from './BorderWidthBox.svelte';

  // `inline` draws the panel alone, without its trigger: the table properties dialog's tab.
  // `draft` stands in for the editor there: the state to show, and what takes a change.
  let { editor, tick, inline = false, draft }: {
    editor: Editor | null; tick: number; inline?: boolean; draft?: { state: EditorState; rtl: boolean; put: (step: DraftStep) => void };
  } = $props();

  let open = $state(false);
  backCloses(() => open, () => (open = false));
  // Pen settings: presets apply with the currently chosen line, width and color.
  let widthPt = $state(0.5);
  let color = $state('#000000');
  let line = $state<BorderLine>('solid');

  const WIDTHS = [0.5, 1, 1.5, 2.25, 3];
  // Preset icons: 6 segments (outer edges + the two inner grid lines); "on" segments
  // draw solid, the rest as faint guides.
  type Seg = 'top' | 'right' | 'bottom' | 'left' | 'h' | 'v';
  const SEG_PATH: Record<Seg, string> = {
    top: 'M1 1H17', right: 'M17 1V17', bottom: 'M1 17H17', left: 'M1 1V17',
    h: 'M1 9H17', v: 'M9 1V17',
  };
  const ALL_SEGS: Seg[] = ['top', 'right', 'bottom', 'left', 'h', 'v'];
  const PRESETS: { id: BorderPreset | 'none'; on: Seg[] }[] = [
    { id: 'all', on: ['top', 'right', 'bottom', 'left', 'h', 'v'] },
    { id: 'outer', on: ['top', 'right', 'bottom', 'left'] },
    { id: 'inner', on: ['h', 'v'] },
    { id: 'innerH', on: ['h'] },
    { id: 'innerV', on: ['v'] },
    { id: 'top', on: ['top'] },
    { id: 'bottom', on: ['bottom'] },
    { id: 'left', on: ['left'] },
    { id: 'right', on: ['right'] },
    { id: 'none', on: [] },
  ];

  // Button states, re-read per transaction (tick) and pen change: a preset
  // is active when its boundaries all render the pen border; 'none' when borderless.
  const st = $derived(draft?.state ?? (tick >= 0 && editor ? editor.state : null));
  const active = $derived(st ? activeBorderPresets(st, { widthPt, color, line }) : null);
  // The buttons name the side the reader sees; a cell's left faces the column before it,
  // which a right-to-left table draws on the right.
  const mirrored = $derived(draft ? draft.rtl : tick >= 0 && !!editor && selectionTableRtl(editor.view));
  const sideOf = (id: BorderPreset): BorderPreset =>
    mirrored && id === 'left' ? 'right' : mirrored && id === 'right' ? 'left' : id;

  // Clicking an inactive preset applies the pen; clicking an active one toggles those
  // borders off. The panel stays open so the states visibly update.
  function run(step: DraftStep) {
    if (draft) draft.put(step);
    else if (editor) step(editor.chain().focus()).run();
  }
  function apply(id: BorderPreset | 'none') {
    const side = id === 'none' ? 'all' : sideOf(id);
    const pen = id === 'none' || active?.[side] ? null : { widthPt, color, line };
    run((c) => c.setTableBorders(side, pen));
  }

  // The diagonals (the dialog's tab only): lit when the selection's first cell has the
  // pen's line, a click on a lit one takes it off, else draws the pen across every cell.
  const diagonals = $derived(st ? cellDiagonals(st) : null);
  const diagonalLit = (d: Diagonal) => {
    const b = parseBorderAttr(diagonals?.[d]);
    return !!b && b !== 'none' && Math.abs(b.widthPt - widthPt) < 0.01 && b.color === color.toUpperCase() && b.line === line;
  };
  function toggleDiagonal(d: Diagonal) {
    const pen = diagonalLit(d) ? null : { widthPt, color, line };
    run((c) => c.setCellDiagonal(d, pen));
  }
</script>

{#snippet panel()}
  <div class="bp-title">{t().borders.title}</div>
  <div class="bp-presets">
    {#each PRESETS as preset}
      <button
        class="bp-preset"
        class:active={!!active?.[preset.id === 'none' ? preset.id : sideOf(preset.id)]}
        title={t().borders[preset.id]}
        aria-label={t().borders[preset.id]}
        aria-pressed={!!active?.[preset.id === 'none' ? preset.id : sideOf(preset.id)]}
        onclick={() => apply(preset.id)}
      >
        {#if preset.id === 'none'}
          <!-- Prohibition sign over a faint grid: unmistakably "remove borders". -->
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

  {#if inline}
    <div class="bp-title">{t().borders.diagonals}</div>
    <div class="bp-presets">
      {#each [['diagonalDown', 'M1 1L17 17'], ['diagonalUp', 'M1 17L17 1']] as [d, path]}
        <button class="bp-preset" data-diagonal={d} class:active={diagonalLit(d as Diagonal)} title={t().borders[d as Diagonal]}
          aria-label={t().borders[d as Diagonal]} aria-pressed={diagonalLit(d as Diagonal)} onclick={() => toggleDiagonal(d as Diagonal)}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <rect x="1" y="1" width="16" height="16" stroke="currentColor" stroke-width="1" opacity="0.22" stroke-dasharray="2 1.5"/>
            <path d={path} stroke="currentColor" stroke-width="1.7"/>
          </svg>
        </button>
      {/each}
    </div>
  {/if}

  <div class="bp-title">{t().borders.lineStyle}</div>
  <select class="bp-line" value={line} aria-label={t().borders.lineStyle} onchange={(e) => (line = e.currentTarget.value as BorderLine)}>
    {#each BORDER_LINES as l}<option value={l}>{t().ribbon.lineStyles[l]}</option>{/each}
  </select>

  <div class="bp-title">{t().borders.lineWidth}</div>
  <BorderWidthBox value={String(widthPt)} presets={WIDTHS} none={false} onChange={(w) => (widthPt = Number(w))} />

  <div class="bp-title">{t().borders.lineColor}</div>
  <ColorPicker
    editor={null}
    currentColor={color}
    defaultColor={color}
    title={t().borders.lineColor}
    chevronTitle={t().borders.lineColor}
    clearLabel={t().color.automatic}
    onApply={(c) => (color = c)}
    onClear={() => (color = '#000000')}
  />
{/snippet}

{#if inline}
  <div class="bp-inline">{@render panel()}</div>
{:else}
<div class="border-picker" use:popover={() => (open = false)}>
  <button
    class="bp-trigger"
    class:active={open}
    title={t().borders.title}
    aria-label={t().borders.title}
    aria-haspopup="dialog" aria-expanded={open}
    onclick={() => (open = !open)}
  >
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <rect x="1.5" y="1.5" width="15" height="15" stroke="currentColor" stroke-width="1.3"/>
      <path d="M9 1.5V16.5" stroke="currentColor" stroke-width="1.1" stroke-dasharray="1.9 1.375"/>
      <path d="M1.5 9H16.5" stroke="currentColor" stroke-width="1.1" stroke-dasharray="1.9 1.375"/>
    </svg>
    <svg class="bp-chevron" width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
      <path d="M1 2.5l3 3 3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </button>

  {#if open}
    <div class="bp-dropdown" use:fitPanel>{@render panel()}</div>
  {/if}
</div>
{/if}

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

  .bp-inline { display: flex; flex-direction: column; gap: 4px; width: max-content; }

  .bp-line {
    height: 26px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
    font-family: var(--font-sans);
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
    grid-template-columns: repeat(5, 1fr);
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

  .bp-preset.active {
    outline: 2px solid var(--color-primary);
    outline-offset: -1px;
  }


</style>
