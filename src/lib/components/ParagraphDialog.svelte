<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { formatDecimal, parseDecimal } from '../i18n/number';
  import { formatLength, lengthAttrs, parseLength, readLength, unitSymbol } from '../i18n/lengthUnit.svelte';
  import type { Editor } from '@tiptap/core';
  import { shownAlign, uniformBlockAttr } from '../utils/selectionFormat';
  import { styleLabel, t } from '../i18n/i18n.svelte';
  import { blockFontSize } from '../utils/fontSize';
  import { atLeastPt, atLeastValue, exactPt } from '../utils/lineSpacing';
  import { MAX_HEADING_LEVEL } from '../styles/headings';
  import { resolveStyle } from '../styles/styleSheet';
  import { styleSheet } from '../styles/sheet.svelte';
  import { blockStyleName } from '../editor/extensions/paragraphStyle';
  import { DROP_CAP_DEFAULT, MAX_DROP_LINES, normalizeDropCap, type DropCap } from '../editor/extensions/dropCap';

  type Unit = 'cm' | 'chars';
  type Field = 'left' | 'right' | 'first';

  type Pane = 'indents' | 'breaks' | 'dropCaps';

  // Word's Paragraph dialog. Indents and spacing duplicate the ribbon's fields on
  // purpose; the second tab is the only place the text-flow attrs can be set, the third
  // LibreOffice's drop caps.
  let { open = $bindable(false), pane = $bindable<Pane>('indents'), editor, tick, onTabs }: {
    open?: boolean;
    pane?: Pane;
    editor: Editor | null;
    tick: number;
    onTabs?: () => void;
  } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);

  $effect(() => {
    if (open) unitPicked = {};
  });

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  const ALIGNS = ['left', 'center', 'right', 'justify'] as const;

  // The edge the paragraph is drawn at, an unset one's included; a selection mixing two
  // alignments reads '' and leaves the box blank.
  let align = $derived(tick < 0 || !editor ? 'left' : shownAlign(editor.view));
  // '' is the page's own direction (LibreOffice's "Use superordinate object settings").
  let dir = $derived(read<string | null>('dir', null) ?? '');
  let indent = $derived(read('indent', 0));
  let indentRight = $derived(read('indentRight', 0));
  let indentFirst = $derived(read('indentFirst', 0));
  let indentFirstChars = $derived(read('indentFirstChars', 0));
  let indentChars = $derived(read('indentChars', 0));
  let indentRightChars = $derived(read('indentRightChars', 0));
  // The indent fields count characters when the block does, or once picked.
  let unitPicked = $state<Partial<Record<Field, Unit>>>({});
  let units = $derived({
    left: unitPicked.left ?? (indentChars ? 'chars' : 'cm'),
    right: unitPicked.right ?? (indentRightChars ? 'chars' : 'cm'),
    first: unitPicked.first ?? (indentFirstChars ? 'chars' : 'cm'),
  } as Record<Field, Unit>);
  let values = $derived({
    left: units.left === 'chars' ? indentChars : indent,
    right: units.right === 'chars' ? indentRightChars : indentRight,
    first: units.first === 'chars' ? indentFirstChars : indentFirst,
  } as Record<Field, number | ''>);
  let spaceBefore = $derived(read('spaceBefore', 0));
  let spaceAfter = $derived(read('spaceAfter', 0));
  let lineHeight = $derived(read('lineHeight', '1'));
  // A fixed spacing is a height in pt ('28pt'), a least one 'min:28pt', the rest factors:
  // a preset, or any multiple typed in.
  const LINE_FACTORS = ['1', '1.15', '1.5', '2', '2.5', '3'];
  let multiplePicked = $state(false);
  let lineKind = $derived(exactPt(lineHeight) != null ? 'fixed' : atLeastPt(lineHeight) != null ? 'atLeast'
    : multiplePicked || !LINE_FACTORS.includes(String(lineHeight)) ? 'multiple' : String(lineHeight));
  let linePt = $derived(exactPt(lineHeight) ?? atLeastPt(lineHeight) ?? 12);

  function pickLineKind(v: string) {
    multiplePicked = v === 'multiple';
    const factor = Number(lineHeight);
    const value = v === 'fixed' ? `${linePt}pt` : v === 'atLeast' ? atLeastValue(linePt)
      : v === 'multiple' ? (Number.isFinite(factor) && factor > 0 ? String(lineHeight) : '1') : v;
    editor?.chain().focus().setLineHeight(value).run();
  }

  function setLineAmount(raw: string) {
    const v = parseDecimal(raw);
    if (!(v > 0)) return;
    const value = lineKind === 'fixed' ? `${v}pt` : lineKind === 'atLeast' ? atLeastValue(v) : String(Math.min(v, 10));
    editor?.chain().focus().setLineHeight(value).run();
  }

  // A heading's level, '' for body text; a selection's first block answers for it.
  let outlineLevel = $derived(tick >= 0 && editor?.isActive('heading') ? String(editor.getAttributes('heading').level ?? 1) : '');
  const LEVELS = Array.from({ length: MAX_HEADING_LEVEL }, (_, i) => i + 1);

  // The block's own setting, else its style's; one equal to the style's is stored as none.
  let styleContextual = $derived(tick >= 0 && editor ? resolveStyle(styleSheet(), blockStyleName(editor.state.selection.$from.parent)).para.contextualSpacing === true : false);
  let contextual = $derived(read<boolean | null>('contextualSpacing', null) ?? styleContextual);

  // The flow the block's style lends where the block says nothing (paragraphStyle.ts).
  let styleFlow = $derived(tick >= 0 && editor ? resolveStyle(styleSheet(), blockStyleName(editor.state.selection.$from.parent)).para : {});
  // A page break before: the block's own, else its style's unless the block says 'none'.
  let styleBreak = $derived(styleFlow.pageBreakBefore === true);
  let breakBefore = $derived.by(() => {
    const own = read<string | null>('breakBefore', null);
    return own === 'page' || own === 'column' || (own !== 'none' && styleBreak);
  });
  // widowControl is on unless a paragraph or its style turned it off; the keeps are off unless set.
  let widowControl = $derived(read<boolean | null>('widowControl', null) !== false && styleFlow.widowControl !== false);
  // A heading keeps with next unless it opted out, so there the stored value is `false`.
  let inHeading = $derived(tick >= 0 && !!editor?.isActive('heading'));
  let keepNext = $derived.by(() => {
    const own = read<boolean | null>('keepNext', null);
    return typeof own === 'boolean' ? own : styleFlow.keepNext ?? inHeading;
  });
  let keepLines = $derived(read<boolean | null>('keepLines', null) === true || styleFlow.keepLines === true);
  // LibreOffice's Hyphenation checkbox: on unless this paragraph opted out.
  let hyphenate = $derived(read<boolean | null>('noHyphenation', null) !== true);

  // The first block's drop cap; the fields edit it for every block of the selection.
  let dropCap = $derived(tick >= 0 && editor ? normalizeDropCap(editor.state.selection.$from.parent.attrs.dropCap) : null);
  let capShown = $derived(dropCap ?? DROP_CAP_DEFAULT);
  function setDropCap(change: Partial<DropCap> | null) {
    if (change === null) setAttr('dropCap', null);
    else setAttr('dropCap', normalizeDropCap({ ...capShown, ...change }));
  }

  function read<T>(attr: string, fallback: T): T | '' {
    if (tick < 0 || !editor) return fallback;
    return uniformBlockAttr<T>(editor.state, attr, fallback);
  }

  // Every block in the selection takes the value, whichever node type it is.
  function setAttr(attr: string, value: unknown, headingValue = value) {
    if (!editor) return;
    const chain = editor.chain().focus();
    for (const type of ['paragraph', 'heading']) {
      if (editor.schema.nodes[type]) chain.updateAttributes(type, { [attr]: type === 'heading' ? headingValue : value });
    }
    chain.run();
  }

  function setNumber(attr: string, raw: string) {
    const v = parseDecimal(raw);
    if (!isNaN(v)) setAttr(attr, v);
  }

  // Through the commands, so a field's two units replace each other.
  // A length field reads its unit suffix or the chosen unit; a character count is a plain number.
  function setIndentIn(field: Field, raw: string, unit: Unit) {
    applyIndent(field, unit === 'chars' ? parseDecimal(raw) : parseLength(raw), unit);
  }
  function applyIndent(field: Field, v: number, unit: Unit) {
    if (isNaN(v) || !editor) return;
    const c = editor.chain().focus();
    if (field === 'left') (unit === 'chars' ? c.setIndentChars(v) : c.setIndent(v)).run();
    else if (field === 'right') (unit === 'chars' ? c.setIndentRightChars(v) : c.setIndentRight(v)).run();
    else (unit === 'chars' ? c.setIndentFirstChars(v) : c.setIndentFirst(v)).run();
  }

  // Switching the unit converts the value at the block's size, as the ruler would show it.
  function switchUnit(field: Field, unit: Unit) {
    const current = values[field];
    unitPicked = { ...unitPicked, [field]: unit };
    if (!editor || !current) return;
    const cmPerChar = parseFloat(blockFontSize(editor.state.selection.$from.parent)) / 72 * 2.54;
    const next = unit === 'chars' ? current / cmPerChar : current * cmPerChar;
    applyIndent(field, Math.round(next * 1000) / 1000, unit);
  }

  const num = (v: number | '') => (v === '' ? '' : formatDecimal(v as number));

  const FLOW: { attr: string; on: () => boolean; label: () => string; set: (v: boolean) => void }[] = [
    { attr: 'widowControl', on: () => widowControl, label: () => t().paragraphDialog.widowControl, set: (v) => setAttr('widowControl', v ? null : false) },
    { attr: 'keepNext', on: () => keepNext, label: () => t().paragraphDialog.keepNext, set: (v) => setAttr('keepNext', v === (styleFlow.keepNext ?? false) ? null : v, v === (styleFlow.keepNext ?? true) ? null : v) },
    { attr: 'keepLines', on: () => keepLines, label: () => t().paragraphDialog.keepLines, set: (v) => setAttr('keepLines', v || null) },
    { attr: 'noHyphenation', on: () => hyphenate, label: () => t().paragraphDialog.hyphenate, set: (v) => setAttr('noHyphenation', v ? null : true) },
    { attr: 'breakBefore', on: () => breakBefore, label: () => t().paragraphDialog.pageBreakBefore, set: (v) => setAttr('breakBefore', v === styleBreak ? null : v ? 'page' : 'none') },
  ];
</script>

{#snippet indentField(field: Field)}
  <input type="text" inputmode="decimal" value={units[field] === 'chars' ? num(values[field]) : formatLength(values[field])} onchange={(e) => setIndentIn(field, (e.currentTarget as HTMLInputElement).value, units[field])} />
  <select class="unit" value={units[field]} onchange={(e) => switchUnit(field, (e.currentTarget as HTMLSelectElement).value as Unit)}>
    <option value="cm">{unitSymbol()}</option><option value="chars">{t().paragraphDialog.chars}</option>
  </select>
{/snippet}

<dialog class="live" bind:this={dialogEl} onclose={() => !dialogEl?.open && (open = false)} onclick={(e) => e.target === dialogEl && (open = false)} aria-label={t().paragraphDialog.title}>
  <div class="body">
    <h2>{t().paragraphDialog.title}</h2>

    <div class="tabs" role="tablist">
      <button role="tab" class:active={pane === 'indents'} aria-selected={pane === 'indents'} onclick={() => (pane = 'indents')}>{t().paragraphDialog.indentsTab}</button>
      <button role="tab" class:active={pane === 'breaks'} aria-selected={pane === 'breaks'} onclick={() => (pane = 'breaks')}>{t().paragraphDialog.breaksTab}</button>
      <button role="tab" class:active={pane === 'dropCaps'} aria-selected={pane === 'dropCaps'} onclick={() => (pane = 'dropCaps')}>{t().paragraphDialog.dropCapsTab}</button>
    </div>

    <div class="panes">
      <div class="grid" class:off={pane !== 'indents'}>
        <label class="row">
          <span>{t().align.section}</span>
          <select value={align} onchange={(e) => editor?.chain().focus().setTextAlign((e.currentTarget as HTMLSelectElement).value as never).run()}>
            {#each ALIGNS as a}<option value={a}>{t().align[a]}</option>{/each}
          </select>
        </label>

        <label class="row">
          <span>{t().paragraphDialog.textDirection}</span>
          <select value={dir} onchange={(e) => setAttr('dir', (e.currentTarget as HTMLSelectElement).value || null)}>
            <option value="">{t().paragraphDialog.dirPage}</option>
            <option value="ltr">{t().paragraphDialog.dirLtr}</option>
            <option value="rtl">{t().paragraphDialog.dirRtl}</option>
          </select>
        </label>

        <label class="row">
          <span>{t().paragraphDialog.outlineLevel}</span>
          <select value={outlineLevel} onchange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; editor?.chain().focus().setOutlineLevel(v ? Number(v) : null).run(); }}>
            <option value="">{t().paragraphDialog.outlineBody}</option>
            {#each LEVELS as l}<option value={String(l)}>{t().navigator.levelN(l)}</option>{/each}
          </select>
        </label>

        <label class="row newline"><span>{t().ribbon.indentLeft}</span>{@render indentField('left')}</label>
        <label class="row"><span>{t().ribbon.indentRight}</span>{@render indentField('right')}</label>
        <label class="row"><span>{t().ruler.firstLineIndent}</span>{@render indentField('first')}</label>

        <label class="row newline"><span>{t().ribbon.spaceBefore}</span><input type="text" inputmode="decimal" value={num(spaceBefore)} onchange={(e) => setNumber('spaceBefore', (e.currentTarget as HTMLInputElement).value)} /><em>pt</em></label>
        <label class="row"><span>{t().ribbon.spaceAfter}</span><input type="text" inputmode="decimal" value={num(spaceAfter)} onchange={(e) => setNumber('spaceAfter', (e.currentTarget as HTMLInputElement).value)} /><em>pt</em></label>

        <label class="check wide">
          <input type="checkbox" checked={contextual === true} onchange={(e) => { const v = (e.currentTarget as HTMLInputElement).checked; setAttr('contextualSpacing', v === styleContextual ? null : v); }} />
          <span>{t().paragraphDialog.contextualSpacing}</span>
        </label>

        <label class="row newline">
          <span>{t().toolbarExpanded.lineSpacing}</span>
          <select value={lineKind} onchange={(e) => pickLineKind((e.currentTarget as HTMLSelectElement).value)}>
            {#each LINE_FACTORS as h}<option value={h}>{h === '1' ? t().toolbarExpanded.lineSingle : h === '2' ? t().toolbarExpanded.lineDouble : num(Number(h))}</option>{/each}
            <option value="multiple">{t().toolbarExpanded.lineMultiple}</option>
            <option value="atLeast">{t().toolbarExpanded.lineAtLeast}</option>
            <option value="fixed">{t().toolbarExpanded.lineFixed}</option>
          </select>
        </label>
        {#if lineKind === 'fixed' || lineKind === 'atLeast'}
          <label class="row"><span>{t().toolbarExpanded.lineAmount}</span><input type="text" inputmode="decimal" value={num(linePt)} onchange={(e) => setLineAmount((e.currentTarget as HTMLInputElement).value)} /><em>pt</em></label>
        {:else if lineKind === 'multiple'}
          <label class="row"><span>{t().toolbarExpanded.lineAmount}</span><input type="text" inputmode="decimal" value={num(Number(lineHeight) || 1)} onchange={(e) => setLineAmount((e.currentTarget as HTMLInputElement).value)} /><em>×</em></label>
        {/if}
      </div>
      <div class="flow" class:off={pane !== 'breaks'}>
        {#each FLOW as f}
          <label class="check">
            <input type="checkbox" checked={f.on()} onchange={(e) => f.set((e.currentTarget as HTMLInputElement).checked)} />
            <span>{f.label()}</span>
          </label>
        {/each}
        <p class="hint">{t().paragraphDialog.flowHint}</p>
      </div>
      <div class="grid caps" class:off={pane !== 'dropCaps'}>
        <label class="check wide">
          <input type="checkbox" checked={!!dropCap} onchange={(e) => setDropCap((e.currentTarget as HTMLInputElement).checked ? {} : null)} />
          <span>{t().paragraphDialog.dropCapShow}</span>
        </label>
        <label class="check wide">
          <input type="checkbox" disabled={!dropCap} checked={capShown.length === 0} onchange={(e) => setDropCap({ length: (e.currentTarget as HTMLInputElement).checked ? 0 : 1 })} />
          <span>{t().paragraphDialog.dropCapWholeWord}</span>
        </label>
        <label class="row newline"><span>{t().paragraphDialog.dropCapChars}</span>
          <input type="number" min="1" max="99" step="1" disabled={!dropCap || capShown.length === 0} value={capShown.length || 1}
            onchange={(e) => { const v = Number((e.currentTarget as HTMLInputElement).value); if (v >= 1) setDropCap({ length: v }); }} /><em></em></label>
        <label class="row"><span>{t().paragraphDialog.dropCapLines}</span>
          <input type="number" min="2" max={MAX_DROP_LINES} step="1" disabled={!dropCap} value={capShown.lines}
            onchange={(e) => { const v = Number((e.currentTarget as HTMLInputElement).value); if (v >= 2) setDropCap({ lines: v }); }} /><em></em></label>
        <label class="row newline"><span>{t().paragraphDialog.dropCapDistance}</span>
          <input type="number" {...lengthAttrs(capShown.distance, 0, 10)} disabled={!dropCap}
            onchange={(e) => { const v = readLength(e.currentTarget); if (v >= 0) setDropCap({ distance: v }); }} /><em>{unitSymbol()}</em></label>
        <label class="row"><span>{t().findReplace.characterStyle}</span>
          <select disabled={!dropCap} value={capShown.style ?? ''} onchange={(e) => setDropCap({ style: (e.currentTarget as HTMLSelectElement).value || null })}>
            <option value="">{t().ribbon.dropCap.none}</option>
            {#each Object.keys(styleSheet().character) as name}<option value={name}>{styleLabel(name)}</option>{/each}
          </select>
        </label>
      </div>
    </div>

    <div class="actions">
      <button class="secondary" onclick={() => { open = false; onTabs?.(); }}>{t().paragraphDialog.tabsButton}</button>
      <span class="spacer"></span>
      <button class="primary" onclick={() => (open = false)}>{t().common.close}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    /* Grows with the longest localized label instead of scrolling. */
    width: max-content;
    min-width: 560px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; }

  .tabs {
    display: flex;
    gap: 2px;
    border-bottom: 1px solid var(--color-border);
  }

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

  /* Both panes share one cell, so switching tabs never resizes the dialog. */
  .panes { display: grid; }
  .panes > * { grid-area: 1 / 1; }
  .off { visibility: hidden; }

  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 20px; }
  /* Shorter than the first pane, whose cell it shares: rows keep their own height. */
  .grid.caps { align-content: start; }

  /* Equal columns plus a fixed unit width put every field on the same edge; the
     label takes the rest and never wraps, so no row grows a second line. */
  .newline { grid-column: 1; }

  .row { display: flex; align-items: center; gap: 8px; }
  .row > span { flex: 1; white-space: nowrap; color: var(--color-text-muted); }
  .row em { width: 4.8em; font-style: normal; color: var(--color-text-muted); }

  /* A phone has room for one column, and a long label wraps there instead. */
  @media (max-width: 600px) {
    .grid { grid-template-columns: 1fr; }
    .row > span { white-space: normal; }
  }

  .row input, .row select {
    width: 64px;
    height: 26px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }

  /* No unit of its own, so it reaches across the field and unit columns. */
  .row select { width: calc(72px + 4.8em); }
  /* The unit column is as wide as the switchable unit, so every field keeps one edge. */
  .row select.unit { width: 4.8em; }
  .row input { text-align: right; }

  .flow { display: flex; flex-direction: column; gap: 8px; }
  .check { display: flex; align-items: center; gap: 8px; cursor: pointer; }
  .check.wide { grid-column: 1 / -1; }

  /* Wraps at the dialog width rather than widening it. */
  .hint { width: 0; min-width: 100%; color: var(--color-text-muted); font-size: 0.78rem; }

  .actions { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
  .spacer { flex: 1; }

  .actions button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 5px 14px;
    font: inherit;
    cursor: pointer;
  }

  .actions button:hover { background: var(--color-btn-hover); }

  .actions .primary {
    background: var(--color-primary);
    border-color: var(--color-primary);
    color: #fff;
  }
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
