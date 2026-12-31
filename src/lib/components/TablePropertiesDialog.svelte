<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { untrack } from 'svelte';
  import { holdColumns, holdSelection } from '../editor/held';
  import type { Editor } from '@tiptap/core';
  import type { EditorState } from '@tiptap/pm/state';
  import { t } from '../i18n/i18n.svelte';
  import { formatLength, parseLength, unitSymbol } from '../i18n/lengthUnit.svelte';
  import DraftDialog from './DraftDialog.svelte';
  import { addStep, applyDraft, draftView, type DraftStep, type KeyedSteps } from '../editor/draft';
  import { commitTick, commitTyped, pickedIn, tickOf } from '../utils/fieldCommit';
  import { isInTable, selectedRect } from '../editor/extensions/tableSelection';
  import { tableGeometry, type TableAlign } from '../editor/extensions/tableDistribute';
  import { autofitOf } from '../editor/extensions/tableAutofit';
  import { floatingFrameOf } from '../editor/extensions/tableFloat';
  import { floatFrom, frameOffsets, shownFloatY, wrapGap, type WrapGap } from '../editor/extensions/image';
  import type { TextBoxAttrs } from '../editor/extensions/textBox';
  import { frameFrom, type FrameFrom } from './frameCommands';
  import { shareAbove } from '../utils/frameAlign';
  import { PX_PER_CM } from '../storage/pageMargins';
  import { columnWidthsOf, type TablePropertiesTab } from '../editor/extensions/tableProperties';
  import { selectionTableRtl } from '../editor/extensions/tableView';
  import { BORDER_SIDES, DEFAULT_BORDER_COLOR, DEFAULT_BORDER_WIDTH_PT, borderAttrValue } from '../editor/extensions/tableCellBorders';
  import { TEXT_FLOWS, cellPadding, changeRowHeights, repeatsHeader, setCellMargin, shownInCells, shownInRows } from './tableCells';
  import { CELL_FORMATS, isCellFormat, type CellFormat } from '../utils/cellFormat';
  import ColorPicker from './ColorPicker.svelte';
  import TableBorderPicker from './TableBorderPicker.svelte';

  // Word's Table Properties / LibreOffice's Table Properties: what the table, its selected
  // rows, columns and cells carry, in one place, collected in a draft over its tabs and
  // written on OK or Apply. Every field writes through the command its ribbon control runs.
  let { open = $bindable(false), tab = $bindable<TablePropertiesTab>('table'), editor, tick }: {
    open?: boolean; tab?: TablePropertiesTab; editor: Editor | null; tick: number;
  } = $props();

  const TABS: TablePropertiesTab[] = ['table', 'row', 'column', 'cell', 'borders'];
  const tabLabel = (k: TablePropertiesTab) => t().tableProps[`${k}Tab`];

  // The editor the fields read, none while the dialog is closed or outside a table.
  let live = $derived(open && editor && tick >= 0 && !editor.isDestroyed && isInTable(editor.state) ? editor : null);
  // Nothing to show once the selection leaves the table (an undo, a collaborator's edit).
  $effect(() => { if (open && editor && untrack(() => !live)) open = false; });
  // Fields of the caret's row, column or cell need that one still there, the others the table.
  const OF_CELL = /^(height|rule|cantSplit|cellFormat|colWidth|borders|margin\d|backgroundColor|textFlow|verticalAlign)$/;
  let kept: (() => boolean) | null = null;
  let whole: ReturnType<typeof holdColumns> | null = null;
  $effect(() => { if (open) return () => { whole?.closed(); whole = null; }; });

  let steps = $state.raw<KeyedSteps<DraftStep>>([]);
  // A table the page still shows in the text goes into its frame last: what is measured on the
  // page finds it where it stands, and the frame's own fields come after the frame.
  function ordered(list: KeyedSteps<DraftStep>): DraftStep[] {
    const late = (key: string) => (floats ? 0 : key === 'wrap' ? 1 : key.startsWith('frame') ? 2 : 0);
    return [...list].sort((a, b) => late(a.key) - late(b.key)).map((s) => s.step);
  }
  let floats = $derived(live && tick >= 0 ? floatingFrameOf(live.state) : null);
  const stateWith = (list: KeyedSteps<DraftStep>) => draftView(live!, ordered(list)).state;
  // The table as the draft would leave it: every value below reads it.
  let st = $derived(live && tick >= 0 ? stateWith(steps) : null);
  let changed = $derived(!!live && !!st && !st.doc.eq(live.state.doc));

  // Drafts a field's step, or drops it where `shows` reads what it does without it.
  function put(key: string, step: DraftStep, shows: (state: EditorState) => unknown, more = false) {
    if (live) steps = addStep(steps, key, step, (list) => shows(stateWith(list)), more);
  }
  function hold() {
    kept = editor && holdSelection(editor, 'own');
    whole?.closed();
    whole = holdColumns(editor);
    steps = [];
  }
  function apply(focus: boolean) {
    if (!(steps.some((s) => OF_CELL.test(s.key)) ? kept?.() : whole?.now([])) || !live) return false;
    applyDraft(live, ordered(steps), focus);
  }

  const num = (v: number | null | undefined) => formatLength(v);
  const geometryIn = (state: EditorState) => tableGeometry(state, live!.view);
  const tableIn = (state: EditorState) => selectedRect(state).table;

  let table = $derived(st ? tableIn(st) : null);
  let geometry = $derived(st ? geometryIn(st) : null);
  let fills = $derived(!geometry || geometry.column - geometry.width < 0.05);
  let frame = $derived(st ? floatingFrameOf(st) : null);
  let gap = $derived(frame ? wrapGap(frame.node.attrs.wrapDist) : null);
  let canFloat = $derived(!!live && tick >= 0 && (!!floats || live.can().setTableWrap(true)));

  // Over the selected rows, columns and cells: undefined, and so blank, where they differ.
  const cmIn = (state: EditorState) => shownInRows(state, (row) => (Number(row.attrs.rowHeight) || 0) / PX_PER_CM);
  const ruleIn = (state: EditorState) => shownInRows(state, (row) => (!Number(row.attrs.rowHeight) ? 'auto' : row.attrs.fixedHeight === true ? 'exact' : 'atLeast'));
  const breaksIn = (state: EditorState) => shownInRows(state, (row) => row.attrs.cantSplit !== true);
  let rowCm = $derived(st ? cmIn(st) : undefined);
  let rule = $derived(st ? ruleIn(st) : 'auto');
  let mayBreak = $derived(st ? breaksIn(st) : false);
  const colWidthIn = (state: EditorState) => {
    const all = columnWidthsOf(state, live!.view);
    return all.length ? (Math.max(...all) - Math.min(...all) < 0.02 ? all[0] : undefined) : null;
  };
  let colWidth = $derived(st ? colWidthIn(st) : null);
  const attrIn = (name: string, none: string | null) => (state: EditorState) => shownInCells(state, (cell) => (cell.attrs[name] as string | null) ?? none);
  const vAlignIn = attrIn('verticalAlign', 'top'), flowIn = attrIn('textFlow', 'none'), shadeIn = attrIn('backgroundColor', null);
  const formatIn = (state: EditorState) => shownInCells(state, (cell) => (isCellFormat(cell.attrs.cellFormat) ? cell.attrs.cellFormat : 'general'));
  let vAlign = $derived(st ? vAlignIn(st) ?? '' : 'top');
  let flow = $derived(st ? flowIn(st) ?? '' : 'none');
  let shade = $derived(st ? shadeIn(st) : null);
  let numFormat = $derived(st ? formatIn(st) ?? '' : 'general');
  let padding = $derived(st ? cellPadding(st) : null);

  // Left and right as the reader sees them; a right-to-left table's cells run mirrored. A
  // direction still in the draft is not on the page yet.
  let rtl = $derived.by(() => {
    if (!live || !table) return false;
    if (table.attrs.dir) return table.attrs.dir === 'rtl';
    const shown = live.view.nodeDOM(selectedRect(live.state).tableStart - 1);
    return tableIn(live.state).attrs.dir && shown instanceof HTMLElement && shown.parentElement
      ? getComputedStyle(shown.parentElement).direction === 'rtl' : selectionTableRtl(live.view);
  });
  const sideIndex = (i: number) => (i % 2 === 1 && rtl ? 4 - i : i);

  // A table attribute, null being its default.
  const setAttr = (name: string, v: unknown) => put(name, (c) => c.setTableAttributes({ [name]: v }), (s) => tableIn(s).attrs[name] ?? null);
  const setWidth = (cm: number) => put('width', (c) => c.command(({ state, commands }) => (floatingFrameOf(state)
    ? commands.setTextBoxAttrs({ width: Math.round(cm * PX_PER_CM * 100) / 100 }) : commands.setTableWidth(cm))),
  (s) => [num(geometryIn(s)?.width), autofitOf(tableIn(s))]);
  const setAutofit = (v: string) => put('autofit', (c) => (v === 'content' ? c.autofitContent() : v === 'window' ? c.autofitWindow() : c.fixedColumnWidth()), (s) => autofitOf(tableIn(s)));
  const setRule = (next: string) => put('rule', (c) => c.command(changeRowHeights((px) => ({ px: next === 'auto' ? null : px ?? Math.round(50 * PX_PER_CM) / 100, exact: next === 'exact' }))),
    (s) => [ruleIn(s), num(cmIn(s))]);
  const setHeight = (cm: number) => put('height', (c) => c.command(changeRowHeights((_px, exact) => ({ px: Math.round(cm * PX_PER_CM * 100) / 100, exact }))),
    (s) => [ruleIn(s), num(cmIn(s))]);
  const setCell = (name: string, v: string | null, shows: (state: EditorState) => unknown) => put(name, (c) => c.setCellAttribute(name, v), shows);
  const setMargin = (side: number, cm: number) => put(`margin${side}`, (c) => c.command(setCellMargin(side, cm)), (s) => num(cellPadding(s)?.[side]));

  // Every cell's lines as drawn: a side of its own that is the default's is no other line.
  const plain = borderAttrValue({ widthPt: DEFAULT_BORDER_WIDTH_PT, color: DEFAULT_BORDER_COLOR, line: 'solid' });
  const linesIn = (state: EditorState) => {
    const out: unknown[] = [];
    tableIn(state).forEach((row) => row.forEach((cell) => out.push([...BORDER_SIDES.map((side) => cell.attrs[side] ?? plain), cell.attrs.diagonalDown ?? null, cell.attrs.diagonalUp ?? null])));
    return out;
  };

  // The frame of a floating table; its fields do nothing where the table has none.
  const setFrame = (key: string, change: (attrs: Record<string, unknown>) => Partial<TextBoxAttrs>, shows: (f: NonNullable<typeof frame>) => unknown) =>
    put(`frame:${key}`, (c) => c.command(({ state, commands }) => {
      const f = floatingFrameOf(state);
      return !!f && commands.setTextBoxAttrs(change(f.node.attrs));
    }), (s) => { const f = floatingFrameOf(s); return f && shows(f); });
  const setGap = (key: string, sides: (keyof WrapGap)[], v: number) =>
    setFrame(key, (a) => ({ wrapDist: { ...wrapGap(a.wrapDist), ...Object.fromEntries(sides.map((s) => [s, v])) } }), (f) => sides.map((s) => num(wrapGap(f.node.attrs.wrapDist)[s])));
  function setWrap(around: boolean) {
    if (around === !!floats) steps = steps.filter((s) => s.key !== 'wrap');
    else put('wrap', (c) => c.setTableWrap(around), (s) => !!floatingFrameOf(s));
  }
  const placeIn = (a: Record<string, unknown>) => (a.wrapOffset != null ? 'offset' : a.wrap === 'right' ? 'right' : 'left');
  const setPlace = (attrs: Partial<TextBoxAttrs>) => setFrame('x', () => attrs, (f) => [placeIn(f.node.attrs), num(f.node.attrs.wrapOffset)]);

  // A table centred on the page or at its bottom has no distance of its own but where it shows.
  const topOf = (f: NonNullable<typeof frame>): number =>
    f.node.attrs.wrapOffsetY ?? ((floats && shareAbove(f.node.attrs) != null && frameOffsets(live!.view, floats.pos)?.y) || 0);
  const setTop = (cm: number) => setFrame('y', (a) => ({ wrapOffsetY: cm || (a.wrapFromPage || a.wrapFromBody ? 0 : null) }), (f) => num(topOf(f)));

  // Where the table shows on the page now, measured from there.
  function shownTop(from: FrameFrom): number | null {
    if (floats) return (floatFrom(live!.view, floats.pos, from)?.wrapOffsetY as number | undefined) ?? null;
    const el = live!.view.nodeDOM(selectedRect(live!.state).tableStart - 1);
    return from === 'paragraph' ? 0 : el instanceof HTMLElement ? shownFloatY(live!.view, el, from) : null;
  }
  // A new reference keeps the table where it stands, a distance still in the draft included.
  function measureFrom(from: FrameFrom) {
    if (!frame) return;
    const moved = steps.some((s) => s.key === 'frame:y');
    if (!moved && from === (floats ? frameFrom(floats.node.attrs) : 'paragraph')) { steps = steps.filter((s) => s.key !== 'frame:from'); return; }
    const was = shownTop(frameFrom(frame.node.attrs)), now = shownTop(from);
    const top = was == null || now == null ? {} : { wrapOffsetY: Math.round((now + (moved ? topOf(frame) - was : 0)) * 1000) / 1000 };
    setFrame('from', () => ({ wrapFromPage: from === 'page', wrapFromBody: from === 'margin', ...top }), (f) => [frameFrom(f.node.attrs), num(topOf(f))]);
  }

  const above = (min: number) => (raw: string) => { const v = parseLength(raw); return v >= min ? v : NaN; };
  const LEAST = 0.001;
</script>

{#snippet length(label: string, cm: number | null | undefined, min: number, set: (cm: number) => void, newline = false, disabled = false, title: string | undefined = undefined)}
  <label class="row" class:newline {title}><span>{label}</span>
    <input type="text" inputmode="decimal" {disabled} value={num(cm)} onchange={(e) => commitTyped(e.currentTarget, num(cm), above(min), num, set)} /><em>{unitSymbol()}</em>
  </label>
{/snippet}

{#snippet words(label: string, name: 'altTitle' | 'altText')}
  <label class="row wide"><span>{label}</span>
    <input type="text" value={table?.attrs[name] ?? ''} dir="auto"
      onchange={(e) => { const v = e.currentTarget.value.trim(); e.currentTarget.value = table?.attrs[name] ?? ''; setAttr(name, v || null); }} />
  </label>
{/snippet}

{#snippet tickBox(label: string, on: boolean | undefined, set: (on: boolean) => void, title: string | undefined = undefined)}
  <label class="check" {title}><input type="checkbox" {...tickOf(on)} onchange={(e) => commitTick(e.currentTarget, on, set)} /><span>{label}</span></label>
{/snippet}

<DraftDialog bind:open title={t().tableProps.title} {changed} edited={steps.length > 0} onapply={apply} onreset={hold}>
  <div class="tabs" role="tablist">
    {#each TABS as k}
      <button role="tab" data-tab={k} class:active={tab === k} aria-selected={tab === k} onclick={() => (tab = k)}>{tabLabel(k)}</button>
    {/each}
  </div>

  <div class="panes">
    <div class="grid" class:off={tab !== 'table'}>
      {@render length(t().tableProps.width, geometry?.width || null, LEAST, setWidth, false, !geometry?.width)}
      <label class="row"><span>{t().tableProps.alignment}</span>
        <select value={geometry?.align ?? 'left'} disabled={fills} title={fills ? t().tableProps.fillsWidth : undefined}
          onchange={(e) => { const a = pickedIn(e, geometry?.align ?? 'left') as TableAlign; put('align', (c) => c.setTableAlign(a), (s) => geometryIn(s)?.align); }}>
          <option value="left">{t().tableProps.left}</option>
          <option value="center">{t().tableProps.center}</option>
          <option value="right">{t().tableProps.right}</option>
        </select>
      </label>
      {@render length(t().tableProps.indent, geometry?.indent, -Infinity, (cm) => put('indent', (c) => c.setTableIndent(cm), (s) => { const g = geometryIn(s); return [num(g?.indent), g?.align]; }), true, !geometry?.width)}
      <label class="row"><span>{t().paragraphDialog.textDirection}</span>
        <select value={table?.attrs.dir ?? ''} onchange={(e) => setAttr('dir', pickedIn(e, table?.attrs.dir ?? '') || null)}>
          <option value="">{t().paragraphDialog.dirPage}</option>
          <option value="ltr">{t().paragraphDialog.dirLtr}</option>
          <option value="rtl">{t().paragraphDialog.dirRtl}</option>
        </select>
      </label>
      <label class="row newline"><span>{t().tableProps.columnLayout}</span>
        <select value={autofitOf(table) ?? 'fixed'} onchange={(e) => setAutofit(pickedIn(e, autofitOf(table) ?? 'fixed'))}>
          <option value="fixed">{t().ribbon.fixedColumnWidth}</option>
          <option value="content">{t().ribbon.autofitContent}</option>
          <option value="window">{t().ribbon.autofitWindow}</option>
        </select>
      </label>
      {@render length(t().tableProps.spaceAbove, Number(table?.attrs.marginTop) || 0, 0, (cm) => setAttr('marginTop', cm || null), false, false, t().tableProps.odtOnly)}
      {@render length(t().tableProps.spaceBelow, Number(table?.attrs.marginBottom) || 0, 0, (cm) => setAttr('marginBottom', cm || null), true, false, t().tableProps.odtOnly)}
      <div class="checks">
        {@render tickBox(t().tableProps.allowSplit, table?.attrs.keepRows !== true, (on) => setAttr('keepRows', on ? null : true), t().tableProps.odtOnly)}
        {@render tickBox(t().tableProps.keepNext, table?.attrs.keepNext === true, (on) => setAttr('keepNext', on || null))}
      </div>
      <div class="sub newline">{t().ribbon.altText}</div>
      {@render words(t().tableProps.altTitle, 'altTitle')}
      {@render words(t().tableProps.altDescription, 'altText')}
      <div class="sub newline">{t().tableProps.wrapping}</div>
      <label class="row newline"><span>{t().tableProps.wrapping}</span>
        <select value={frame ? 'around' : 'none'} disabled={!canFloat} title={canFloat ? undefined : t().tableProps.wrapBodyOnly}
          onchange={(e) => setWrap(pickedIn(e, frame ? 'around' : 'none') === 'around')}>
          <option value="none">{t().tableProps.wrapNone}</option>
          <option value="around">{t().tableProps.wrapAround}</option>
        </select>
      </label>
      {#if frame}
        {@const place = placeIn(frame.node.attrs)}
        <label class="row"><span>{t().tableProps.horizontal}</span>
          <select value={place}
            onchange={(e) => { const v = pickedIn(e, place); setPlace(v === 'offset' ? { wrapOffset: 0, wrap: 'left' } : { wrapOffset: null, wrap: v as 'left' | 'right' }); }}>
            <option value="left">{t().tableProps.left}</option>
            <option value="right">{t().tableProps.right}</option>
            <option value="offset">{t().tableProps.fromMargin}</option>
          </select>
        </label>
        {@render length(t().tableProps.fromMargin, frame.node.attrs.wrapOffset ?? 0, -Infinity, (cm) => setPlace({ wrapOffset: cm, wrap: 'left' }), true)}
        {@render length(t().tableProps.vertical, topOf(frame), -Infinity, setTop)}
        <label class="row newline"><span>{t().tableProps.measuredFrom}</span>
          <select value={frameFrom(frame.node.attrs)} onchange={(e) => measureFrom(pickedIn(e, frameFrom(frame!.node.attrs)) as FrameFrom)}>
            <option value="paragraph">{t().tableProps.fromParagraph}</option>
            <option value="margin">{t().image.fromMargin}</option>
            <option value="page">{t().tableProps.fromPage}</option>
          </select>
        </label>
        {@render length(t().tableProps.distanceSides, gap?.left ?? 0, 0, (cm) => setGap('sides', ['left', 'right'], cm))}
        {@render length(t().tableProps.distanceAbove, gap?.top ?? 0, 0, (cm) => setGap('above', ['top', 'bottom'], cm), true)}
      {/if}
    </div>

    <div class="grid" class:off={tab !== 'row'}>
      <label class="row"><span>{t().tableProps.heightRule}</span>
        <select value={rule ?? ''} onchange={(e) => setRule(pickedIn(e, rule ?? ''))}>
          <option value="auto">{t().tableProps.auto}</option>
          <option value="atLeast">{t().tableProps.atLeast}</option>
          <option value="exact">{t().tableProps.exactly}</option>
        </select>
      </label>
      {@render length(t().tableProps.rowHeight, rowCm || null, LEAST, setHeight, false, rule === 'auto')}
      <div class="checks">
        {@render tickBox(t().tableProps.rowMayBreak, mayBreak, (on) => put('cantSplit', (c) => c.setRowAttributes({ cantSplit: !on }), breaksIn))}
        {@render tickBox(t().tableProps.repeatHeader, !!st && repeatsHeader(st), (on) => put('repeatHeader', (c) => c.setTableAttributes({ repeatHeader: on || null }), repeatsHeader))}
      </div>
    </div>

    <div class="grid" class:off={tab !== 'column'}>
      {@render length(t().tableProps.columnWidth, colWidth, LEAST, (cm) => put('colWidth', (c) => c.setColumnWidth(cm), (s) => num(colWidthIn(s))), false, colWidth === null)}
    </div>

    <div class="grid" class:off={tab !== 'cell'}>
      <label class="row"><span>{t().tableProps.verticalAlign}</span>
        <select value={vAlign} onchange={(e) => { const v = pickedIn(e, vAlign); setCell('verticalAlign', v === 'top' ? null : v, vAlignIn); }}>
          <option value="top">{t().tableProps.top}</option>
          <option value="middle">{t().tableProps.middle}</option>
          <option value="bottom">{t().tableProps.bottom}</option>
        </select>
      </label>
      <label class="row"><span>{t().table.textFlow}</span>
        <select value={flow} onchange={(e) => { const v = pickedIn(e, flow); setCell('textFlow', v === 'none' ? null : v, flowIn); }}>
          {#each TEXT_FLOWS as f (f.icon)}<option value={f.key ?? 'none'}>{f.label()}</option>{/each}
        </select>
      </label>
      <label class="row newline" title={t().tableProps.odtOnly}><span>{t().table.numberFormat}</span>
        <select value={numFormat} onchange={(e) => { const v = pickedIn(e, numFormat) as CellFormat; put('cellFormat', (c) => c.setCellNumberFormat(v), formatIn); }}>
          {#each CELL_FORMATS as f}<option value={f}>{t().table.numberFormats[f]}</option>{/each}
        </select>
      </label>
      <div class="sub newline">{t().tableProps.cellMargins}</div>
      {#each (['top', 'bottom', 'left', 'right'] as const) as edge}
        {@const i = sideIndex(['top', 'right', 'bottom', 'left'].indexOf(edge))}
        {@render length(t().toolbarExpanded.margins[edge], padding?.[i], 0, (cm) => setMargin(i, cm), edge === 'top' || edge === 'left', !padding)}
      {/each}
      <div class="row newline"><span>{t().tableProps.shading}</span>
        <ColorPicker editor={null} fill currentColor={shade === undefined ? '' : shade} defaultColor="#D9D9D9" title={t().table.cellShading} chevronTitle={t().table.chooseCellColor}
          clearLabel={t().table.noFill} onApply={(c) => setCell('backgroundColor', c, shadeIn)} onClear={() => setCell('backgroundColor', null, shadeIn)} />
      </div>
    </div>

    <div class="borders" class:off={tab !== 'borders'}>
      <TableBorderPicker {editor} {tick} inline draft={st ? { state: st, rtl, put: (step) => put('borders', step, linesIn, true) } : undefined} />
    </div>
  </div>
</DraftDialog>

<style>
  .tabs { display: flex; gap: 2px; border-bottom: 1px solid var(--color-border); }
  .tabs button {
    border: none;
    background: none;
    padding: 6px 12px;
    border-bottom: 2px solid transparent;
    color: var(--color-text-muted);
    font: inherit;
    cursor: pointer;
  }
  .tabs button.active { color: var(--color-text); border-bottom-color: var(--color-primary); }

  /* Every pane shares one cell, so switching tabs never resizes the dialog. */
  .panes { display: grid; }
  .panes > * { grid-area: 1 / 1; }
  .off { visibility: hidden; }

  /* One grid of two equal columns: every field ends on the same edge (ParagraphDialog). */
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 20px; align-content: start; }
  .newline { grid-column: 1; }
  .sub { grid-column: 1 / -1; margin-top: 4px; font-weight: 600; color: var(--color-text); }

  .row { display: flex; align-items: center; gap: 8px; }
  .row > span { flex: 1; white-space: nowrap; color: var(--color-text-muted); }
  .row em { width: 2em; font-style: normal; color: var(--color-text-muted); }

  @media (max-width: 880px) {
    .grid { grid-template-columns: 1fr; }
    .row > span { white-space: normal; }
  }

  .row input, .row select {
    width: 150px;
    height: 26px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }
  .row select { width: calc(150px + 2em + 8px); }
  .row input { text-align: right; }
  .row.wide { grid-column: 1 / -1; }
  .row.wide input { flex: 3; text-align: start; }
  .row :disabled { opacity: 0.5; }

  .checks { display: flex; flex-direction: column; gap: 6px; grid-column: 1 / -1; margin-top: 4px; }
  .check { display: flex; align-items: center; gap: 8px; cursor: pointer; }
</style>
