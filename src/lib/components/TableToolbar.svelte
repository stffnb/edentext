<script lang="ts">
  import type { Editor, ChainedCommands } from '@tiptap/core';
  import { isHeaderStyled } from '../editor/extensions/tableHeaderRow';
  import type { CellPadding } from '../editor/extensions/tableCellPadding';
  import { cellSideIndex } from '../editor/extensions/tableView';
  import { tableGeometry } from '../editor/extensions/tableDistribute';
  import IslandMenu from './toolbar/IslandMenu.svelte';
  import { closeMenu } from './ribbon/menu.svelte';
  import CaptionDialog from './CaptionDialog.svelte';
  import Icon from './ribbon/Icon.svelte';
  import { CELL_ALIGNS, TABLE_ALIGNS, TEXT_FLOWS, alignCells, cellAlignAt, TABLE_MOVES, TABLE_SELECTS, tableMoveState, cellAttr, cellHAlign, cellPadding, repeatsHeader, rowMayBreak, toggleRepeatHeader } from './tableCells';
  import ColorPicker from './ColorPicker.svelte';
  import TableBorderPicker from './TableBorderPicker.svelte';
  import { openTableProperties } from '../editor/extensions/tableProperties';
  import TableStylePicker from './TableStylePicker.svelte';
  import { numberRecognition, setNumberRecognition } from '../storage/tableOptions.svelte';
  import { t } from '../i18n/i18n.svelte';
  import { openTableConvert } from '../editor/extensions/tableConvert';
  import { formatLength, parseLength, unitSymbol } from '../i18n/lengthUnit.svelte';
  import { keepEditorFocus, keepInView } from './toolbar/island';

  let {
    editor,
    top,
    left,
    below = false,
    tick,
    onDialog,
  }: {
    editor: Editor | null;
    top: number;
    left: number;
    /** Hangs under `top` instead of above it. */
    below?: boolean;
    tick: number;
    onDialog: (which: 'split' | 'sort' | 'formula') => void;
  } = $props();

  // Run a table command without disturbing the cell selection: preventDefault on
  // mousedown keeps focus/selection in the editor, then .focus() in the chain
  // re-anchors to that selection so the row/column lands at the active cell.
  // Left and right are what the reader sees; a right-to-left table's columns run mirrored.
  const sideIndex = (i: number) => (editor ? cellSideIndex(editor.view, i) : i);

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
  const isHeaderCol = $derived(tick >= 0 && !!editor && isHeaderStyled(editor.state, 'column'));
  const tableAlign = $derived(tick >= 0 && editor ? tableGeometry(editor.state)?.align : null);

  const currentCellColor = $derived(tick >= 0 && editor ? cellAttr(editor.state, 'backgroundColor') : null);
  // Where the content sits in the cell box; null = top, the default in both formats.
  const cellVAlign = $derived(tick >= 0 && editor ? cellAttr(editor.state, 'verticalAlign') : null);
  const cellAlign = $derived(tick >= 0 && editor ? cellAlignAt(cellVAlign, cellHAlign(editor.view)) : undefined);
  const textFlow = $derived(tick >= 0 && editor ? cellAttr(editor.state, 'textFlow') || null : null);
  const repeatHeader = $derived(tick >= 0 && !!editor && repeatsHeader(editor.state));
  const mayBreak = $derived(tick >= 0 && !!editor && rowMayBreak(editor.state));
  const padding = $derived(tick >= 0 && editor ? cellPadding(editor.state) : null);
  let captionOpen = $state(false);


  function setPaddingEdge(i: number, raw: string) {
    const v = parseLength(raw);
    if (!editor || !padding || isNaN(v)) return;
    const next = [...padding] as CellPadding;
    next[i] = Math.max(0, v);
    editor.chain().focus().setCellAttribute('cellPadding', next).run();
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
  use:keepInView={[left, top]}
  style="top: calc({top}px / var(--zoomed, 1)); left: calc({left}px / var(--zoomed, 1));"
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

  <!-- What the ribbon's two table tabs hold beyond the everyday commands above. -->
  <IslandMenu id="tableMore" icon="more" cmd="tableMore" title={t().table.more} align="right">
    <div class="more-cols">
      <div class="more-col">
        <div class="im-label">{t().ribbon.groups.tableData}</div>
        <button data-cmd="sort" onclick={() => { closeMenu(); onDialog('sort'); }}><Icon name="sortRows" size={16} />{t().table.sortAria}…</button>
        <button data-cmd="tableFormula" onclick={() => { closeMenu(); onDialog('formula'); }}><Icon name="formula" size={16} />{t().table.formulaAria}…</button>
        <button onclick={() => { closeMenu(); captionOpen = true; }}><Icon name="caption" size={16} />{t().ribbon.insertCaption}…</button>
        <button data-cmd="splitTable" disabled={!editor?.can().splitTable()} onclick={() => { closeMenu(); run((c) => c.splitTable()); }}><Icon name="splitTable" size={16} />{t().table.splitTable}</button>
        <button data-cmd="tableToText" onclick={() => { closeMenu(); openTableConvert('toText'); }}><Icon name="tableToText" size={16} />{t().table.tableToText}</button>
        <button role="menuitemcheckbox" aria-checked={numberRecognition()} data-cmd="numberRecognition" title={t().table.numberRecognitionHint}
          onclick={() => setNumberRecognition(!numberRecognition())}>
          <Icon name="wordCount" size={16} />{t().table.numberRecognition}{@render check(numberRecognition())}</button>
        <div class="im-label">{t().ribbon.groups.rowsColumns}</div>
        <button role="menuitemcheckbox" aria-checked={isHeaderRow} data-cmd="headerRow" onclick={() => run((c) => c.toggleHeaderRowStyle())}>
          <Icon name="headerRow" size={16} />{t().styles.regions.headerRow}{@render check(isHeaderRow)}</button>
        <button role="menuitemcheckbox" aria-checked={isHeaderCol} data-cmd="firstColumn" onclick={() => run((c) => c.toggleHeaderColumnStyle())}>
          <Icon name="firstColumn" size={16} />{t().styles.regions.firstColumn}{@render check(isHeaderCol)}</button>
        <!-- The structural header: the first row again on every page the table runs on to. -->
        <button role="menuitemcheckbox" aria-checked={repeatHeader} data-cmd="repeatHeaderRow" title={t().ribbon.repeatHeaderRowHint}
          onclick={() => run((c) => toggleRepeatHeader(c, editor!.state))}>
          <Icon name="repeatHeader" size={16} />{t().ribbon.repeatHeaderRow}{@render check(repeatHeader)}</button>
        <button role="menuitemcheckbox" aria-checked={mayBreak} data-cmd="rowBreak" title={t().ribbon.rowBreakHint}
          onclick={() => run((c) => c.setRowAttributes({ cantSplit: mayBreak }))}>
          <Icon name="rowBreak" size={16} />{t().ribbon.rowBreak}{@render check(mayBreak)}</button>
        {#each TABLE_MOVES as m}
          {@const move = tableMoveState(editor, m)}
          <button data-cmd={`tableMove-${m.key}`} disabled={!move.able} title={move.title}
            onclick={() => { closeMenu(); run(m.cmd); }}><Icon name={m.icon} size={16} />{m.label()}</button>
        {/each}
        <div class="im-label">{t().table.select}</div>
        {#each TABLE_SELECTS as s}
          <button data-cmd={`tableSelect-${s.key}`} onclick={() => { closeMenu(); run(s.cmd); }}><Icon name={s.icon} size={16} />{s.label()}</button>
        {/each}
      </div>
      <div class="more-col">
        <div class="im-label">{t().ribbon.groups.tableSize}</div>
        <button data-cmd="tableProperties" onclick={() => { closeMenu(); openTableProperties(); }}><Icon name="tableProperties" size={16} />{t().tableProps.menu}</button>
        <button data-cmd="distributeColumns" onclick={() => run((c) => c.distributeColumns())}><Icon name="distributeCols" size={16} />{t().ribbon.distributeColumns}</button>
        <button data-cmd="distributeRows" onclick={() => run((c) => c.distributeRows())}><Icon name="distributeRows" size={16} />{t().ribbon.distributeRows}</button>
        <button data-cmd="autofitWindow" onclick={() => run((c) => c.autofitWindow())}><Icon name="autofitWindow" size={16} />{t().ribbon.autofitWindow}</button>
        <button data-cmd="autofitContent" onclick={() => run((c) => c.autofitContent())}><Icon name="autofitContent" size={16} />{t().ribbon.autofitContent}</button>
        <button data-cmd="fixedColumnWidth" onclick={() => run((c) => c.fixedColumnWidth())}><Icon name="fixedColumnWidth" size={16} />{t().ribbon.fixedColumnWidth}</button>
        <div class="im-label" data-cmd="cellTextFlow">{t().table.textFlow}</div>
        <div class="icon-row">
          {#each TEXT_FLOWS as f (f.icon)}
            <button role="menuitemradio" aria-checked={textFlow === f.key} class:selected={textFlow === f.key} data-cmd={`cellTextFlow-${f.icon}`} title={f.label()} aria-label={f.label()}
              onclick={() => run((c) => c.setCellAttribute('textFlow', f.key))}><Icon name={f.icon} size={18} /></button>
          {/each}
        </div>
        <div class="im-label">{t().table.position}</div>
        <div class="icon-row">
          {#each TABLE_ALIGNS as a (a.key)}
            <button role="menuitemradio" aria-checked={tableAlign === a.key} class:selected={tableAlign === a.key} data-cmd={`tableAlign-${a.cmd}`} title={a.label()} aria-label={a.label()}
              onclick={() => run((c) => c.setTableAlign(a.key))}><Icon name={a.icon} size={18} /></button>
          {/each}
        </div>
        {#if padding}
          <div class="im-label" data-cmd="cellMargins">{t().ribbon.cellMargins} ({unitSymbol()})</div>
          <div class="im-grid">
            {#each (['top', 'right', 'bottom', 'left'] as const) as edge, i}
              <label class="im-field">
                <span>{t().toolbarExpanded.margins[edge]}</span>
                <input type="text" inputmode="decimal" value={formatLength(padding[sideIndex(i)])} onchange={(e) => setPaddingEdge(sideIndex(i), e.currentTarget.value)} />
              </label>
            {/each}
          </div>
        {/if}
      </div>
    </div>
  </IslandMenu>
</div>

<CaptionDialog bind:open={captionOpen} {editor} />

{#snippet check(on: boolean)}<span class="menu-check">{on ? '✓' : ''}</span>{/snippet}

<style>
  /* Under the table, where the line above it would be covered (Editor.svelte). */
  .table-toolbar.below { transform: none; }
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
  /* Two columns keep the panel short: commands and switches, then size and placement. */
  :global(.island-menu):has(> .more-cols) { width: max-content; }
  /* Two independent columns, a rule between them; each opens with a group label. */
  .more-cols { display: grid; grid-template-columns: auto auto; }
  .more-col { display: flex; flex-direction: column; min-width: 0; padding-block-end: 4px; }
  .more-col + .more-col { margin-inline-start: 6px; padding-inline-start: 6px; border-inline-start: 1px solid var(--color-border); }
  .more-col .im-label { padding-block-start: 0.55rem; color: var(--color-text-muted); }
  .more-col .menu-check { margin-inline-start: auto; padding-inline-start: 12px; }
  .icon-row { display: flex; gap: 2px; padding: 0 0.35rem 2px; }
  .icon-row button { width: auto; padding: 4px; }
</style>
