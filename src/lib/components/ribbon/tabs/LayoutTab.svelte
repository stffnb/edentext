<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { formatDecimal, parseDecimal } from '../../../i18n/number';
  import { focusInPlace } from '../../../editor/extensions/overlay';
  import { formatLength, parseLength, unitSymbol, withUnit } from '../../../i18n/lengthUnit.svelte';
  import type { Editor } from '@tiptap/core';
  import { selectionHasChart } from '../../../editor/extensions/frameGroup';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import { anchored, clickOutside, isMenuOpen, toggleMenu, closeMenu } from '../menu.svelte';
  import { uniformBlockAttr } from '../../../utils/selectionFormat';
  import { MARGIN_PRESETS, SECTION_STARTS, MAX_COLUMN_COUNT, columnState, insertSectionBreak, sectionAt, sectionBreakHere, sectionStartLabel, sectionStartOf, sectionValue, setSectionStart, shownSet, withSection, withSectionProps, pinForFirst, type SectionStart } from '../../sectionSetup';
  import { PAGE_FORMAT_CM, formatDimsCm, isNamedFormat, pageDimsCm, sizeSetup, type NamedPageFormat, type PageFormat } from '../../../storage/pageFormat';
  import { DEFAULT_MARGINS, gutterEdge, gutterOf, gutterPatch, marginAxisLabel, marginPatch, shownMargin, withGutterTop, withMirrored, type PageMargins } from '../../../storage/pageMargins';
  import type { Orientation } from '../../../storage/pageOrientation';
  import { spreadMargins, type HfSet, type HfZone } from '../../../storage/headerFooter';
  import { DEFAULT_PAGE_NUMBERING, PAGE_NUM_FORMATS, clampPageStart, type PageNumbering } from '../../../storage/pageNumbering';
  import { EMPTY_PAGE_DECOR, type PageDecor } from '../../../storage/pageDecor';
  import { DEFAULT_LINE_NUMBERING, type LineNumbering } from '../../../storage/lineNumbering';
  import PageDecorDialog from '../../PageDecorDialog.svelte';
  import SetupScopeChoice from '../../SetupScopeChoice.svelte';
  import { pageSetup } from '../../pageSetupScope.svelte';
  import { formatOrdinal } from '../../../utils/orderedListTypes';
  import { t } from '../../../i18n/i18n.svelte';
  import { featureOn } from '../../../features';
  import { ARRANGES, ARRANGE_LABEL } from '../../frameCommands';
  import { shortcutHint } from '../../../editor/shortcuts';
  import { leftCm, rightCm } from '../../../editor/extensions/indent';
  import { blockFontSize } from '../../../utils/fontSize';
  import { layout, switchLines } from '../../../storage/pageLayout.svelte';
  import { dropOwn } from '../../../storage/sectionLook';
  import { PAGE_VALIGNS, type PageVAlign } from '../../../storage/pageVAlign';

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

  // Align ▸ acts on several frames picked with Shift+click (frameSelection.ts).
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

  // In an open header or footer the section is its page's, not the zone editor's own count.
  let currentSection = $derived(tick >= 0 && editor ? (hfActive ? pageSetup.section : sectionAt(editor.state)) : 0);
  // The paper and orientation the section sets itself — null where it takes the
  // document's, so the menu can mark that row instead of one it never chose.
  // The first section's own values are the document's: with later sections, it can set them alone.
  let ownSection = $derived(currentSection > 0 || pageSetup.count > 1);
  let sectionFormat = $derived(currentSection > 0 ? sectionValue(extraHfSections, currentSection, 'format') : pageFormat);
  let sectionOrientation = $derived(currentSection > 0 ? sectionValue(extraHfSections, currentSection, 'orientation') : pageOrientation);
  let sectionNumFormat = $derived(currentSection > 0 ? sectionValue(extraHfSections, currentSection, 'pageNumberFormat') : pageNumbering.format);

  // The cursor's section's vertical alignment: section 1's is the layout's own.
  let sectionVAlign = $derived<PageVAlign>((shownSet(extraHfSections, currentSection) ?? { vAlign: layout.pageVAlign }).vAlign ?? 'top');
  function setVAlign(v: PageVAlign): void {
    if (currentSection > 0) extraHfSections = withSectionProps(extraHfSections, currentSection, { vAlign: v === 'top' ? null : v });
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

  function setSectionOrientation(o: Orientation | null): void {
    setSectionProp({ orientation: o });
  }

  function setSectionProp(props: Partial<HfSet>): void {
    if (currentSection > 0) {
      extraHfSections = withSectionProps(extraHfSections, currentSection, props);
      return;
    }
    const was = { format: pageFormat, orientation: pageOrientation, pageNumberFormat: pageNumbering.format };
    extraHfSections = pinForFirst(extraHfSections, pageSetup.count, pageSetup.shown, was, props);
    if (props.format) pageFormat = props.format;
    if (props.orientation) pageOrientation = props.orientation;
    if (props.pageNumberFormat) pageNumbering = { ...pageNumbering, format: props.pageNumberFormat };
  }

  // How this section begins (Word's Layout ▸ Section start): its first block's page break
  // and the side it must open on.
  let sectionStart = $derived(tick >= 0 && editor && currentSection > 0 ? sectionStartOf(editor.state, extraHfSections, currentSection) : null);
  function addSectionBreak(start: SectionStart): void {
    closeMenu();
    const out = editor ? insertSectionBreak(editor, extraHfSections, start) : null;
    if (out) extraHfSections = out;
    editor?.commands.focus();
  }
  function changeSectionStart(start: SectionStart): void {
    const out = editor ? setSectionStart(editor, extraHfSections, currentSection, start) : null;
    if (out) extraHfSections = out;
  }
  // Where this section restarts the numbering, if it does (Word's "Start at").
  let sectionPageStart = $derived(sectionValue(extraHfSections, currentSection, 'pageNumberStart'));

  const FORMATS = Object.keys(PAGE_FORMAT_CM) as NamedPageFormat[];
  const EDGES = ['top', 'bottom', 'left', 'right'] as const;

  const fmtCm = (v: number) => formatLength(v);
  // The margins of the section the cursor is in, which the fields show and edit.
  let shownMargins = $derived(pageSetup.shown.margins);

  // Mirrored, the left/right fields are the inner/outer pair and say so.
  const mLabel = (edge: (typeof EDGES)[number]) => t().toolbarExpanded.margins[marginAxisLabel(edge, shownMargins)];

  function setMargin(edge: (typeof EDGES)[number], raw: string) {
    const v = parseLength(raw);
    if (isNaN(v)) return;
    pageSetup.apply({ margins: marginPatch(shownMargins, edge, Math.min(10, Math.max(0, v))) });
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
  function setMargins(next: PageMargins) {
    extraHfSections = spreadMargins(extraHfSections, pageMargins, next);
    pageMargins = next;
  }

  let colState = $derived(tick >= 0 && editor ? columnState(editor.state) : columnState(null));
  let canBreak = $derived(tick >= 0 && !!editor?.can().insertPageBreak());
  let canSection = $derived(tick >= 0 && !!editor && !!sectionBreakHere(editor.state));

  // Columns on a bare caret are the page setup of a section or the document: the text is
  // given its focus back where the reader is, not scrolled to the caret.
  function columnsInPlace(n: number) {
    if (editor?.commands.setColumns(n)) focusInPlace(editor.view);
  }

  function setColumns(n: number) {
    closeMenu();
    columnsInPlace(n);
  }

  // --- Paragraph indent and spacing, in the units Word's Layout tab uses ---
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

  function apply(fn: (v: number) => void, raw: string) {
    const v = parseDecimal(raw);
    if (!isNaN(v)) fn(v);
  }
  function applyLength(fn: (cm: number) => void, raw: string) {
    const v = parseLength(raw);
    if (!isNaN(v)) fn(v);
  }
</script>

<RibbonGroup label={t().ribbon.groups.pageSetup}>
  <div class="rb-menu-wrap" use:clickOutside={'margins'}>
    <RibbonButton variant="big" icon="margins" cmd="margins" label={t().ribbon.margins} title={withUnit(t().toolbarExpanded.pageMargins)} caret active={isMenuOpen('margins')} onclick={() => toggleMenu('margins')} />
    {#if isMenuOpen('margins')}
      <div class="ribbon-menu margin-menu" use:anchored role="menu">
        {#each MARGIN_PRESETS as p}
          <button data-cmd={`margins-${p.key}`} onclick={() => { closeMenu(); pageSetup.apply({ margins: { ...p.m, [gutterEdge(shownMargins)]: p.m[gutterEdge(shownMargins)] + gutterOf(shownMargins) } }); }}>
            {t().ribbon.marginPresets[p.key]}
            <span class="menu-sub">{fmtCm(p.m.top)} / {formatLength(p.m.left, true)}</span>
          </button>
        {/each}
        <hr />
        <SetupScopeChoice />
        <div class="rb-menu-label">{withUnit(t().toolbarExpanded.pageMargins)}</div>
        <div class="margin-grid">
          {#each EDGES as edge}
            <label class="margin-field">
              <span>{mLabel(edge)}</span>
              <input
                type="text"
                inputmode="decimal"
                value={fmtCm(shownMargin(shownMargins, edge))}
                title={withUnit(t().toolbarExpanded.marginField(mLabel(edge)))}
                onchange={(e) => setMargin(edge, (e.currentTarget as HTMLInputElement).value)}
              />
            </label>
          {/each}
          <label class="margin-field" title={t().toolbarExpanded.gutterHint}>
            <span>{t().toolbarExpanded.gutter}</span>
            <input type="text" inputmode="decimal" value={fmtCm(gutterOf(shownMargins))} title={withUnit(t().toolbarExpanded.gutter)}
              onchange={(e) => setGutter((e.currentTarget as HTMLInputElement).value)} />
          </label>
          <!-- Word's gutter position is document-wide, as mirrored margins are. -->
          <label class="margin-field" title={pageMargins.mirrored ? t().toolbarExpanded.gutterPositionMirrored : t().toolbarExpanded.gutterPositionHint}>
            <span>{t().toolbarExpanded.gutterPosition}</span>
            <select data-cmd="gutterPosition" disabled={pageMargins.mirrored === true} value={gutterEdge(pageMargins)}
              onchange={(e) => setMargins(withGutterTop(pageMargins, e.currentTarget.value === 'top'))}>
              <option value="left">{t().toolbarExpanded.margins.left}</option>
              <option value="top">{t().toolbarExpanded.margins.top}</option>
            </select>
          </label>
        </div>
        <label class="check-row" title={t().toolbarExpanded.mirrorMarginsHint}>
          <input
            type="checkbox"
            checked={pageMargins.mirrored === true}
            onchange={(e) => setMargins(withMirrored(pageMargins, e.currentTarget.checked))}
          />
          {t().toolbarExpanded.mirrorMargins}
        </label>
        <hr />
        <div class="rb-menu-label" data-cmd="pageVAlign" title={t().ribbon.vAlignHint}>{t().ribbon.vAlign}</div>
        {#each PAGE_VALIGNS as v}
          <button data-cmd={`pageVAlign-${v}`} class:selected={sectionVAlign === v} title={t().ribbon.vAlignHint} onclick={() => { closeMenu(); setVAlign(v); }}>{vAlignLabel(v)}</button>
        {/each}
      </div>
    {/if}
  </div>

  <div class="rb-menu-wrap" use:clickOutside={'orientation'}>
    <RibbonButton variant="big" icon="orientation" cmd="orientation" label={t().toolbarExpanded.orientation} title={t().toolbarExpanded.orientation} caret active={isMenuOpen('orientation')} onclick={() => toggleMenu('orientation')} />
    {#if isMenuOpen('orientation')}
      <div class="ribbon-menu" use:anchored role="menu">
        {#each (['portrait', 'landscape'] as const) as o}
          <button data-cmd={`orientation-${o}`} class:selected={pageOrientation === o} onclick={() => { closeMenu(); pageOrientation = o; }}>{t().toolbarExpanded[o]}</button>
        {/each}
        {#if ownSection}
          <div class="rb-menu-label">{t().ribbon.thisSection}</div>
          {#each (['portrait', 'landscape'] as const) as o}
            <button class:selected={sectionOrientation === o} onclick={() => { closeMenu(); setSectionOrientation(o); }}>{t().toolbarExpanded[o]}</button>
          {/each}
          {#if currentSection > 0}
            <button class:selected={sectionOrientation === null} onclick={() => { closeMenu(); setSectionOrientation(null); }}>{t().ribbon.likeDocument}</button>
          {/if}
        {/if}
      </div>
    {/if}
  </div>

  <div class="rb-menu-wrap" use:clickOutside={'pageFormat'}>
    <RibbonButton variant="big" icon="pageSize" cmd="pageSize" label={t().ribbon.size} title={t().toolbarExpanded.pageFormat} caret active={isMenuOpen('pageFormat')} onclick={() => toggleMenu('pageFormat')} />
    {#if isMenuOpen('pageFormat')}
      <div class="ribbon-menu format-menu" use:anchored role="menu">
        <div class="menu-scroll">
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
          <div class="rb-menu-label">{withUnit(t().toolbarExpanded.pageSizeCustom)}</div>
          <div class="margin-grid">
            {#each (['w', 'h'] as const) as side}
              {@const label = side === 'w' ? t().toolbarExpanded.pageWidth : t().toolbarExpanded.pageHeight}
              <label class="margin-field">
                <span>{label}</span>
                <input
                  type="text"
                  inputmode="decimal"
                  data-cmd={`pageSize-${side}`}
                  value={fmtCm(pageDimsCm(pageFormat, pageOrientation)[side])}
                  title={label}
                  onchange={(e) => setPageSize(side, e.currentTarget)}
                />
              </label>
            {/each}
          </div>
          {#if ownSection}
            <div class="rb-menu-label">{t().ribbon.thisSection}</div>
            {#each FORMATS as f}
              <button class:selected={sectionFormat === f} onclick={() => { closeMenu(); setSectionProp({ format: f }); }}>
                {t().toolbarExpanded.pageFormats[f]}
              </button>
            {/each}
            {#if sectionFormat && !isNamedFormat(sectionFormat)}
              <button class="selected" onclick={closeMenu}>{t().toolbarExpanded.pageFormatCustom}</button>
            {/if}
            {#if currentSection > 0}
              <button class:selected={sectionFormat === null} onclick={() => { closeMenu(); setSectionProp({ format: null }); }}>{t().ribbon.likeDocument}</button>
            {/if}
          {/if}
        </div>
      </div>
    {/if}
  </div>

  <div class="rb-menu-wrap" use:clickOutside={'columns'}>
    <RibbonButton
      variant="big"
      icon="columns"
      cmd="columns"
      label={t().toolbarExpanded.columns}
      title={hfActive ? t().toolbarExpanded.columnsNotInHf : t().toolbarExpanded.columns}
      disabled={!editor || !!hfActive}
      caret
      active={isMenuOpen('columns')}
      onclick={() => toggleMenu('columns')}
    />
    {#if isMenuOpen('columns')}
      <div class="ribbon-menu" use:anchored role="menu">
        {#each [1, 2, 3] as n}
          <button data-cmd={`columns-${n}`} class:selected={colState.count === n} onclick={() => setColumns(n)}>
            {@render colPreview(n)}
            {n === 1 ? t().toolbarExpanded.columnsOne : n === 2 ? t().toolbarExpanded.columnsTwo : t().toolbarExpanded.columnsThree}
          </button>
        {/each}
        <hr />
        <div class="col-fields">
          <label class="gap-field">
            <span>{t().toolbarExpanded.columnCount}</span>
            <input
              type="number"
              data-cmd="columnCount"
              min="1"
              max={MAX_COLUMN_COUNT}
              step="1"
              value={colState.count}
              onchange={(e) => apply((v) => columnsInPlace(Math.min(MAX_COLUMN_COUNT, Math.max(1, Math.round(v)))), (e.currentTarget as HTMLInputElement).value)}
            />
          </label>
          <label class="gap-field" title={colState.inColumns ? withUnit(t().toolbarExpanded.columnGap) : t().toolbarExpanded.columnGapNeedsColumns}>
            <span>{withUnit(t().toolbarExpanded.columnGap)}</span>
            <input
              type="text"
              inputmode="decimal"
              value={fmtCm(colState.gapCm)}
              disabled={!colState.inColumns}
              onchange={(e) => applyLength((v) => { if (editor?.commands.setColumnGap(v)) focusInPlace(editor.view); }, (e.currentTarget as HTMLInputElement).value)}
            />
          </label>
        </div>
        <label class="check-row" title={colState.inColumns ? undefined : t().toolbarExpanded.columnGapNeedsColumns}>
          <input
            type="checkbox"
            data-cmd="columnSeparator"
            checked={colState.separator}
            disabled={!colState.inColumns}
            onchange={(e) => { if (editor?.commands.setColumnSeparator(e.currentTarget.checked)) focusInPlace(editor.view); }}
          />
          {t().toolbarExpanded.columnSeparator}
        </label>
      </div>
    {/if}
  </div>

  <div class="rb-menu-wrap" use:clickOutside={'breaks'}>
    <RibbonButton
      variant="big"
      icon="pageBreak"
      cmd="breaks"
      label={t().ribbon.breaks}
      title={hfActive ? t().toolbarExpanded.breaksNotInHf : t().ribbon.breaks}
      disabled={!editor || !!hfActive}
      caret
      active={isMenuOpen('breaks')}
      onclick={() => toggleMenu('breaks')}
    />
    {#if isMenuOpen('breaks')}
      <div class="ribbon-menu breaks-menu" use:anchored role="menu">
        <button disabled={!canBreak} title={canBreak ? undefined : t().toolbarExpanded.pageBreakNotHere} onclick={() => { closeMenu(); editor?.chain().focus().insertPageBreak().run(); }}>
          {t().ribbon.pageBreak}
          <span class="menu-key">{shortcutHint('pageBreak')}</span>
        </button>
        <button data-cmd="columnBreak" disabled={!canBreak} title={canBreak ? undefined : t().toolbarExpanded.pageBreakNotHere} onclick={() => { closeMenu(); editor?.chain().focus().insertColumnBreak().run(); }}>
          {t().ribbon.columnBreak}<span class="menu-key">{shortcutHint('splitTable')}</span>
        </button>
        <hr />
        <div class="rb-menu-label">{t().ribbon.sectionBreak}</div>
        {#each SECTION_STARTS as start}
          <button data-cmd={`sectionBreak-${start}`} disabled={!canSection} title={!canSection ? t().toolbarExpanded.sectionBreakNotHere : start === 'odd' || start === 'even' ? t().ribbon.startsOnHint : undefined} onclick={() => addSectionBreak(start)}>
            {sectionStartLabel(t().ribbon, start)}
          </button>
        {/each}
        {#if currentSection > 0}
          <hr />
          <div class="rb-menu-label">{t().ribbon.thisSection}</div>
          {#each SECTION_STARTS as start}
            <label class="check-row" title={start === 'odd' || start === 'even' ? t().ribbon.startsOnHint : undefined}>
              <input type="radio" data-cmd={`sectionStart-${start}`} checked={sectionStart === start} onchange={() => changeSectionStart(start)} />
              {sectionStartLabel(t().ribbon, start)}
            </label>
          {/each}
        {/if}
      </div>
    {/if}
  </div>

  <div class="rb-col">
    <RibbonButton
      variant="small"
      icon="hyphenation"
      cmd="hyphenation"
      label={t().ribbon.hyphenation}
      title={t().ribbon.hyphenationHint}
      active={hyphenate}
      onclick={() => (hyphenate = !hyphenate)}
    />
    <RibbonButton
      variant="small"
      icon="pageRtl"
      cmd="pageRtl"
      label={t().paragraphDialog.dirRtl}
      title={t().ribbon.pageRtlHint}
      active={pageRtl}
      onclick={() => { pageRtl = !pageRtl; extraHfSections = dropOwn(extraHfSections, 'rtl'); }}
    />
    <RibbonButton
      variant="small"
      icon="foldMarks"
      cmd="foldMarks"
      label={t().ribbon.foldMarks}
      title={foldMarksFit ? t().ribbon.foldMarksHint : t().ribbon.foldMarksA4Hint}
      active={foldMarks && foldMarksFit}
      disabled={!foldMarksFit}
      onclick={() => (foldMarks = !foldMarks)}
    />
  </div>

  <div class="rb-col">
    <div class="rb-menu-wrap" use:clickOutside={'lineNum'}>
      <RibbonButton
        variant="small"
        icon="lineNumbers"
        cmd="lineNumbers"
        label={t().ribbon.lineNumbers}
        title={t().lineNumbers.title}
        caret
        active={isMenuOpen('lineNum') || lineNumbering.on}
        onclick={() => toggleMenu('lineNum')}
      />
      {#if isMenuOpen('lineNum')}
        <div class="ribbon-menu" use:anchored role="menu">
          <button class:selected={!lineNumbering.on} onclick={() => setLines({ on: false })}>
            {t().lineNumbers.off}
          </button>
          <button class:selected={lineNumbering.on && lineNumbering.restart === 'continuous'}
            onclick={() => setLines({ on: true, restart: 'continuous' })}>
            {t().lineNumbers.continuous}
          </button>
          <button class:selected={lineNumbering.on && lineNumbering.restart === 'page'}
            onclick={() => setLines({ on: true, restart: 'page' })}>
            {t().lineNumbers.perPage}
          </button>
          <div class="rb-menu-label">{t().lineNumbers.interval}</div>
          <label class="num-row">
            <input type="number" min="1" max="100" value={lineNumbering.interval}
              onchange={(e) => setLines({ interval: Math.max(1, Math.min(100, Number(e.currentTarget.value) || 1)) })} />
          </label>
          <label class="check-row">
            <input type="checkbox" checked={lineNumbering.countEmpty}
              onchange={(e) => setLines({ countEmpty: e.currentTarget.checked })} />
            {t().lineNumbers.countEmpty}
          </label>
        </div>
      {/if}
      </div>
    <RibbonButton
      variant="small"
      icon="watermark"
      cmd="pageDecor"
      label={`${t().ribbon.pageDecor}…`}
      title={t().pageDecor.title}
      onclick={() => (decorOpen = true)}
    />
    <div class="rb-menu-wrap" use:clickOutside={'pageNum'}>
      <RibbonButton
        variant="small"
        icon="pageNumber"
        cmd="pageNumberFormat"
        label={t().ribbon.pageNumberFormat}
        title={t().ribbon.pageNumberFormat}
        caret
        active={isMenuOpen('pageNum')}
        onclick={() => toggleMenu('pageNum')}
      />
      {#if isMenuOpen('pageNum')}
        <div class="ribbon-menu" use:anchored role="menu">
          <div class="rb-menu-label">{t().ribbon.pageNumberFormat}</div>
          {#each PAGE_NUM_FORMATS as f}
            <button class:selected={pageNumbering.format === f} onclick={() => (pageNumbering = { ...pageNumbering, format: f })}>
              <span dir="ltr">{[1, 2, 3].map((n) => formatOrdinal(n, f)).join(', ')}</span>
            </button>
          {/each}
          <div class="rb-menu-label">{t().ribbon.pageNumberStart}</div>
          <label class="num-row">
            <input
              type="number"
              min="1"
              max="9999"
              value={pageNumbering.start}
              onchange={(e) => (pageNumbering = { ...pageNumbering, start: clampPageStart(Number(e.currentTarget.value)) })}
            />
          </label>
          {#if ownSection}
            <div class="rb-menu-label">{t().ribbon.thisSection}</div>
            {#each PAGE_NUM_FORMATS as f}
              <button data-cmd={`sectionPageNumberFormat-${f}`} class:selected={sectionNumFormat === f} onclick={() => setSectionProp({ pageNumberFormat: f })}>
                <span dir="ltr">{[1, 2, 3].map((n) => formatOrdinal(n, f)).join(', ')}</span>
              </button>
            {/each}
            {#if currentSection > 0}
            <button class:selected={sectionNumFormat === null} onclick={() => setSectionProp({ pageNumberFormat: null })}>{t().ribbon.likeDocument}</button>
            <label class="check-row">
              <input
                type="radio"
                checked={sectionPageStart == null}
                onchange={() => setSectionProp({ pageNumberStart: null })}
              />
              {t().ribbon.pageNumberContinue}
            </label>
            <label class="check-row">
              <input
                type="radio"
                checked={sectionPageStart != null}
                onchange={() => setSectionProp({ pageNumberStart: 1 })}
              />
              {t().ribbon.pageNumberStart}
              <input
                class="start-at"
                type="number"
                min="1"
                max="9999"
                disabled={sectionPageStart == null}
                value={sectionPageStart ?? ''}
                onchange={(e) => setSectionProp({ pageNumberStart: clampPageStart(Number(e.currentTarget.value)) })}
              />
            </label>
          {/if}
          {/if}
        </div>
      {/if}
      </div>
  </div>
</RibbonGroup>

<PageDecorDialog bind:open={decorOpen} bind:decor={pageDecor} bind:sections={extraHfSections} />

<div class="ribbon-sep"></div>

<!-- Absolute indent and spacing: the ruler can drag these, but only here can a
     value be typed. -->
<RibbonGroup label={t().ribbon.groups.paragraph} onLauncher={onParagraphDialog} launcherTitle={t().paragraphDialog.title}>
  <div class="field-grid">
    <label class="field" data-cmd="indentLeft" title={`${t().ribbon.indentLeft} (${unitSymbol()})`}>
      <span>{t().ribbon.indentLeft}</span>
      <input type="text" inputmode="decimal" value={formatLength(indentLeft)} disabled={!editor}
        onchange={(e) => applyLength((v) => editor?.chain().focus().setIndent(v).run(), (e.currentTarget as HTMLInputElement).value)} />
    </label>
    <label class="field" data-cmd="spaceBefore">
      <span>{t().ribbon.spaceBefore}</span>
      <input type="text" inputmode="decimal" value={num(spaceBefore)} disabled={!editor}
        onchange={(e) => apply((v) => editor?.chain().focus().setSpaceBefore(v).run(), (e.currentTarget as HTMLInputElement).value)} />
    </label>
    <label class="field" data-cmd="indentRight" title={`${t().ribbon.indentRight} (${unitSymbol()})`}>
      <span>{t().ribbon.indentRight}</span>
      <input type="text" inputmode="decimal" value={formatLength(indentRight)} disabled={!editor}
        onchange={(e) => applyLength((v) => editor?.chain().focus().setIndentRight(v).run(), (e.currentTarget as HTMLInputElement).value)} />
    </label>
    <label class="field" data-cmd="spaceAfter">
      <span>{t().ribbon.spaceAfter}</span>
      <input type="text" inputmode="decimal" value={num(spaceAfter)} disabled={!editor}
        onchange={(e) => apply((v) => editor?.chain().focus().setSpaceAfter(v).run(), (e.currentTarget as HTMLInputElement).value)} />
    </label>
  </div>
</RibbonGroup>

{#if featureOn('multiFrame')}
<div class="ribbon-sep"></div>

<RibbonGroup label={t().ribbon.groups.arrange}>
  <div class="rb-menu-wrap" use:clickOutside={'alignObjects'}>
    <RibbonButton variant="big" icon="alignObjects" cmd="alignObjects" label={t().image.alignObjects} title={t().image.alignObjectsHint} caret disabled={!arrangeAny} active={isMenuOpen('alignObjects')} onclick={() => toggleMenu('alignObjects')} />
    {#if isMenuOpen('alignObjects')}
      <div class="ribbon-menu" use:anchored role="menu">
        {#each ARRANGES as a}
          {#if a === 'horizontal'}<hr />{/if}
          <button data-cmd={`alignObjects-${a}`} disabled={!canArrange[a]} onclick={() => { closeMenu(); editor?.chain().arrangeFrames(a).focus().run(); }}>{ARRANGE_LABEL[a]()}</button>
        {/each}
      </div>
    {/if}
  </div>
  <div class="rb-menu-wrap" use:clickOutside={'groupObjects'}>
    <RibbonButton variant="big" icon="groupObjects" cmd="groupObjects" label={t().image.groupObjects} title={t().image.groupObjectsHint} caret disabled={!canGroup && !canUngroup && !groupHasChart} active={isMenuOpen('groupObjects')} onclick={() => toggleMenu('groupObjects')} />
    {#if isMenuOpen('groupObjects')}
      <div class="ribbon-menu" use:anchored role="menu">
        <button data-cmd="groupObjects-group" disabled={!canGroup && !groupHasChart} aria-disabled={groupHasChart || undefined} title={groupHasChart ? t().image.groupNoCharts : undefined} onclick={() => { if (groupHasChart) return; closeMenu(); editor?.chain().groupFrames().focus().run(); }}>{t().image.groupFrames}</button>
        <button data-cmd="groupObjects-ungroup" disabled={!canUngroup} onclick={() => { closeMenu(); editor?.chain().ungroupFrames().focus().run(); }}>{t().image.ungroupFrames}</button>
      </div>
    {/if}
  </div>
</RibbonGroup>
{/if}

<!-- Word shows the layout rather than naming it. The page is 20 units of text
     width with a 2-unit gutter, so the columns narrow as their count rises. -->
{#snippet colPreview(n: number)}
  {@const gap = 2}
  {@const w = (20 - (n - 1) * gap) / n}
  <svg class="col-preview" width="25" height="32" viewBox="0 0 26 32" fill="none" aria-hidden="true">
    <rect x="0.5" y="0.5" width="25" height="31" rx="1.5" fill="var(--w-surface)" stroke="var(--w-border-strong)" />
    {#each { length: n } as _, c}
      {#each [6, 10, 14, 18, 22, 26] as y}
        <rect x={3 + c * (w + gap)} {y} width={w} height="1.5" fill="var(--w-text-dim)" opacity="0.6" />
      {/each}
    {/each}
  </svg>
{/snippet}

<style>
  .num-row { display: flex; align-items: center; padding: 2px 12px 6px; }
  .num-row input { width: 84px; }
  .check-row { display: flex; align-items: center; gap: 6px; padding: 2px 12px 6px; white-space: nowrap; }
  .check-row .start-at { width: 64px; }

  .rb-menu-wrap { position: relative; }

  /* Two rows of named commands beside the big ones, as the band is one big button tall. */
  .rb-col { display: flex; flex-direction: column; gap: 2px; }
  .rb-col :global(.rb-small) { width: 100%; }

  .col-preview { flex-shrink: 0; }

  .margin-menu, .format-menu, .breaks-menu { min-width: 230px; }
  .format-menu { max-height: 340px; overflow: hidden; }

  .margin-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    padding: 2px 7px 4px;
  }

  .margin-field, .gap-field, .field {
    display: flex;
    align-items: center;
    gap: 6px;
    font-family: var(--w-font);
    font-size: 12px;
    color: var(--w-text-dim);
  }

  .gap-field { padding: 4px 12px; }
  /* One grid for the count and the gap, so both boxes line up. */
  .col-fields { display: grid; grid-template-columns: 1fr auto; }
  .col-fields .gap-field { display: grid; grid-template-columns: subgrid; grid-column: 1 / -1; }
  .col-fields input[type='number'] { padding: 0 1px 0 4px; }
  .col-fields input[type='number']::-webkit-inner-spin-button { opacity: 1; margin-left: 4px; height: 18px; }

  .margin-field select {
    width: 64px;
    height: 24px;
    border: 1px solid var(--w-border-strong);
    border-radius: 3px;
    background: var(--w-surface);
    color: var(--w-text);
    font: inherit;
  }

  .margin-field input, .gap-field input, .field input {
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

  .margin-field input:focus, .gap-field input:focus, .field input:focus {
    outline: none;
    border-color: var(--w-accent);
  }

  /* Word's Layout tab puts indent and spacing side by side, two rows each. */
  .field-grid {
    display: grid;
    grid-template-columns: auto auto;
    align-content: center;
    gap: 3px 12px;
  }

  /* The label takes whatever its grid column is wide, so the boxes line up on that
     column's right edge at any label length. */
  .margin-field > span, .field > span {
    flex: 1;
    white-space: nowrap;
  }

  /* A menu field carries its own colour, so the browser's grey never shows: every
     disabled one here dims itself, and the label with it. */
  .margin-field:has(input:disabled), .gap-field:has(input:disabled),
  .field:has(input:disabled), .margin-field:has(select:disabled) { opacity: 0.5; }
  /* Only the box: the radio beside it is what turns it back on. */
  .check-row .start-at:disabled { opacity: 0.5; }
</style>
