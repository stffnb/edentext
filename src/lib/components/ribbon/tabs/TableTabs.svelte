<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { heldFields } from '../../heldFields';
  import type { Editor, ChainedCommands } from '@tiptap/core';
  import { isInTable, selectedRect } from '../../../editor/extensions/tableSelection';
  import { CELL_ALIGNS, TABLE_ALIGNS, TEXT_FLOWS, alignCells, TABLE_MOVES, TABLE_SELECTS, tableMoveState, cellAttr, cellHAlign, cellPadding, setCellMargin, repeatsHeader, rowMayBreak, toggleRepeatHeader } from '../../tableCells';
  import { cellSideIndex } from '../../../editor/extensions/tableView';
  import { tableGeometry } from '../../../editor/extensions/tableDistribute';
  import { autofitOf } from '../../../editor/extensions/tableAutofit';
  import { columnWidthOf, openTableProperties, rowHeightOf } from '../../../editor/extensions/tableProperties';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import Icon from '../Icon.svelte';
  import type { IconName } from '../icons';
  import ColorPicker from '../../ColorPicker.svelte';
  import TableBorderPicker from '../../TableBorderPicker.svelte';
  import TableStylePicker from '../../TableStylePicker.svelte';
  import TableSplitDialog from '../../TableSplitDialog.svelte';
  import TableSortDialog from '../../TableSortDialog.svelte';
  import TableFormulaDialog from '../../TableFormulaDialog.svelte';
  import CaptionDialog from '../../CaptionDialog.svelte';
  import { captionClicks, anchored, clickOutside, isMenuOpen, toggleMenu, closeMenu } from '../menu.svelte';
  import { isHeaderStyled } from '../../../editor/extensions/tableHeaderRow';
  import { activeTableLook, activeTableStyle, styleRegions } from '../../../editor/extensions/tableStyle';
  import { styleSheet } from '../../../styles/sheet.svelte';
  import type { TableRegion } from '../../../styles/tableStyles';
    import { currentCellFormat, currentCellFormula, currentCellName, guessFormat, guessFormula, typedFormula } from '../../../editor/extensions/tableFormula';
  import type { CellFormat } from '../../../utils/cellFormat';
  import { numberRecognition, setNumberRecognition } from '../../../storage/tableOptions.svelte';
  import { t } from '../../../i18n/i18n.svelte';
  import { openTableConvert } from '../../../editor/extensions/tableConvert';
  import { shortcutHint } from '../../../editor/shortcuts';
  import { focusInPlace } from '../../../editor/extensions/overlay';
  import { sortSetup } from '../../../editor/extensions/tableSort';
  import { formatLength, lengthAttrs, parseLength, readLength, unitSymbol, withUnit } from '../../../i18n/lengthUnit.svelte';

  // Word splits the table's contextual tabs in two: Design paints it, Layout
  // changes its shape.
  let { editor, tick, which }: {
    editor: Editor | null;
    tick: number;
    which: 'design' | 'layout';
  } = $props();

  let captionOpen = $state(false);

  function run(cmd: (chain: ChainedCommands) => ChainedCommands) {
    if (!editor) return;
    cmd(editor.chain().focus()).run();
  }

  function cancel() {
    closeMenu();
    if (editor) focusInPlace(editor.view);
  }

  const canSplitTable = $derived(tick >= 0 && !!editor && editor.can().splitTable());
  const canMerge = $derived(tick >= 0 && !!editor && editor.can().mergeCells());
  const inTable = $derived(tick >= 0 && !!editor && isInTable(editor.state));
  const autofit = $derived(tick >= 0 && inTable && editor ? autofitOf(selectedRect(editor.state).table) : null);
  // What the formula popover opens on: that of the cursor's cell.
  const NO_TABLE = { cell: null as string | null, formula: '=SUM(ABOVE)', format: null as CellFormat | null };
  const grid = $derived.by(() => {
    if (tick < 0 || !inTable || !editor) return NO_TABLE;
    return {
      cell: currentCellName(editor.state),
      formula: currentCellFormula(editor.state) || guessFormula(editor.state),
      // A formula already there keeps its format, the general one included.
      format: currentCellFormat(editor.state) ?? (currentCellFormula(editor.state) ? 'general' : null),
    };
  });
  // Word's order, rows down the first column and columns down the second. The header row
  // and first column also toggle the manual header shading when no style is set.
  const STYLE_OPTIONS: TableRegion[] = ['headerRow', 'lastRow', 'bandedRow', 'firstColumn', 'lastColumn', 'bandedColumn'];
  const styleName = $derived(tick >= 0 && editor ? activeTableStyle(editor.state) : null);
  const look = $derived(tick >= 0 && editor ? activeTableLook(editor.state) : null);
  const painted = $derived(new Set(styleRegions(styleName ? styleSheet().table?.[styleName] : undefined)));
  const isHeaderRow = $derived(tick >= 0 && !!editor && isHeaderStyled(editor.state, 'row'));
  const isHeaderCol = $derived(tick >= 0 && !!editor && isHeaderStyled(editor.state, 'column'));
  const repeatHeader = $derived(tick >= 0 && !!editor && repeatsHeader(editor.state));
  const mayBreak = $derived(tick >= 0 && !!editor && rowMayBreak(editor.state));
  const cellColor = $derived(tick >= 0 && editor ? cellAttr(editor.state, 'backgroundColor') : null);
  const vAlign = $derived(tick >= 0 && editor ? cellAttr(editor.state, 'verticalAlign') : null);
  const hAlign = $derived(tick >= 0 && inTable && editor ? cellHAlign(editor.view) : null);
  const textFlow = $derived(tick >= 0 && editor ? cellAttr(editor.state, 'textFlow') : null);
  const padding = $derived(tick >= 0 && editor ? cellPadding(editor.state) : null);
  const geometry = $derived(tick >= 0 && editor ? tableGeometry(editor.state, editor.view) : null);
  const rowHeight = $derived(tick >= 0 && editor ? rowHeightOf(editor.state) : null);
  const colWidth = $derived(tick >= 0 && editor ? columnWidthOf(editor.state, editor.view) : null);

  // Left and right are what the reader sees; a right-to-left table's columns run mirrored.
  const sideIndex = (i: number) => (editor ? cellSideIndex(editor.view, i) : i);

  function setPaddingEdge(i: number, cm: number) {
    editor?.chain().focus().command(setCellMargin(i, cm)).run();
  }

  // Word folds the three deletions into one big button's menu, so the four inserts
  // beside it are the group's whole width.
  const DELETES: { key: string; icon: IconName; label: () => string; cmd: (c: ChainedCommands) => ChainedCommands }[] = [
    { key: 'deleteRow', icon: 'deleteRow', label: () => t().table.deleteRow, cmd: (c) => c.deleteRow() },
    { key: 'deleteColumn', icon: 'deleteCol', label: () => t().table.deleteColumn, cmd: (c) => c.deleteColumn() },
    { key: 'deleteTable', icon: 'deleteTable', label: () => t().table.deleteTable, cmd: (c) => c.deleteTable() },
  ];

  const flowIcon = $derived(TEXT_FLOWS.find((f) => f.key === (textFlow || null))?.icon ?? 'textDirectionNone');
</script>

{#if which === 'design'}
  <!-- Word's Table Style Options: what of the style paints, in two columns, and the
       structural header beside them. -->
  <RibbonGroup label={t().ribbon.groups.tableOptions}>
    <div class="style-options">
      {#each STYLE_OPTIONS as region}
        {#if region === 'headerRow'}
          <label class="check-row" data-cmd="headerRow">
            <input type="checkbox" checked={isHeaderRow} disabled={!inTable} onchange={() => run((c) => c.toggleHeaderRowStyle())} />
            {t().styles.regions.headerRow}
          </label>
        {:else if region === 'firstColumn'}
          <label class="check-row" data-cmd="firstColumn">
            <input type="checkbox" checked={isHeaderCol} disabled={!inTable} onchange={() => run((c) => c.toggleHeaderColumnStyle())} />
            {t().styles.regions.firstColumn}
          </label>
        {:else}
          <label class="check-row" class:muted={!painted.has(region)} title={styleName ? undefined : t().table.styleOptionsNeedStyle}>
            <input type="checkbox" checked={!!styleName && !!look?.[region]} disabled={!styleName}
              onchange={(e) => run((c) => c.setTableLook(region, e.currentTarget.checked))} />
            {t().styles.regions[region]}
          </label>
        {/if}
      {/each}
    </div>
    <label class="check-row repeat" data-cmd="repeatHeaderRow" title={t().ribbon.repeatHeaderRowHint}>
      <input type="checkbox" checked={repeatHeader} disabled={!inTable}
        onchange={() => run((c) => toggleRepeatHeader(c, editor!.state))} />
      {t().ribbon.repeatHeaderRow}
    </label>
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().styles.tableStyles} grow>
    <div class="style-gallery" data-cmd="tableStyle"><TableStylePicker {editor} {tick} inline /></div>
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().ribbon.groups.tableDecor} onLauncher={() => openTableProperties('borders')} launcherTitle={t().tableProps.title}>
    <div class="rb-captioned" data-cmd="cellShading" use:captionClicks>
      <ColorPicker
        {editor}
        currentColor={cellColor}
        defaultColor="#D9D9D9"
        title={t().table.cellShading}
        chevronTitle={t().table.chooseCellColor}
        clearLabel={t().table.noFill}
        onApply={(c) => editor?.chain().focus().setCellAttribute('backgroundColor', c).run()}
        onClear={() => editor?.chain().focus().setCellAttribute('backgroundColor', null).run()}
        icon={shadeIcon}
      />
      <span class="rb-caption">{t().table.cellShading}</span>
    </div>
    <div class="rb-captioned" data-cmd="tableBorders" use:captionClicks>
      <TableBorderPicker {editor} {tick} />
      <span class="rb-caption">{t().borders.title}</span>
    </div>
  </RibbonGroup>
{:else}
  <RibbonGroup label={t().tableProps.tableTab}>
    <RibbonButton variant="big" icon="tableProperties" cmd="tableProperties" label={t().tableProps.button} title={t().tableProps.title}
      disabled={!inTable} onclick={() => openTableProperties()} />
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().ribbon.groups.rowsColumns}>
    <div class="rb-menu-wrap" use:clickOutside={'tableDelete'}>
      <RibbonButton
        variant="big"
        icon="deleteRow"
        cmd="tableDelete"
        label={t().common.remove}
        title={t().common.remove}
        caret
        active={isMenuOpen('tableDelete')}
        onclick={() => toggleMenu('tableDelete')}
      />
      {#if isMenuOpen('tableDelete')}
        <div class="ribbon-menu" use:anchored role="menu">
          {#each DELETES as d}
            <button role="menuitem" data-cmd={`tableDelete-${d.key}`} onclick={() => { closeMenu(); run(d.cmd); }}>
              <Icon name={d.icon} size={16} />{d.label()}
            </button>
          {/each}
        </div>
      {/if}
    </div>
    <div class="rb-menu-wrap" use:clickOutside={'tableSelect'}>
      <RibbonButton variant="big" icon="selectTable" cmd="tableSelect" label={t().table.select} title={t().table.select}
        caret disabled={!inTable} active={isMenuOpen('tableSelect')} onclick={() => toggleMenu('tableSelect')} />
      {#if isMenuOpen('tableSelect')}
        <div class="ribbon-menu" use:anchored role="menu">
          {#each TABLE_SELECTS as s}
            <button role="menuitem" data-cmd={`tableSelect-${s.key}`} onclick={() => { closeMenu(); run(s.cmd); }}>
              <Icon name={s.icon} size={16} />{s.label()}
            </button>
          {/each}
        </div>
      {/if}
    </div>
    <div class="rb-menu-wrap" use:clickOutside={'tableMove'}>
      <RibbonButton variant="big" icon="moveRowUp" cmd="tableMove" label={t().table.move} title={t().table.move}
        caret disabled={!inTable} active={isMenuOpen('tableMove')} onclick={() => toggleMenu('tableMove')} />
      {#if isMenuOpen('tableMove')}
        <div class="ribbon-menu" use:anchored role="menu">
          {#each TABLE_MOVES as m}
            {@const move = tableMoveState(editor, m)}
            <button role="menuitem" data-cmd={`tableMove-${m.key}`} disabled={!move.able} title={move.title}
              onclick={() => { closeMenu(); run(m.cmd); }}>
              <Icon name={m.icon} size={16} />{m.label()}
            </button>
          {/each}
        </div>
      {/if}
    </div>
    <div class="rb-mini-sep"></div>
    <div class="inserts">
      <RibbonButton variant="big" icon="rowAbove" cmd="insertAbove" label={t().ribbon.insertAbove} onclick={() => run((c) => c.addRowBefore())} />
      <RibbonButton variant="big" icon="rowBelow" cmd="insertBelow" label={t().ribbon.insertBelow} onclick={() => run((c) => c.addRowAfter())} />
      <RibbonButton variant="big" icon="colLeft" cmd="insertLeft" label={t().ribbon.insertLeft} onclick={() => run((c) => c.addColumnLeft())} />
      <RibbonButton variant="big" icon="colRight" cmd="insertRight" label={t().ribbon.insertRight} onclick={() => run((c) => c.addColumnRight())} />
    </div>
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().ribbon.groups.merge}>
    <RibbonButton variant="big" icon="merge" cmd="mergeCells" label={t().table.mergeCells} title={canMerge ? t().table.mergeCells : t().table.mergeNeedsCells} disabled={!canMerge} onclick={() => run((c) => c.mergeCells())} />
    <span class="rb-menu-wrap" use:clickOutside={'tableSplit'}>
      <button class="split-trigger" onclick={() => toggleMenu('tableSplit')} title={t().table.splitCells}>
        <RibbonButton variant="big" icon="split" cmd="splitCells" label={t().table.splitCellsAria} />
      </button>
      {#if isMenuOpen('tableSplit')}
        <div class="table-dialog" use:anchored>
          <TableSplitDialog {editor}
            onApply={(cols, rows) => { closeMenu(); editor?.chain().focus().splitCellInto(cols, rows).run(); }}
            onClose={cancel}
          />
        </div>
      {/if}
    </span>
    <RibbonButton variant="big" icon="splitTable" cmd="splitTable" label={t().table.splitTable} title={`${t().table.splitTable} (${shortcutHint('splitTable')})`}
      disabled={!canSplitTable} onclick={() => run((c) => c.splitTable())} />
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().align.section} onLauncher={() => openTableProperties('cell')} launcherTitle={t().tableProps.title}>
    <div class="cell-grid">
      {#each CELL_ALIGNS as a (a.cmd)}
        <RibbonButton
          cmd={`cellAlign-${a.cmd}`}
          icon={a.icon}
          title={a.label()}
          active={vAlign === a.v && hAlign === a.h}
          disabled={!inTable}
          onclick={() => editor && alignCells(editor, a.v, a.h)}
        />
      {/each}
    </div>
    <div class="rb-menu-wrap" use:clickOutside={'cellTextFlow'}>
      <RibbonButton
        variant="big"
        icon={flowIcon}
        cmd="cellTextFlow"
        label={t().table.textFlow}
        title={t().table.textFlow}
        disabled={!inTable}
        caret
        active={isMenuOpen('cellTextFlow')}
        onclick={() => toggleMenu('cellTextFlow')}
      />
      {#if isMenuOpen('cellTextFlow') && inTable}
        <div class="ribbon-menu" use:anchored role="menu">
          {#each TEXT_FLOWS as f (f.icon)}
            <button role="menuitemradio" aria-checked={(textFlow || null) === f.key} class:selected={(textFlow || null) === f.key}
              data-cmd={`cellTextFlow-${f.icon}`}
              onclick={() => { closeMenu(); run((c) => c.setCellAttribute('textFlow', f.key)); }}>
              <Icon name={f.icon} size={16} />{f.label()}
            </button>
          {/each}
        </div>
      {/if}
    </div>
    <div class="rb-menu-wrap" use:clickOutside={'cellMargins'}>
      <RibbonButton
        variant="big"
        icon="cellMargins"
        cmd="cellMargins"
        label={t().ribbon.cellMargins}
        title={t().ribbon.cellMargins}
        disabled={!padding}
        caret
        active={isMenuOpen('cellMargins')}
        onclick={() => toggleMenu('cellMargins')}
      />
      {#if isMenuOpen('cellMargins') && padding}
        <div class="ribbon-menu margin-menu" use:anchored role="menu">
          <div class="rb-menu-label">{t().ribbon.cellMargins} ({unitSymbol()})</div>
          <div class="margin-grid">
            {#each (['top', 'right', 'bottom', 'left'] as const) as edge, i}
              <label class="margin-field">
                <span>{t().toolbarExpanded.margins[edge]}</span>
                <input
                  type="text"
                  inputmode="decimal"
                  value={formatLength(padding[sideIndex(i)])}
                  onchange={(e) => {
                    const v = parseLength((e.currentTarget as HTMLInputElement).value);
                    if (!isNaN(v)) setPaddingEdge(sideIndex(i), Math.max(0, v));
                  }}
                />
              </label>
            {/each}
          </div>
        </div>
      {/if}
    </div>
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().ribbon.groups.cellSize} onLauncher={() => openTableProperties('row')} launcherTitle={t().tableProps.title}>
    <div class="gap-grid" use:heldFields={editor}>
      <label class="field" data-cmd="rowHeight" title={rowHeight?.exact ? t().tableProps.exactly : t().tableProps.atLeast}>
        <span>{withUnit(t().toolbarExpanded.hfField(t().ribbon.rowHeight))}</span>
        <input type="number" {...lengthAttrs(rowHeight?.cm, 0, 50)} disabled={!rowHeight}
          onchange={(e) => { const v = readLength(e.currentTarget); run((c) => c.setRowHeight(v > 0 ? v : null, !!rowHeight?.exact)); }} />
      </label>
      <label class="field" data-cmd="columnWidth">
        <span>{withUnit(t().toolbarExpanded.hfField(t().ribbon.columnWidth))}</span>
        <input type="number" {...lengthAttrs(colWidth, 0.1, 100)} disabled={colWidth == null}
          onchange={(e) => { const v = readLength(e.currentTarget); if (v > 0) run((c) => c.setColumnWidth(v)); }} />
      </label>
    </div>
    <div class="rb-col">
      <RibbonButton variant="small" icon="distributeCols" cmd="distributeColumns" label={t().ribbon.distributeColumns} disabled={!inTable} onclick={() => run((c) => c.distributeColumns())} />
      <RibbonButton variant="small" icon="distributeRows" cmd="distributeRows" label={t().ribbon.distributeRows} disabled={!inTable} onclick={() => run((c) => c.distributeRows())} />
      <RibbonButton
        variant="small"
        icon="rowBreak"
        cmd="rowBreak"
        label={t().ribbon.rowBreak}
        title={t().ribbon.rowBreakHint}
        active={mayBreak}
        disabled={!inTable}
        onclick={() => run((c) => c.setRowAttributes({ cantSplit: mayBreak }))}
      />
    </div>
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().ribbon.groups.tableSize} onLauncher={() => openTableProperties('table')} launcherTitle={t().tableProps.title}>
    <div class="rb-col">
      {#each TABLE_ALIGNS as a (a.key)}
        <RibbonButton variant="small" icon={a.icon} cmd={`tableAlign-${a.cmd}`} label={a.label()} title={a.label()}
          active={geometry?.align === a.key} disabled={!geometry} onclick={() => run((c) => c.setTableAlign(a.key))} />
      {/each}
    </div>
    <div class="gap-grid" use:heldFields={editor}>
      <label class="field" data-cmd="tableWidth">
        <span>{withUnit(t().toolbarExpanded.hfField(t().image.width))}</span>
        <input type="number" {...lengthAttrs(geometry?.width, 1, 100)} disabled={!geometry?.width}
          onchange={(e) => run((c) => c.setTableWidth(readLength(e.currentTarget)))} />
      </label>
      <label class="field" data-cmd="tableIndent" title={`${t().ribbon.indentLeft} (${unitSymbol()})`}>
        <span>{t().ribbon.indentLeft}</span>
        <input type="number" {...lengthAttrs(geometry?.indent, -10, 100)} disabled={!geometry?.width}
          onchange={(e) => run((c) => c.setTableIndent(readLength(e.currentTarget)))} />
      </label>
    </div>
    <div class="rb-col">
      <RibbonButton variant="small" icon="autofitContent" cmd="autofitContent" label={t().ribbon.autofitContent} title={t().ribbon.autofitContentTip} disabled={!inTable} pressed={autofit === 'content'} onclick={() => run((c) => c.autofitContent())} />
      <RibbonButton variant="small" icon="autofitWindow" cmd="autofitWindow" label={t().ribbon.autofitWindow} title={t().ribbon.autofitWindowTip} disabled={!inTable} pressed={autofit === 'window'} onclick={() => run((c) => c.autofitWindow())} />
      <RibbonButton variant="small" icon="fixedColumnWidth" cmd="fixedColumnWidth" label={t().ribbon.fixedColumnWidth} title={t().ribbon.fixedColumnWidthTip} disabled={!inTable} pressed={inTable && !autofit} onclick={() => run((c) => c.fixedColumnWidth())} />
    </div>
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <RibbonGroup label={t().ribbon.groups.tableData}>
    <span class="rb-menu-wrap" use:clickOutside={'tableSort'}>
      <button class="split-trigger" onclick={() => toggleMenu('tableSort')} title={t().table.sort}>
        <RibbonButton variant="big" icon="sortRows" cmd="sort" label={t().table.sortAria} disabled={!inTable} />
      </button>
      {#if isMenuOpen('tableSort') && inTable}
        <div class="table-dialog" use:anchored>
          <TableSortDialog {editor}
            {...sortSetup(editor!.state)}
            onApply={(options) => { closeMenu(); editor?.chain().focus().sortTable(options).run(); }}
            onClose={cancel}
          />
        </div>
      {/if}
    </span>
    <span class="rb-menu-wrap" use:clickOutside={'tableFormula'}>
      <button class="split-trigger" onclick={() => toggleMenu('tableFormula')} title={t().table.formula}>
        <RibbonButton variant="big" icon="formula" cmd="tableFormula" label={t().table.formulaAria} disabled={!inTable} />
      </button>
      {#if isMenuOpen('tableFormula') && inTable}
        <div class="table-dialog" use:anchored>
          <TableFormulaDialog {editor}
            cell={grid.cell}
            initial={grid.formula}
            initialFormat={grid.format}
            guessFormat={(formula) => (editor ? guessFormat(editor.state, formula) : null)}
            onApply={(formula, format) => { closeMenu(); editor?.chain().focus().setCellFormula(typedFormula(formula), format).run(); }}
            onClose={cancel}
          />
        </div>
      {/if}
    </span>
    <div class="rb-col">
      <RibbonButton variant="small" icon="tableToText" cmd="tableToText" label={t().table.tableToText} disabled={!inTable} onclick={() => openTableConvert('toText')} />
      <RibbonButton
        variant="small"
        icon="wordCount"
        cmd="numberRecognition"
        label={t().table.numberRecognition}
        title={t().table.numberRecognitionHint}
        active={numberRecognition()}
        onclick={() => setNumberRecognition(!numberRecognition())}
      />
    </div>
  </RibbonGroup>

  <div class="ribbon-sep"></div>

  <!-- Also in the References tab, where both products keep it — but that is a tab away
       from the table it captions, and this one only shows while the caret is in one. -->
  <RibbonGroup label={t().ribbon.groups.captions}>
    <RibbonButton
      variant="big"
      icon="caption"
      label={t().ribbon.insertCaption}
      title={t().caption.title}
      disabled={!inTable}
      onclick={() => (captionOpen = true)}
    />
  </RibbonGroup>
{/if}

<CaptionDialog bind:open={captionOpen} {editor} />

{#snippet shadeIcon()}<span class="shade-glyph"></span>{/snippet}

<style>
  .rb-col {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    height: 100%;
  }

  .rb-menu-wrap { position: relative; }

  /* Header row, first column, total row … read down each of two columns. */
  .style-options {
    display: grid;
    grid-template-rows: repeat(3, auto);
    grid-auto-flow: column;
    align-content: center;
    gap: 3px 14px;
  }
  .check-row {
    display: flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
    font-family: var(--w-font);
    font-size: 12px;
    color: var(--w-text);
  }
  .check-row input { margin: 0; }
  .check-row.muted { color: var(--w-text-dim); }
  .check-row:has(input:disabled) { opacity: 0.5; }
  .repeat { align-self: flex-start; margin: 4px 0 0 14px; }
  .style-gallery { display: flex; flex: 1; min-width: 0; align-self: stretch; }

  /* Three rows of three, as tall as the band. */
  .cell-grid {
    display: grid;
    grid-template-columns: repeat(3, auto);
    align-content: center;
    gap: 0;
  }
  /* Full-size glyphs in tight boxes: three rows of them fill the band's height. */
  .cell-grid :global(.rb-icon) { height: 22px; min-width: 24px; padding: 0 2px; }

  /* The Shape Format tab's Size fields (FrameTabs.svelte). */
  .gap-grid { display: grid; grid-template-columns: auto; align-content: center; gap: 3px; }
  .field { display: flex; align-items: center; gap: 6px; font: 12px var(--w-font); color: var(--w-text-dim); white-space: nowrap; }
  .field > span { flex: 1; }
  .field input {
    width: 52px;
    height: 24px;
    border: 1px solid var(--w-border-strong);
    border-radius: 3px;
    background: var(--w-surface);
    color: var(--w-text);
    padding: 0 5px;
    font: 12px var(--w-font);
  }
  .field input:focus { outline: none; border-color: var(--w-accent); }

  /* Wrapped onto two lines, as in Word — on one they are half the group's width.
     `min-content` breaks at every space, tighter than the button's own cap. */
  .inserts {
    display: flex;
    align-items: stretch;
    gap: 2px;
  }

  .inserts :global(.rb-label) {
    width: min-content;
    white-space: normal;
    text-align: center;
    /* The two lines make this the band's tallest control, so --w-ribbon-h is cut
       to fit it: a ratio would put that height at the mercy of the font. */
    line-height: 13px;
  }

  /* A big button wrapped in the trigger the popover hangs from; `anchored` drops
     the popover below the whole band, like every other ribbon menu. */
  .split-trigger {
    display: contents;
    border: none;
    background: none;
    padding: 0;
    cursor: pointer;
  }

  /* Out of flow before `anchored` measures, like .ribbon-menu: in flow it would
     stretch its own anchor and land that much too low. */
  .table-dialog {
    position: absolute;
    z-index: 300;
    width: max-content;
  }
  .margin-menu { min-width: 210px; }

  .margin-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    padding: 2px 7px 4px;
  }

  .margin-field {
    display: flex;
    align-items: center;
    gap: 6px;
    font-family: var(--w-font);
    font-size: 12px;
    color: var(--w-text-dim);
  }

  .margin-field input {
    width: 52px;
    height: 24px;
    border: 1px solid var(--w-border-strong);
    border-radius: 3px;
    background: var(--w-surface);
    padding: 0 5px;
    color: var(--w-text);
    font: inherit;
    text-align: right;
  }

  .margin-field input:focus { outline: none; border-color: var(--w-accent); }

  .shade-glyph {
    width: 24px;
    height: 24px;
    border: 1px solid currentColor;
    border-radius: 2px;
    background: repeating-linear-gradient(45deg, currentColor 0 1px, transparent 1px 3px);
  }

</style>
