<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor, ChainedCommands } from '@tiptap/core';
  import { isHeaderStyled } from '../editor/extensions/tableHeaderRow';
  import IslandMenu from './toolbar/IslandMenu.svelte';
  import { closeMenu, isMenuOpen } from './ribbon/menu.svelte';
  import type { IconName } from './ribbon/icons';
  import type { Snippet } from 'svelte';
  import Icon from './ribbon/Icon.svelte';
  import { CELL_ALIGNS, alignCells, cellAlignAt, TABLE_SELECTS, cellAttr, cellHAlign, repeatsHeader, toggleRepeatHeader } from './tableCells';
  import ColorPicker from './ColorPicker.svelte';
  import TableBorderPicker from './TableBorderPicker.svelte';
  import { openTableProperties } from '../editor/extensions/tableProperties';
  import TableStylePicker from './TableStylePicker.svelte';
  import { t } from '../i18n/i18n.svelte';
  import { openTableConvert } from '../editor/extensions/tableConvert';
  import { keepEditorFocus, keepInView, type Span } from './toolbar/island';

  let {
    editor,
    top,
    left,
    placed = false,
    below = false,
    clear,
    tick,
    onDialog,
  }: {
    editor: Editor | null;
    top: number;
    left: number;
    /** `left` and `top` are its own corner, found in view already (a phone). */
    placed?: boolean;
    /** Hangs under `top` instead of above it. */
    below?: boolean;
    /** The caret's cell and line, which the bar leaves free. */
    clear?: Span[];
    tick: number;
    onDialog: (which: 'split' | 'sort' | 'formula') => void;
  } = $props();

  // Run a table command without disturbing the cell selection: preventDefault on
  // mousedown keeps focus/selection in the editor, then .focus() in the chain
  // re-anchors to that selection so the row/column lands at the active cell.

  function run(cmd: (chain: ChainedCommands) => ChainedCommands) {
    if (!editor) return;
    cmd(editor.chain().focus()).run();
  }

  // Merge needs a multi-cell selection; re-evaluated per transaction via `tick`.
  const canMerge = $derived(tick >= 0 && !!editor && editor.can().mergeCells());

  // Whether the header row / first column area is on. With a table style that is its
  // Table Style Option (the same flag the gallery's checkbox shows), else the manual
  // header shading — so the two surfaces share one state, and one label.
  const isHeaderRow = $derived(tick >= 0 && !!editor && isHeaderStyled(editor.state, 'row'));

  const currentCellColor = $derived(tick >= 0 && editor ? cellAttr(editor.state, 'backgroundColor') : null);
  // Where the content sits in the cell box; null = top, the default in both formats.
  const cellVAlign = $derived(tick >= 0 && editor ? cellAttr(editor.state, 'verticalAlign') : null);
  const cellAlign = $derived(tick >= 0 && editor ? cellAlignAt(cellVAlign, cellHAlign(editor.view)) : undefined);
  const repeatHeader = $derived(tick >= 0 && !!editor && repeatsHeader(editor.state));


  // The More menu's open submenu; gone with the menu.
  let openSub = $state<'select' | 'autofit' | null>(null);
  $effect(() => { if (!isMenuOpen('tableMore')) openSub = null; });
  // The pointer may cross a hair of gap on its way into the panel: leaving waits a moment.
  let leaving: ReturnType<typeof setTimeout> | undefined;
  function hoverSub(key: 'select' | 'autofit' | null) {
    clearTimeout(leaving);
    if (key) openSub = key;
    else leaving = setTimeout(() => (openSub = null), 200);
  }
  const rtl = (el: Element) => getComputedStyle(el).direction === 'rtl';
  const towardsEnd = (e: KeyboardEvent) => e.key === (rtl(e.currentTarget as Element) ? 'ArrowLeft' : 'ArrowRight');
  const towardsStart = (e: KeyboardEvent) => e.key === (rtl(e.currentTarget as Element) ? 'ArrowRight' : 'ArrowLeft');

  function subTriggerKey(e: KeyboardEvent, key: 'select' | 'autofit') {
    if (!towardsEnd(e) && e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    const trigger = e.currentTarget as HTMLElement;
    openSub = key;
    requestAnimationFrame(() => trigger.parentElement?.querySelector<HTMLElement>('.sub-menu button')?.focus());
  }

  // Up and down walk the items; Escape or the arrow back returns to the trigger.
  function subMenuKey(e: KeyboardEvent) {
    const panel = e.currentTarget as HTMLElement;
    const items = [...panel.querySelectorAll<HTMLElement>('button:not(:disabled)')];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    } else if (e.key === 'Escape' || towardsStart(e)) {
      e.preventDefault();
      e.stopPropagation();
      const trigger = panel.parentElement?.querySelector<HTMLElement>('.sub-trigger');
      openSub = null;
      trigger?.focus();
    }
  }

  function applyCellColor(color: string) {
    editor?.chain().focus().setCellAttribute('backgroundColor', color).run();
  }
  function clearCellColor() {
    editor?.chain().focus().setCellAttribute('backgroundColor', null).run();
  }
</script>

<div
  class="table-toolbar ui-zoom"
  class:below
  class:placed
  use:keepInView={{ left, top, clear, placed }}
  style:top="calc({top}px / var(--zoomed, 1))"
  style:left="calc({left}px / var(--zoomed, 1))"
  role="toolbar"
  tabindex="-1"
  aria-label={t().table.editing}
  onmousedown={(e) => keepEditorFocus(e, ', .color-picker')}
>
  <button
    class="tt-btn"
    title={t().table.insertRowAbove}
    data-cmd="insertAbove"
    aria-label={t().table.insertRowAbove}
    onclick={() => run((c) => c.addRowBefore())}
  >
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <rect x="1.5" y="9.5" width="15" height="7" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <line x1="1.5" y1="13" x2="16.5" y2="13" stroke="currentColor" stroke-width="1.1"/>
      <path class="tint-s tint-green" d="M9 1.5v6M6 4.5h6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
    </svg>
  </button>

  <button
    class="tt-btn"
    title={t().table.insertRowBelow}
    data-cmd="insertBelow"
    aria-label={t().table.insertRowBelow}
    onclick={() => run((c) => c.addRowAfter())}
  >
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <rect x="1.5" y="1.5" width="15" height="7" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <line x1="1.5" y1="5" x2="16.5" y2="5" stroke="currentColor" stroke-width="1.1"/>
      <path class="tint-s tint-green" d="M9 10.5v6M6 13.5h6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
    </svg>
  </button>

  <button
    class="tt-btn"
    title={t().table.insertColumnLeft}
    data-cmd="insertLeft"
    aria-label={t().table.insertColumnLeft}
    onclick={() => run((c) => c.addColumnLeft())}
  >
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <rect x="9.5" y="1.5" width="7" height="15" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <line x1="13" y1="1.5" x2="13" y2="16.5" stroke="currentColor" stroke-width="1.1"/>
      <path class="tint-s tint-green" d="M1.5 9h6M4.5 6v6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
    </svg>
  </button>

  <button
    class="tt-btn"
    title={t().table.insertColumnRight}
    data-cmd="insertRight"
    aria-label={t().table.insertColumnRight}
    onclick={() => run((c) => c.addColumnRight())}
  >
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <rect x="1.5" y="1.5" width="7" height="15" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <line x1="5" y1="1.5" x2="5" y2="16.5" stroke="currentColor" stroke-width="1.1"/>
      <path class="tint-s tint-green" d="M10.5 9h6M13.5 6v6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
    </svg>
  </button>

  <span class="tt-sep"></span>

  <button
    class="tt-btn tt-danger"
    title={t().table.deleteRow}
    data-cmd="tableDelete-deleteRow"
    aria-label={t().table.deleteRow}
    onclick={() => run((c) => c.deleteRow())}
  >
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path d="M1.5 2.5H16.5M1.5 15.5H16.5" stroke="currentColor" stroke-width="1.1" opacity="0.35"/>
      <rect x="1.5" y="6.5" width="15" height="5" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path class="tint-s tint-red" d="M2 15.5L16 2.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </svg>
  </button>

  <button
    class="tt-btn tt-danger"
    title={t().table.deleteColumn}
    data-cmd="tableDelete-deleteColumn"
    aria-label={t().table.deleteColumn}
    onclick={() => run((c) => c.deleteColumn())}
  >
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path d="M2.5 1.5V16.5M15.5 1.5V16.5" stroke="currentColor" stroke-width="1.1" opacity="0.35"/>
      <rect x="6.5" y="1.5" width="5" height="15" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <path class="tint-s tint-red" d="M2.5 16L15.5 2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </svg>
  </button>

  <button
    class="tt-btn tt-danger"
    title={t().table.deleteTable}
    data-cmd="tableDelete-deleteTable"
    aria-label={t().table.deleteTable}
    onclick={() => run((c) => c.deleteTable())}
  >
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path class="tint-s tint-red" d="M2.5 4.5h13M6.5 4.5V2h5v2.5M4.5 4.5l.8 11a1.1 1.1 0 0 0 1.1 1h5.2a1.1 1.1 0 0 0 1.1-1l.8-11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </button>

  <span class="tt-sep"></span>

  <button
    class="tt-btn"
    title={canMerge ? t().table.mergeCells : t().table.mergeNeedsCells}
    data-cmd="mergeCells"
    aria-label={t().table.mergeCells}
    disabled={!canMerge}
    onclick={() => run((c) => c.mergeCells())}
  >
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <rect x="1.5" y="3.5" width="15" height="11" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <line x1="9" y1="3.5" x2="9" y2="14.5" stroke="currentColor" stroke-width="1" stroke-dasharray="1.6 1.6"/>
      <path d="M2.5 9h4.5M7 9L4.8 6.8M7 9l-2.2 2.2M15.5 9H11M11 9l2.2-2.2M11 9l2.2 2.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </button>

  <button
    class="tt-btn"
    title={t().table.splitCells}
    data-cmd="splitCells"
    aria-label={t().table.splitCellsAria}
    onclick={() => onDialog('split')}
  >
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <rect x="1.5" y="3.5" width="15" height="11" rx="1" stroke="currentColor" stroke-width="1.3"/>
      <line x1="9" y1="3.5" x2="9" y2="14.5" stroke="currentColor" stroke-width="1.3"/>
      <path d="M7.5 9H3M3 9l2.2-2.2M3 9l2.2 2.2M10.5 9H15M15 9l-2.2-2.2M15 9l-2.2 2.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </button>

  <span class="tt-sep"></span>

  <!-- The ribbon's alignment grid, folded into a menu. -->
  <IslandMenu id="cellAlignMenu" icon={cellAlign?.icon ?? 'cellTopLeft'} cmd="cellAlignMenu" title={t().align.section}>
    <div class="align-grid">
      {#each CELL_ALIGNS as a (a.cmd)}
        <button class:selected={cellAlign === a} title={a.label()} aria-label={a.label()} data-cmd={`cellAlign-${a.cmd}`}
          onclick={() => editor && alignCells(editor, a.v, a.h)}><Icon name={a.icon} size={22} /></button>
      {/each}
    </div>
  </IslandMenu>

  <span class="tt-sep"></span>

  <span class="cmd" data-cmd="cellShading"><ColorPicker
    {editor}
    currentColor={currentCellColor}
    defaultColor="#D9D9D9"
    title={t().table.cellShading}
    chevronTitle={t().table.chooseCellColor}
    clearLabel={t().table.noFill}
    onApply={(c) => applyCellColor(c)}
    onClear={() => clearCellColor()}
  >
    {#snippet icon()}
      <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M7.5 2.5l6 6-5 5a1.4 1.4 0 0 1-2 0l-4-4a1.4 1.4 0 0 1 0-2z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M7.5 2.5L6 1" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
        <path d="M15 12c0 1-.7 2-1.5 2S12 13 12 12c0-.8 1.5-2.3 1.5-2.3S15 11.2 15 12z" fill="currentColor" stroke="none"/>
      </svg>
    {/snippet}
  </ColorPicker></span>

  <span class="cmd" data-cmd="tableBorders"><TableBorderPicker {editor} {tick} /></span>

  <span class="cmd" data-cmd="tableStyle"><TableStylePicker {editor} {tick} /></span>


  <span class="tt-sep"></span>

  <!-- The table's less frequent commands; the rest live in the ribbon's two table tabs,
       the context menu and Table Properties. -->
  <IslandMenu id="tableMore" icon="more" cmd="tableMore" title={t().table.more} align="right">
    <div class="more-list">
      {@render sub('select', 'selectTable', t().table.select, selectItems)}
      {@render sub('autofit', 'autofitContent', t().table.autofit, autofitItems)}
      <hr />
      <button role="menuitemcheckbox" aria-checked={isHeaderRow} data-cmd="headerRow" onclick={() => run((c) => c.toggleHeaderRowStyle())}>
        <Icon name="headerRow" size={16} />{t().styles.regions.headerRow}{@render check(isHeaderRow)}</button>
      <!-- The structural header: the first row again on every page the table runs on to. -->
      <button role="menuitemcheckbox" aria-checked={repeatHeader} data-cmd="repeatHeaderRow" title={t().ribbon.repeatHeaderRowHint}
        onclick={() => run((c) => toggleRepeatHeader(c, editor!.state))}>
        <Icon name="repeatHeader" size={16} />{t().ribbon.repeatHeaderRow}{@render check(repeatHeader)}</button>
      <hr />
      <button data-cmd="sort" onclick={() => { closeMenu(); onDialog('sort'); }}><Icon name="sortRows" size={16} />{t().table.sortAria}…</button>
      <button data-cmd="tableFormula" onclick={() => { closeMenu(); onDialog('formula'); }}><Icon name="formula" size={16} />{t().table.formulaAria}…</button>
      <button data-cmd="tableToText" onclick={() => { closeMenu(); openTableConvert('toText'); }}><Icon name="tableToText" size={16} />{t().table.tableToText}…</button>
      <hr />
      <button data-cmd="tableProperties" onclick={() => { closeMenu(); openTableProperties(); }}><Icon name="tableProperties" size={16} />{t().tableProps.menu}</button>
    </div>
  </IslandMenu>
</div>

{#snippet selectItems()}
  {#each TABLE_SELECTS as s}
    <button role="menuitem" data-cmd={`tableSelect-${s.key}`} onclick={() => { closeMenu(); run(s.cmd); }}><Icon name={s.icon} size={16} />{s.label()}</button>
  {/each}
{/snippet}

{#snippet autofitItems()}
  <button role="menuitem" data-cmd="autofitContent" onclick={() => run((c) => c.autofitContent())}><Icon name="autofitContent" size={16} />{t().ribbon.autofitContent}</button>
  <button role="menuitem" data-cmd="autofitWindow" onclick={() => run((c) => c.autofitWindow())}><Icon name="autofitWindow" size={16} />{t().ribbon.autofitWindow}</button>
  <button role="menuitem" data-cmd="fixedColumnWidth" onclick={() => run((c) => c.fixedColumnWidth())}><Icon name="fixedColumnWidth" size={16} />{t().ribbon.fixedColumnWidth}</button>
  <button role="menuitem" data-cmd="distributeRows" onclick={() => run((c) => c.distributeRows())}><Icon name="distributeRows" size={16} />{t().ribbon.distributeRows}</button>
  <button role="menuitem" data-cmd="distributeColumns" onclick={() => run((c) => c.distributeColumns())}><Icon name="distributeCols" size={16} />{t().ribbon.distributeColumns}</button>
{/snippet}

<!-- A row that opens its items beside the menu: on hover, on click, or with the arrow
     towards the end side (Enter, Space too); the other arrow or Escape goes back. A finger's
     tap is a click alone, and opens them below their row. -->
{#snippet sub(key: 'select' | 'autofit', icon: IconName, label: string, items: Snippet)}
  <div class="sub-wrap" role="none" onpointerenter={(e) => e.pointerType === 'mouse' && hoverSub(key)} onpointerleave={(e) => e.pointerType === 'mouse' && hoverSub(null)}>
    <button class="sub-trigger" data-cmd={`tableMore-${key}`} aria-haspopup="menu" aria-expanded={openSub === key}
      onclick={() => (openSub = openSub === key ? null : key)} onkeydown={(e) => subTriggerKey(e, key)}>
      <Icon name={icon} size={16} />{label}<span class="sub-arrow" aria-hidden="true">›</span></button>
    <!-- Always there, hidden while closed: the command search clicks its items through the More menu. -->
    <div class="island-menu sub-menu" role="menu" tabindex="-1" hidden={openSub !== key} onkeydown={subMenuKey}>{@render items()}</div>
  </div>
{/snippet}

{#snippet check(on: boolean)}<span class="menu-check">{on ? '✓' : ''}</span>{/snippet}

<style>
  /* Under the table, where the line above it would be covered (Editor.svelte). */
  .table-toolbar:is(.below, .placed) { transform: none; }
  .table-toolbar {
    /* The island's menu triggers take the floating toolbars' button size. */
    --toolbar-btn-size: 1.7rem;
    position: absolute;
    /* Sit just above the table's top-left corner. */
    transform: translateY(calc(-100% - 6px));
    z-index: 150;
    display: flex;
    /* Wider than the window (a large interface size): it wraps rather than running off. */
    flex-wrap: wrap;
    max-width: calc(100vw / var(--zoomed, 1) - 16px);
    align-items: center;
    gap: 1px;
    padding: 3px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14);
    /* The toolbar is a sibling of the zoomed .paper, so it renders at a constant
       size regardless of editor zoom. */
  }

  .tt-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.7rem;
    height: 1.7rem;
    min-width: unset;
    padding: 0;
    border: none;
    border-radius: calc(var(--radius) - 2px);
    background: transparent;
    color: var(--color-text);
    cursor: pointer;
    transition: background 0.12s, color 0.12s;
  }

  .tt-btn:hover:not(:disabled) {
    background: var(--color-btn-hover);
  }

  .tt-btn:disabled {
    opacity: 0.35;
    cursor: default;
  }


  .tt-danger:hover {
    background: #fdecea;
    color: #c0392b;
  }

  /* Marks a reused picker for the command search without adding a box around it. */
  .cmd { display: contents; }

  .tt-sep {
    width: 1px;
    height: 1.1rem;
    margin: 0 2px;
    background: var(--color-border);
  }
  /* As wide as its nine glyphs, not the menus' list width. */
  :global(.island-menu):has(> .align-grid) { min-width: 0; }
  .align-grid { display: grid; grid-template-columns: repeat(3, auto); gap: 0; }
  .align-grid button { justify-content: center; width: auto; padding: 2px; }
  /* Short enough not to scroll, so a submenu can stand out beside it. */
  :global(.island-menu):has(> .more-list) { overflow: visible; }
  .more-list { display: flex; flex-direction: column; }
  .more-list .menu-check { margin-inline-start: auto; padding-inline-start: 12px; }
  .sub-wrap { position: relative; display: flex; flex-direction: column; }
  .sub-arrow { margin-inline-start: auto; padding-inline-start: 12px; font-size: 1rem; line-height: 1; }
  :global(:dir(rtl)) .sub-arrow { transform: scaleX(-1); }
  .sub-trigger[aria-expanded='true'] { background: var(--color-btn-hover); }
  .sub-menu { top: -3px; inset-inline-start: 100%; }
  @media (pointer: coarse) {
    .sub-menu { position: static; max-height: none; border: none; box-shadow: none; padding-inline-start: 1.2rem; }
    .sub-arrow { rotate: 90deg; }
  }
  .sub-menu[hidden] { display: none; }
</style>
