<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import SetupScopeChoice from '../SetupScopeChoice.svelte';
  import { focusInPlace } from '../../editor/extensions/overlay';
  import { selectionHasChart } from '../../editor/extensions/frameGroup';
  import { pageSetup } from '../pageSetupScope.svelte';
  import { formatDecimal, parseDecimal } from '../../i18n/number';
  import { formatLength, parseLength, unitSymbol, withUnit } from '../../i18n/lengthUnit.svelte';
  import type { Editor } from '@tiptap/core';
  import IslandButton from './IslandButton.svelte';
  import IslandMenu from './IslandMenu.svelte';
  import PageDecorDialog from '../PageDecorDialog.svelte';
  import { closeMenu } from '../ribbon/menu.svelte';
  import { MARGIN_PRESETS, SECTION_STARTS, MAX_COLUMN_COUNT, columnState, insertSectionBreak, sectionAt, sectionBreakHere, sectionStartLabel, sectionStartOf, sectionValue, setSectionStart, shownSet, withSection, withSectionProps, pinForFirst, type SectionStart } from '../sectionSetup';
  import { uniformBlockAttr } from '../../utils/selectionFormat';
  import { PAGE_FORMAT_CM, formatDimsCm, isNamedFormat, pageDimsCm, sizeSetup, type NamedPageFormat, type PageFormat } from '../../storage/pageFormat';
  import { DEFAULT_MARGINS, gutterEdge, gutterOf, gutterPatch, marginAxisLabel, marginPatch, shownMargin, withMirrored, type PageMargins } from '../../storage/pageMargins';
  import type { Orientation } from '../../storage/pageOrientation';
  import { spreadMargins, type HfSet, type HfZone } from '../../storage/headerFooter';
  import { DEFAULT_PAGE_NUMBERING, PAGE_NUM_FORMATS, clampPageStart, type PageNumbering } from '../../storage/pageNumbering';
  import { EMPTY_PAGE_DECOR, type PageDecor } from '../../storage/pageDecor';
  import { DEFAULT_LINE_NUMBERING, type LineNumbering } from '../../storage/lineNumbering';
  import { formatOrdinal } from '../../utils/orderedListTypes';
  import { leftCm, rightCm } from '../../editor/extensions/indent';
  import { blockFontSize } from '../../utils/fontSize';
  import { layout, switchLines } from '../../storage/pageLayout.svelte';
  import { dropOwn } from '../../storage/sectionLook';
  import { PAGE_VALIGNS, type PageVAlign } from '../../storage/pageVAlign';
  import { t } from '../../i18n/i18n.svelte';
  import { featureOn } from '../../features';
  import { shortcutHint } from '../../editor/shortcuts';
  import { ARRANGES, ARRANGE_LABEL } from '../frameCommands';

  // The Layout category, as the ribbon's Layout tab.
  let {
    editor, tick, hfActive = null,
    pageMargins = $bindable(DEFAULT_MARGINS),
    pageOrientation = $bindable<Orientation>('portrait'),
    pageFormat = $bindable<PageFormat>('A4'),
    extraHfSections = $bindable<HfSet[]>([]),
    hyphenate = $bindable(false),
    pageRtl = $bindable(false),
    pageNumbering = $bindable(DEFAULT_PAGE_NUMBERING),
    pageDecor = $bindable(EMPTY_PAGE_DECOR),
    lineNumbering = $bindable(DEFAULT_LINE_NUMBERING),
    foldMarks = $bindable(false),
    onParagraphDialog,
  }: {
    editor: Editor | null;
    tick: number;
    hfActive?: HfZone | null;
    pageMargins?: PageMargins;
    pageOrientation?: Orientation;
    pageFormat?: PageFormat;
    extraHfSections?: HfSet[];
    hyphenate?: boolean;
    pageRtl?: boolean;
    pageNumbering?: PageNumbering;
    pageDecor?: PageDecor;
    lineNumbering?: LineNumbering;
    foldMarks?: boolean;
    onParagraphDialog?: () => void;
  } = $props();

  let decorOpen = $state(false);

  const canArrange = $derived(tick >= 0 && !!editor ? Object.fromEntries(ARRANGES.map((a) => [a, editor.can().arrangeFrames(a)])) : {});
  const arrangeAny = $derived(Object.values(canArrange).some(Boolean));
  // Group ▸ joins them into one group (frameGroup.ts), or splits the selected one up.
  const canGroup = $derived(tick >= 0 && !!editor && editor.can().groupFrames());
  // A chart is never grouped: the entry stays hoverable, so its tooltip says why.
  const groupHasChart = $derived(tick >= 0 && !!editor && selectionHasChart(editor.state));
  const canUngroup = $derived(tick >= 0 && !!editor && editor.can().ungroupFrames());

  // Only the paper DIN 5008 describes carries fold marks; App.svelte gates drawing
  // and export on the same condition.
  const foldMarksFit = $derived(pageFormat === 'A4' && pageOrientation === 'portrait');

  // Word's "apply to this section": the section's own page setup, null where it takes the document's.
  // In an open header or footer the section is its page's, not the zone editor's own count.
  let section = $derived(tick >= 0 && editor ? (hfActive ? pageSetup.section : sectionAt(editor.state)) : 0);
  // The first section's own values are the document's: with later sections, it can set them alone.
  let ownSection = $derived(section > 0 || pageSetup.count > 1);
  let sectionFormat = $derived(section > 0 ? sectionValue(extraHfSections, section, 'format') : pageFormat);
  let sectionOrientation = $derived(section > 0 ? sectionValue(extraHfSections, section, 'orientation') : pageOrientation);
  let sectionVAlign = $derived<PageVAlign>((shownSet(extraHfSections, section) ?? { vAlign: layout.pageVAlign }).vAlign ?? 'top');
  function setVAlign(v: PageVAlign): void {
    if (section > 0) extraHfSections = withSectionProps(extraHfSections, section, { vAlign: v === 'top' ? null : v });
    else {
      extraHfSections = withSection(extraHfSections, pageSetup.count - 1);
      layout.pageVAlign = v;
    }
  }
  // The border, line numbers and direction go to the whole document, over a section's own.
  function setLines(patch: Partial<LineNumbering>): void {
    lineNumbering = { ...lineNumbering, ...patch };
    extraHfSections = switchLines(extraHfSections, patch);
  }
  const vAlignLabel = (v: PageVAlign) => ({ top: t().ribbon.vAlignTop, center: t().ribbon.vAlignCenter, bottom: t().ribbon.vAlignBottom, both: t().ribbon.vAlignBoth })[v];
  let sectionNumFormat = $derived(section > 0 ? sectionValue(extraHfSections, section, 'pageNumberFormat') : pageNumbering.format);
  let sectionStart = $derived(tick >= 0 && editor && section > 0 ? sectionStartOf(editor.state, extraHfSections, section) : null);
  function addSectionBreak(start: SectionStart): void {
    closeMenu();
    const out = editor ? insertSectionBreak(editor, extraHfSections, start) : null;
    if (out) extraHfSections = out;
    editor?.commands.focus();
  }
  function changeSectionStart(start: SectionStart): void {
    const out = editor ? setSectionStart(editor, extraHfSections, section, start) : null;
    if (out) extraHfSections = out;
  }
  let sectionPageStart = $derived(sectionValue(extraHfSections, section, 'pageNumberStart'));

  function setSectionProp(props: Partial<HfSet>): void {
    if (section > 0) {
      extraHfSections = withSectionProps(extraHfSections, section, props);
      return;
    }
    const was = { format: pageFormat, orientation: pageOrientation, pageNumberFormat: pageNumbering.format };
    extraHfSections = pinForFirst(extraHfSections, pageSetup.count, pageSetup.shown, was, props);
    if (props.format) pageFormat = props.format;
    if (props.orientation) pageOrientation = props.orientation;
    if (props.pageNumberFormat) pageNumbering = { ...pageNumbering, format: props.pageNumberFormat };
  }

  const FORMATS = Object.keys(PAGE_FORMAT_CM) as NamedPageFormat[];
  const EDGES = ['top', 'bottom', 'left', 'right'] as const;

  const fmtCm = (v: number) => formatLength(v);
  // The margins of the section the cursor is in, which the fields show and edit.
  let shownMargins = $derived(pageSetup.shown.margins);
  // Mirrored, the left/right fields are the inner/outer pair and say so.
  const mLabel = (edge: (typeof EDGES)[number]) => t().toolbarExpanded.margins[marginAxisLabel(edge, shownMargins)];

  function setMargins(next: PageMargins) {
    extraHfSections = spreadMargins(extraHfSections, pageMargins, next);
    pageMargins = next;
  }

  function setMargin(edge: (typeof EDGES)[number], raw: string) {
    const v = parseLength(raw);
    if (!isNaN(v)) pageSetup.apply({ margins: marginPatch(shownMargins, edge, Math.min(10, Math.max(0, v))) });
  }
  function setGutter(raw: string) {
    const v = parseLength(raw);
    if (!isNaN(v)) pageSetup.apply({ margins: gutterPatch(shownMargins, v) });
  }

  // A typed width or height: the page takes the box, its orientation following the sides.
  function setPageSize(side: 'w' | 'h', input: HTMLInputElement) {
    const cur = pageDimsCm(pageFormat, pageOrientation);
    const v = parseLength(input.value);
    const next = sizeSetup(side === 'w' ? v : cur.w, side === 'h' ? v : cur.h);
    if (!next) { input.value = fmtCm(cur[side]); return; }
    pageFormat = next.format;
    pageOrientation = next.orientation;
  }

  let colState = $derived(columnState(tick >= 0 && editor ? editor.state : null));
  let canBreak = $derived(tick >= 0 && !!editor?.can().insertPageBreak());
  let canSection = $derived(tick >= 0 && !!editor && !!sectionBreakHere(editor.state));

  // An indent counted in characters shows here in cm, at the cursor block's size.
  let indentLeft = $derived.by(() => {
    if (tick < 0 || !editor) return 0;
    if (!uniformBlockAttr<number>(editor.state, 'indentChars', 0)) return uniformBlockAttr<number>(editor.state, 'indent', 0);
    const block = editor.state.selection.$from.parent;
    return leftCm(block.attrs, parseFloat(blockFontSize(block)));
  });
  let indentRight = $derived.by(() => {
    if (tick < 0 || !editor) return 0;
    if (!uniformBlockAttr<number>(editor.state, 'indentRightChars', 0)) return uniformBlockAttr<number>(editor.state, 'indentRight', 0);
    const block = editor.state.selection.$from.parent;
    return rightCm(block.attrs, parseFloat(blockFontSize(block)));
  });
  let spaceBefore = $derived(tick >= 0 && editor ? uniformBlockAttr<number>(editor.state, 'spaceBefore', 0) : 0);
  let spaceAfter = $derived(tick >= 0 && editor ? uniformBlockAttr<number>(editor.state, 'spaceAfter', 0) : 0);

  const num = (v: number | '') => (v === '' ? '' : formatDecimal(v));

  function applyLength(fn: (cm: number) => void, raw: string) {
    const v = parseLength(raw);
    if (!isNaN(v)) fn(v);
  }
  function apply(fn: (v: number) => void, raw: string) {
    const v = parseDecimal(raw);
    if (!isNaN(v)) fn(v);
  }

  // Columns on a bare caret are the page setup of a section or the document: the text is
  // given its focus back where the reader is, not scrolled to the caret.
  function columnsInPlace(n: number) {
    if (editor?.commands.setColumns(n)) focusInPlace(editor.view);
  }
</script>

<div class="toolbar-group">
  <IslandMenu id="margins" icon="margins" cmd="margins" title={withUnit(t().toolbarExpanded.pageMargins)} minWidth={230}>
    {#each MARGIN_PRESETS as p}
      <button data-cmd={`margins-${p.key}`} onclick={() => { closeMenu(); pageSetup.apply({ margins: { ...p.m, [gutterEdge(shownMargins)]: p.m[gutterEdge(shownMargins)] + gutterOf(shownMargins) } }); }}>
        {t().ribbon.marginPresets[p.key]}
        <span class="menu-sub">{fmtCm(p.m.top)} / {formatLength(p.m.left, true)}</span>
      </button>
    {/each}
    <hr />
    <SetupScopeChoice />
    <div class="im-label">{withUnit(t().toolbarExpanded.pageMargins)}</div>
    <div class="im-grid">
      {#each EDGES as edge}
        <label class="im-field">
          <span>{mLabel(edge)}</span>
          <input type="text" inputmode="decimal" value={fmtCm(shownMargin(shownMargins, edge))} title={withUnit(t().toolbarExpanded.marginField(mLabel(edge)))}
            onchange={(e) => setMargin(edge, e.currentTarget.value)} />
        </label>
      {/each}
      <label class="im-field" title={t().toolbarExpanded.gutterHint}>
        <span>{t().toolbarExpanded.gutter}</span>
        <input type="text" inputmode="decimal" value={fmtCm(gutterOf(shownMargins))} title={withUnit(t().toolbarExpanded.gutter)}
          onchange={(e) => setGutter((e.currentTarget as HTMLInputElement).value)} />
      </label>
    </div>
    <label class="im-row" title={t().toolbarExpanded.mirrorMarginsHint}>
      <input type="checkbox" checked={pageMargins.mirrored === true} onchange={(e) => setMargins(withMirrored(pageMargins, e.currentTarget.checked))} />
      {t().toolbarExpanded.mirrorMargins}
    </label>
    <hr />
    <div class="im-label" data-cmd="pageVAlign" title={t().ribbon.vAlignHint}>{t().ribbon.vAlign}</div>
    {#each PAGE_VALIGNS as v}
      <button data-cmd={`pageVAlign-${v}`} class:selected={sectionVAlign === v} title={t().ribbon.vAlignHint} onclick={() => { closeMenu(); setVAlign(v); }}>{vAlignLabel(v)}</button>
    {/each}
  </IslandMenu>

  <IslandMenu id="orientation" icon="orientation" cmd="orientation" title={t().toolbarExpanded.orientation}>
    {#each (['portrait', 'landscape'] as const) as o}
      <button data-cmd={`orientation-${o}`} class:selected={pageOrientation === o} onclick={() => { closeMenu(); pageOrientation = o; }}>{t().toolbarExpanded[o]}</button>
    {/each}
    {#if ownSection}
      <div class="im-label">{t().ribbon.thisSection}</div>
      {#each (['portrait', 'landscape'] as const) as o}
        <button class:selected={sectionOrientation === o} onclick={() => { closeMenu(); setSectionProp({ orientation: o }); }}>{t().toolbarExpanded[o]}</button>
      {/each}
      {#if section > 0}
        <button class:selected={sectionOrientation === null} onclick={() => { closeMenu(); setSectionProp({ orientation: null }); }}>{t().ribbon.likeDocument}</button>
      {/if}
    {/if}
  </IslandMenu>

  <IslandMenu id="pageFormat" icon="pageSize" cmd="pageSize" title={t().toolbarExpanded.pageFormat} minWidth={230}>
    {#each FORMATS as f}
      <button data-cmd={`pageSize-${f}`} class:selected={pageFormat === f} onclick={() => { closeMenu(); pageFormat = f; }}>
        {t().toolbarExpanded.pageFormats[f]}
        <span class="menu-sub">{fmtCm(PAGE_FORMAT_CM[f].w)} × {formatLength(PAGE_FORMAT_CM[f].h, true)}</span>
      </button>
    {/each}
    {#if !isNamedFormat(pageFormat)}
      {@const d = formatDimsCm(pageFormat)}
      <button class="selected" onclick={closeMenu}>
        {t().toolbarExpanded.pageFormatCustom}
        <span class="menu-sub">{fmtCm(d.w)} × {formatLength(d.h, true)}</span>
      </button>
    {/if}
    <hr />
    <div class="im-label">{withUnit(t().toolbarExpanded.pageSizeCustom)}</div>
    <div class="im-grid">
      {#each (['w', 'h'] as const) as side}
        {@const label = side === 'w' ? t().toolbarExpanded.pageWidth : t().toolbarExpanded.pageHeight}
        <label class="im-field">
          <span>{label}</span>
          <input type="text" inputmode="decimal" data-cmd={`pageSize-${side}`} value={fmtCm(pageDimsCm(pageFormat, pageOrientation)[side])} title={label}
            onchange={(e) => setPageSize(side, e.currentTarget)} />
        </label>
      {/each}
    </div>
    {#if ownSection}
      <div class="im-label">{t().ribbon.thisSection}</div>
      {#each FORMATS as f}
        <button class:selected={sectionFormat === f} onclick={() => { closeMenu(); setSectionProp({ format: f }); }}>{t().toolbarExpanded.pageFormats[f]}</button>
      {/each}
      {#if sectionFormat && !isNamedFormat(sectionFormat)}
        <button class="selected" onclick={closeMenu}>{t().toolbarExpanded.pageFormatCustom}</button>
      {/if}
      {#if section > 0}
        <button class:selected={sectionFormat === null} onclick={() => { closeMenu(); setSectionProp({ format: null }); }}>{t().ribbon.likeDocument}</button>
      {/if}
    {/if}
  </IslandMenu>

  <IslandMenu id="columns" icon="columns" cmd="columns" title={hfActive ? t().toolbarExpanded.columnsNotInHf : t().toolbarExpanded.columns} active={colState.inColumns} disabled={!editor || !!hfActive}>
    {#each [1, 2, 3] as n}
      <button data-cmd={`columns-${n}`} class:selected={colState.count === n} onclick={() => { closeMenu(); columnsInPlace(n); }}>
        {n === 1 ? t().toolbarExpanded.columnsOne : n === 2 ? t().toolbarExpanded.columnsTwo : t().toolbarExpanded.columnsThree}
      </button>
    {/each}
    <hr />
    <div class="im-grid">
      <label class="im-field">
        <span>{t().toolbarExpanded.columnCount}</span>
        <input type="number" data-cmd="columnCount" min="1" max={MAX_COLUMN_COUNT} step="1" value={colState.count}
          onchange={(e) => apply((v) => columnsInPlace(Math.min(MAX_COLUMN_COUNT, Math.max(1, Math.round(v)))), e.currentTarget.value)} />
      </label>
      <label class="im-field" title={colState.inColumns ? withUnit(t().toolbarExpanded.columnGap) : t().toolbarExpanded.columnGapNeedsColumns}>
        <span>{withUnit(t().toolbarExpanded.columnGap)}</span>
        <input type="text" inputmode="decimal" value={fmtCm(colState.gapCm)} disabled={!colState.inColumns}
          onchange={(e) => applyLength((v) => { if (editor?.commands.setColumnGap(v)) focusInPlace(editor.view); }, e.currentTarget.value)} />
      </label>
    </div>
    <label class="im-row" title={colState.inColumns ? undefined : t().toolbarExpanded.columnGapNeedsColumns}>
      <input type="checkbox" data-cmd="columnSeparator" checked={colState.separator} disabled={!colState.inColumns}
        onchange={(e) => { if (editor?.commands.setColumnSeparator(e.currentTarget.checked)) focusInPlace(editor.view); }} />
      {t().toolbarExpanded.columnSeparator}
    </label>
  </IslandMenu>

  <IslandMenu id="breaks" icon="pageBreak" cmd="breaks" title={hfActive ? t().toolbarExpanded.breaksNotInHf : t().ribbon.breaks} disabled={!editor || !!hfActive} minWidth={230}>
    <button disabled={!canBreak} title={canBreak ? undefined : t().toolbarExpanded.pageBreakNotHere} onclick={() => { closeMenu(); editor?.chain().focus().insertPageBreak().run(); }}>
      {t().ribbon.pageBreak}<span class="menu-key">{shortcutHint('pageBreak')}</span>
    </button>
    <button data-cmd="columnBreak" disabled={!canBreak} title={canBreak ? undefined : t().toolbarExpanded.pageBreakNotHere} onclick={() => { closeMenu(); editor?.chain().focus().insertColumnBreak().run(); }}>
      {t().ribbon.columnBreak}<span class="menu-key">{shortcutHint('splitTable')}</span>
    </button>
    <hr />
    <div class="im-label">{t().ribbon.sectionBreak}</div>
    {#each SECTION_STARTS as start}
      <button data-cmd={`sectionBreak-${start}`} disabled={!canSection} title={!canSection ? t().toolbarExpanded.sectionBreakNotHere : start === 'odd' || start === 'even' ? t().ribbon.startsOnHint : undefined} onclick={() => addSectionBreak(start)}>
        {sectionStartLabel(t().ribbon, start)}
      </button>
    {/each}
    {#if section > 0}
      <hr />
      <div class="im-label">{t().ribbon.thisSection}</div>
      {#each SECTION_STARTS as start}
        <label class="im-row" title={start === 'odd' || start === 'even' ? t().ribbon.startsOnHint : undefined}>
          <input type="radio" data-cmd={`sectionStart-${start}`} checked={sectionStart === start} onchange={() => changeSectionStart(start)} />
          {sectionStartLabel(t().ribbon, start)}
        </label>
      {/each}
    {/if}
  </IslandMenu>
</div>

<div class="toolbar-separator"></div>

<div class="toolbar-group">
  <IslandButton icon="hyphenation" cmd="hyphenation" title={t().ribbon.hyphenationHint} active={hyphenate} onclick={() => (hyphenate = !hyphenate)} />
  <IslandButton icon="pageRtl" cmd="pageRtl" title={t().ribbon.pageRtlHint} active={pageRtl} onclick={() => { pageRtl = !pageRtl; extraHfSections = dropOwn(extraHfSections, 'rtl'); }} />
  <IslandMenu id="pageNum" icon="pageNumber" cmd="pageNumberFormat" title={t().ribbon.pageNumberFormat}>
    <div class="im-label">{t().ribbon.pageNumberFormat}</div>
    {#each PAGE_NUM_FORMATS as f}
      <button class:selected={pageNumbering.format === f} onclick={() => (pageNumbering = { ...pageNumbering, format: f })}>
        <span dir="ltr">{[1, 2, 3].map((n) => formatOrdinal(n, f)).join(', ')}</span>
      </button>
    {/each}
    <label class="im-row">
      <span>{t().ribbon.pageNumberStart}</span>
      <input type="number" min="1" max="9999" value={pageNumbering.start}
        onchange={(e) => (pageNumbering = { ...pageNumbering, start: clampPageStart(Number(e.currentTarget.value)) })} />
    </label>
    {#if ownSection}
      <div class="im-label">{t().ribbon.thisSection}</div>
      {#each PAGE_NUM_FORMATS as f}
        <button class:selected={sectionNumFormat === f} onclick={() => setSectionProp({ pageNumberFormat: f })}>
          <span dir="ltr">{[1, 2, 3].map((n) => formatOrdinal(n, f)).join(', ')}</span>
        </button>
      {/each}
      {#if section > 0}
      <button class:selected={sectionNumFormat === null} onclick={() => setSectionProp({ pageNumberFormat: null })}>{t().ribbon.likeDocument}</button>
      <label class="im-row">
        <input type="radio" checked={sectionPageStart == null} onchange={() => setSectionProp({ pageNumberStart: null })} />
        {t().ribbon.pageNumberContinue}
      </label>
      <label class="im-row">
        <input type="radio" checked={sectionPageStart != null} onchange={() => setSectionProp({ pageNumberStart: 1 })} />
        {t().ribbon.pageNumberStart}
        <input type="number" min="1" max="9999" disabled={sectionPageStart == null} value={sectionPageStart ?? ''}
          onchange={(e) => setSectionProp({ pageNumberStart: clampPageStart(Number(e.currentTarget.value)) })} />
      </label>
    {/if}
    {/if}
  </IslandMenu>
  <IslandMenu id="lineNum" icon="lineNumbers" cmd="lineNumbers" title={t().lineNumbers.title} active={lineNumbering.on}>
    <button class:selected={!lineNumbering.on} onclick={() => setLines({ on: false })}>{t().lineNumbers.off}</button>
    <button class:selected={lineNumbering.on && lineNumbering.restart === 'continuous'} onclick={() => setLines({ on: true, restart: 'continuous' })}>{t().lineNumbers.continuous}</button>
    <button class:selected={lineNumbering.on && lineNumbering.restart === 'page'} onclick={() => setLines({ on: true, restart: 'page' })}>{t().lineNumbers.perPage}</button>
    <hr />
    <label class="im-row">
      <span>{t().lineNumbers.interval}</span>
      <input type="number" min="1" max="100" value={lineNumbering.interval}
        onchange={(e) => setLines({ interval: Math.max(1, Math.min(100, Number(e.currentTarget.value) || 1)) })} />
    </label>
    <label class="im-row">
      <input type="checkbox" checked={lineNumbering.countEmpty} onchange={(e) => setLines({ countEmpty: e.currentTarget.checked })} />
      {t().lineNumbers.countEmpty}
    </label>
  </IslandMenu>
  <IslandButton icon="watermark" cmd="pageDecor" title={t().pageDecor.title} active={!!(pageDecor.background || pageDecor.border || pageDecor.watermark)} onclick={() => (decorOpen = true)} />
  <IslandButton icon="foldMarks" cmd="foldMarks" title={foldMarksFit ? t().ribbon.foldMarksHint : t().ribbon.foldMarksA4Hint} active={foldMarks && foldMarksFit} disabled={!foldMarksFit} onclick={() => (foldMarks = !foldMarks)} />
</div>

<div class="toolbar-separator"></div>

<!-- Absolute indent and spacing: the ruler drags these, but only here can a value be typed. -->
<div class="toolbar-group">
  <IslandMenu id="paragraphFields" content={indentIcon} cmd="paragraphFields" title={t().ribbon.groups.paragraph} disabled={!editor} minWidth={240}>
    <div class="im-grid">
      <label class="im-field" data-cmd="indentLeft" title={`${t().ribbon.indentLeft} (${unitSymbol()})`}>
        <span>{t().ribbon.indentLeft}</span>
        <input type="text" inputmode="decimal" value={formatLength(indentLeft)}
          onchange={(e) => applyLength((v) => editor?.chain().focus().setIndent(v).run(), e.currentTarget.value)} />
      </label>
      <label class="im-field" data-cmd="spaceBefore">
        <span>{t().ribbon.spaceBefore}</span>
        <input type="text" inputmode="decimal" value={num(spaceBefore)}
          onchange={(e) => apply((v) => editor?.chain().focus().setSpaceBefore(v).run(), e.currentTarget.value)} />
      </label>
      <label class="im-field" data-cmd="indentRight" title={`${t().ribbon.indentRight} (${unitSymbol()})`}>
        <span>{t().ribbon.indentRight}</span>
        <input type="text" inputmode="decimal" value={formatLength(indentRight)}
          onchange={(e) => applyLength((v) => editor?.chain().focus().setIndentRight(v).run(), e.currentTarget.value)} />
      </label>
      <label class="im-field" data-cmd="spaceAfter">
        <span>{t().ribbon.spaceAfter}</span>
        <input type="text" inputmode="decimal" value={num(spaceAfter)}
          onchange={(e) => apply((v) => editor?.chain().focus().setSpaceAfter(v).run(), e.currentTarget.value)} />
      </label>
    </div>
    <hr />
    <button onclick={() => { closeMenu(); onParagraphDialog?.(); }}>{t().paragraphDialog.title}</button>
  </IslandMenu>
  <!-- Several frames picked with Shift+click (frameSelection.ts). -->
  {#if featureOn('multiFrame')}
  <IslandMenu id="alignObjects" icon="alignObjects" cmd="alignObjects" title={t().image.alignObjectsHint} disabled={!arrangeAny}>
    {#each ARRANGES as a}
      {#if a === 'horizontal'}<hr />{/if}
      <button data-cmd={`alignObjects-${a}`} disabled={!canArrange[a]} onclick={() => { closeMenu(); editor?.chain().arrangeFrames(a).focus().run(); }}>{ARRANGE_LABEL[a]()}</button>
    {/each}
  </IslandMenu>
  <IslandMenu id="groupObjects" icon="groupObjects" cmd="groupObjects" title={t().image.groupObjectsHint} disabled={!canGroup && !canUngroup && !groupHasChart}>
    <button data-cmd="groupObjects-group" disabled={!canGroup && !groupHasChart} aria-disabled={groupHasChart || undefined} title={groupHasChart ? t().image.groupNoCharts : undefined} onclick={() => { if (groupHasChart) return; closeMenu(); editor?.chain().groupFrames().focus().run(); }}>{t().image.groupFrames}</button>
    <button data-cmd="groupObjects-ungroup" disabled={!canUngroup} onclick={() => { closeMenu(); editor?.chain().ungroupFrames().focus().run(); }}>{t().image.ungroupFrames}</button>
  </IslandMenu>
  {/if}
</div>

<PageDecorDialog bind:open={decorOpen} bind:decor={pageDecor} bind:sections={extraHfSections} />

{#snippet indentIcon()}
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M6 3h8M6 6.5h8M6 10h8M2 13.5h12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
    <path d="M1.5 4.5 3.5 6.5l-2 2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
{/snippet}

<style>
  input[data-cmd='columnCount']::-webkit-inner-spin-button { opacity: 1; }
</style>
