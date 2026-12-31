<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import DraftDialog from './DraftDialog.svelte';
  import { caretMarks, runsOf, setFormat, tsOf, shownColor, shownFormat, type FormatKind } from '../editor/styleToggle';
  import { setShown, setShownFeatures, setShownUnderline, shownFeatures, shownOf, shownRunAll, shownUnderline, type RunProp, type ShownRun } from '../editor/shownFormat';
  import { addStep, applyDraft, draftChanges, draftView, type DraftStep, type KeyedSteps } from '../editor/draft';
  import { between, commitTick, commitTyped, pickedIn, tickOf } from '../utils/fieldCommit';
  import type { Editor } from '@tiptap/core';
  import type { EditorState } from '@tiptap/pm/state';
  import { t } from '../i18n/i18n.svelte';
  import { holdSelection } from '../editor/held';
  import { uniformFont, uniformFontSize } from '../utils/selectionFormat';
  import { WEB_SAFE_FONTS, fontLabel, isAsianFont, noteFontUse, otherFonts } from './ribbon/fontList.svelte';
  import { LINE_STYLES } from './formatCommands';
  import { TEXT_SCALE, type LineStyle } from '../editor/extensions/textEffects';
  import { borderAttrValue, parseBorderAttr, type BorderSpec } from '../editor/extensions/tableCellBorders';
  import ColorPicker from './ColorPicker.svelte';
  import FontSizeField from './FontSizeField.svelte';
  import BorderWidthBox from './BorderWidthBox.svelte';
  import FontFeaturesFields from './FontFeaturesFields.svelte';

  // Word's Font / LibreOffice's Character dialog: everything a run carries in one place,
  // collected in a draft over its tabs and written to the selection (a bare caret: to what is
  // typed next) on OK or Apply. The second tab holds what no toolbar sets: position,
  // spacing, width, box.
  let { open = $bindable(false), editor, tick }: { open?: boolean; editor: Editor | null; tick: number } = $props();

  let pane = $state<'font' | 'position' | 'features'>('font');

  // The editor the fields read, none while the dialog is closed.
  let live = $derived(open && editor && !editor.isDestroyed ? editor : null);
  let steps = $state.raw<KeyedSteps<DraftStep>>([]);
  const stateWith = (list: KeyedSteps<DraftStep>) => draftView(live!, list.map((s) => s.step)).state;
  // The text as the draft would leave it: every value below reads it, so an untouched field
  // follows the document and the selection.
  let st = $derived(live && tick >= 0 ? stateWith(steps) : null);
  let changed = $derived(!!live && !!st && draftChanges(live.state, st));

  // Drafts a field's step, or drops it where `shows` reads what it does without it.
  function put(key: string, step: DraftStep, shows: (state: EditorState) => unknown, more = false) {
    if (live) steps = addStep(steps, key, step, (list) => shows(stateWith(list)), more);
  }
  let kept: (() => boolean) | null = null;
  function apply(focus: boolean) {
    if (!live || !kept?.()) return false;
    applyDraft(live, steps.map((s) => s.step), focus);
    if (steps.some((s) => s.key.startsWith('font'))) noteFontUse(picked);
  }

  // What the text shows, its styles included; undefined ('' for a font or colour) and so a
  // blank field or half-set box where the selection mixes values.
  const sizeIn = (state: EditorState) => parseFloat(uniformFontSize(state)) || undefined;
  let font = $derived(st ? uniformFont(st) : '');
  let sizePt = $derived(st ? sizeIn(st) : undefined);
  let fonts = $derived.by(() => {
    const list = [...new Set([...WEB_SAFE_FONTS, ...otherFonts()])].sort((a, b) => a.localeCompare(b));
    return font && !list.includes(font) ? [font, ...list] : list;
  });
  let color = $derived(st ? shownColor(st, 'color') : null);
  let highlight = $derived(st ? shownColor(st, 'highlight') : null);
  const shows = (kind: FormatKind) => (st ? shownFormat(st, kind) : false);
  let line = $derived(st ? shownUnderline(st) : null);
  let underline = $derived(line?.style ?? 'none');
  let runs = $derived<Partial<Record<RunProp, unknown>>>(st ? shownRunAll(st) : {});
  let hidden = $derived(runs.hidden === undefined ? undefined : runs.hidden === true);
  const text = (v: unknown) => (typeof v === 'number' ? String(v) : '');

  // Raised or lowered by a share of each run's size, as both dialogs state it; the model keeps pt.
  const positionIn = (state: EditorState) => {
    const sup = shownFormat(state, 'superscript'), sub = shownFormat(state, 'subscript');
    if (sup === undefined || sub === undefined) return '';
    const raise = shownOf(state, (run) => !!run.get('textPosition'));
    return sup ? 'super' : sub ? 'sub' : raise === undefined ? '' : raise ? 'raised' : 'normal';
  };
  const raiseIn = (state: EditorState) => shownOf(state, (run) => { const pt = run.get('textPosition'); return typeof pt === 'number' ? Math.round((pt / run.sizePt) * 1000) / 10 : 0; });
  let position = $derived(st ? positionIn(st) : 'normal');
  let raisePct = $derived(text(st ? raiseIn(st) : 0));
  let kerning = $derived(runs.kerning === undefined ? undefined : runs.kerning !== false);
  // The case as a look (LibreOffice's Case box); Change Case rewrites the letters instead.
  let caps = $derived(runs.caps === undefined ? '-' : typeof runs.caps === 'string' ? runs.caps : '');

  const boxOf = (run: ShownRun) => { const v = run.get('textBorder'), b = parseBorderAttr(typeof v === 'string' ? v : null); return b && b !== 'none' ? b : null; };
  const boxWidthIn = (state: EditorState) => shownOf(state, (run) => boxOf(run)?.widthPt ?? null);
  const boxColorIn = (state: EditorState) => shownOf(state, (run) => boxOf(run)?.color ?? null);
  let boxWidth = $derived(st ? boxWidthIn(st) : null);
  let boxColor = $derived(st ? boxColorIn(st) : null);
  let boxed = $derived(boxWidth !== null);

  // OpenType features (LibreOffice's Font Features dialog, Word's Advanced tab): each as the
  // runs show it, undefined where they differ (FontFeaturesFields).
  let feats = $derived(st ? shownFeatures(st) : new Map<string, number | undefined>());
  // Without the ones at the font's default, which an unset feature has too.
  const featuresIn = (state: EditorState) => [...shownFeatures(state)].filter(([tag, v]) => v !== (tag === 'liga' || tag === 'calt' ? 1 : 0)).sort();
  let family = $derived(font.split(',')[0].trim().replace(/^["']|["']$/g, ''));
  // The selection itself where it is short, else a line that shows ligatures and figures.
  let sample = $derived.by(() => {
    if (!st) return '';
    const { from, to } = st.selection;
    const text = st.doc.textBetween(from, to, ' ').trim();
    return text && text.length <= 60 ? text : 'fi fl ff ffi Th st — 0123456789 1/2';
  });

  // Text in two scripts can show two fonts before and after, and western text never shows its
  // Asian one: the runs' own fonts tell those changes.
  const ownFonts = (state: EditorState) => (state.selection.empty ? [caretMarks(state)] : runsOf(state, {}).map((r) => r.marks))
    .map((marks) => [tsOf(marks).fontFamily, tsOf(marks).fontFamilyAsian]);
  let picked = '';
  function setFont(name: string) {
    if (!name) return;
    picked = name;
    if (isAsianFont(name)) put('fontAsian', (c) => c.setFontFamilyAsian(name), ownFonts);
    else put('font', (c) => c.setFontFamily(name), (s) => uniformFont(s) || ownFonts(s));
  }
  const setKind = (kind: FormatKind, v: boolean) => put(kind, (c) => c.command(({ state, tr }) => setFormat(state, tr, kind, v)), (s) => shownFormat(s, kind));
  // Run properties as the text should show them: off where only a style draws one (shownFormat.ts).
  const setRun = (prop: RunProp, v: unknown) => put(prop, (c) => c.command(setShown({ [prop]: v })), (s) => shownOf(s, (run) => run.get(prop)));
  // The line changes from what the text shows; none takes a style's line off too.
  const setLine = (change: Parameters<typeof setShownUnderline>[0]) =>
    put('line', (c) => c.command(setShownUnderline(change, !!change && !('lineStyle' in change))), shownUnderline, true);
  const setKerning = (v: boolean) =>
    put('kerning', (c) => c.setMark('textStyle', { kernFromPt: null }).command(setShown({ kerning: v })).removeEmptyTextStyle(), (s) => shownOf(s, (run) => run.get('kerning')));

  // Normal takes a style's raise off; super- and subscript then toggle on from there, so a
  // style's own is kept rather than doubled by the mark.
  function setPosition(kind: string, pct = 33) {
    put('position', (c) => {
      const out = c.unsetSuperscript().unsetSubscript()
        .command(setShown((run) => ({ textPosition: kind === 'raised' ? Math.round((pct / 100) * run.sizePt * 10) / 10 : 0 })));
      return kind === 'super' ? out.toggleSuperscript() : kind === 'sub' ? out.toggleSubscript() : out;
    }, (s) => [positionIn(s), raiseIn(s)]);
  }

  // A width or colour changes in each run's own border, which keeps the rest.
  const setBox = (key: string, change: Partial<NonNullable<BorderSpec>>, shows: (state: EditorState) => unknown) => put(key, (c) => c.command(setShown((run) => {
    const own = boxOf(run);
    return own || change.widthPt ? { textBorder: borderAttrValue({ widthPt: 0.5, color: '#000000', line: 'solid', ...own, ...change }) } : {};
  })), shows);
  function setBoxWidth(width: string) {
    if (width !== 'none') setBox('boxWidth', { widthPt: parseFloat(width) }, boxWidthIn);
    else put('boxWidth', (c) => c.command(setShown({ textBorder: 'none' })).setMark('textStyle', { textBorderPadding: null }).removeEmptyTextStyle(), boxWidthIn);
  }
  const setPadding = (v: number) => put('boxPadding', (c) => c.command(setShown((run) => (boxOf(run) ? { textBorderPadding: v } : {}))),
    (s) => shownOf(s, (run) => run.get('textBorderPadding')));
</script>

<DraftDialog bind:open title={t().characterDialog.title} {changed} edited={steps.length > 0} onapply={apply} onreset={() => { kept = editor && holdSelection(editor, 'text'); steps = []; }}>
  <div class="tabs" role="tablist">
    <button role="tab" class:active={pane === 'font'} aria-selected={pane === 'font'} onclick={() => (pane = 'font')}>{t().characterDialog.fontTab}</button>
    <button role="tab" class:active={pane === 'position'} aria-selected={pane === 'position'} onclick={() => (pane = 'position')}>{t().characterDialog.positionTab}</button>
    <button role="tab" class:active={pane === 'features'} aria-selected={pane === 'features'} onclick={() => (pane = 'features')}>{t().characterDialog.featuresTab}</button>
  </div>

  <div class="panes">
    <div class="grid" class:off={pane !== 'font'}>
      <label class="row wide"><span>{t().styles.font}</span>
        <select class="font" dir="ltr" value={font} onchange={(e) => setFont(pickedIn(e, font))}>
          {#each fonts as f}<option value={f} style="font-family: '{f}'">{fontLabel(f)}</option>{/each}
        </select>
      </label>
      <div class="row"><span>{t().toolbarExpanded.fontSize}</span>
        <FontSizeField value={sizePt} onChange={(pt) => put('size', (c) => (pt ? c.setFontSize(`${pt}pt`) : c.unsetFontSize()), sizeIn)} />
      </div>

      <div class="checks newline">
        <label class="check"><input type="checkbox" {...tickOf(shows('bold'))} onchange={(e) => commitTick(e.currentTarget, shows('bold'), (v) => setKind('bold', v))} /><span>{t().toolbar.bold}</span></label>
        <label class="check"><input type="checkbox" {...tickOf(shows('italic'))} onchange={(e) => commitTick(e.currentTarget, shows('italic'), (v) => setKind('italic', v))} /><span>{t().toolbar.italic}</span></label>
        <label class="check"><input type="checkbox" {...tickOf(shows('strike'))} onchange={(e) => commitTick(e.currentTarget, shows('strike'), (v) => setKind('strike', v))} /><span>{t().toolbar.strikethrough}</span></label>
        <label class="check"><input type="checkbox" {...tickOf(hidden)} onchange={(e) => commitTick(e.currentTarget, hidden, (v) => setRun('hidden', v))} /><span>{t().ribbon.textEffects.hidden}</span></label>
      </div>

      <div class="row newline"><span>{t().toolbarExpanded.fontColor}</span>
        <ColorPicker editor={null} currentColor={color} defaultColor="#000000" title={t().toolbarExpanded.fontColor} chevronTitle={t().toolbarExpanded.chooseFontColor}
          clearLabel={t().toolbarExpanded.noColor} onApply={(v) => put('color', (c) => c.setColor(v), (s) => shownColor(s, 'color'))}
          onClear={() => put('color', (c) => c.unsetColor(), (s) => shownColor(s, 'color'))} />
      </div>
      <div class="row"><span>{t().toolbarExpanded.highlightColor}</span>
        <ColorPicker editor={null} fill currentColor={highlight} defaultColor="#FFFF00" title={t().toolbarExpanded.highlightColor} chevronTitle={t().toolbarExpanded.chooseHighlightColor}
          clearLabel={t().toolbarExpanded.noColor} onApply={(v) => put('highlight', (c) => c.setHighlight({ color: v }), (s) => shownColor(s, 'highlight'))}
          onClear={() => put('highlight', (c) => c.unsetHighlight(), (s) => shownColor(s, 'highlight'))} />
      </div>

      <label class="row newline"><span>{t().toolbar.underline}</span>
        <select value={underline} onchange={(e) => { const v = pickedIn(e, underline); setLine(v === 'none' ? null : { lineStyle: v as LineStyle }); }}>
          <option value="none">{t().characterDialog.noUnderline}</option>
          {#each LINE_STYLES as s}<option value={s}>{t().ribbon.lineStyles[s]}</option>{/each}
        </select>
      </label>
      <div class="row"><span>{t().characterDialog.underlineColor}</span>
        <ColorPicker editor={null} disabled={underline === 'none'} currentColor={line?.color ?? null} defaultColor="#000000" title={t().characterDialog.underlineColor} chevronTitle={t().characterDialog.underlineColor}
          clearLabel={t().toolbarExpanded.noColor} onApply={(c) => setLine({ lineColor: c })} onClear={() => setLine({ lineColor: null })} />
      </div>
      <div class="checks">
        {#each [['lineBold', line?.bold ?? undefined, t().characterDialog.thickLine], ['lineWords', line?.words ?? undefined, t().characterDialog.wordsOnly]] as const as [kind, on, label]}
          <label class="check"><input type="checkbox" disabled={underline === 'none'} {...tickOf(on)} onchange={(e) => commitTick(e.currentTarget, on, (v) => setLine({ [kind]: v || null }))} /><span>{label}</span></label>
        {/each}
      </div>
      <label class="row newline"><span>{t().characterDialog.caseLabel}</span>
        <select value={caps} onchange={(e) => setRun('caps', pickedIn(e, caps) || false)}>
          <option value="">{t().characterDialog.caseNone}</option>
          <option value="uppercase">{t().characterDialog.caseUpper}</option>
          <option value="lowercase">{t().characterDialog.caseLower}</option>
          <option value="capitalize">{t().characterDialog.caseCapitalize}</option>
          <option value="smallCaps">{t().characterDialog.caseSmallCaps}</option>
        </select>
      </label>
    </div>

    <div class="grid" class:off={pane !== 'position'}>
      <label class="row"><span>{t().characterDialog.position}</span>
        <select value={position} onchange={(e) => setPosition(pickedIn(e, position))}>
          <option value="normal">{t().characterDialog.normal}</option>
          <option value="super">{t().toolbarExpanded.superscript}</option>
          <option value="sub">{t().toolbarExpanded.subscript}</option>
          <option value="raised">{t().characterDialog.raiseLower}</option>
        </select>
      </label>
      <label class="row"><span>{t().characterDialog.raiseLower}</span>
        <input type="number" min="-100" max="100" step="1" disabled={position !== 'raised'} value={raisePct}
          onchange={(e) => commitTyped(e.currentTarget, raisePct, between(-100, 100), String, (v) => setPosition('raised', v))} /><em>%</em>
      </label>

      <label class="row newline"><span>{t().characterDialog.letterSpacing}</span>
        <input type="number" min="-20" max="100" step="0.1" value={text(runs.letterSpacing)}
          onchange={(e) => commitTyped(e.currentTarget, text(runs.letterSpacing), between(-20, 100), String, (v) => setRun('letterSpacing', v))} /><em>pt</em>
      </label>
      <label class="row"><span>{t().characterDialog.scale}</span>
        <input type="number" min={TEXT_SCALE.min} max={TEXT_SCALE.max} step="1" value={text(runs.textScale)}
          onchange={(e) => commitTyped(e.currentTarget, text(runs.textScale), between(TEXT_SCALE.min, TEXT_SCALE.max), String, (v) => setRun('textScale', v))} /><em>%</em>
      </label>
      <label class="check newline"><input type="checkbox" {...tickOf(kerning)} onchange={(e) => commitTick(e.currentTarget, kerning, setKerning)} /><span>{t().characterDialog.kerning}</span></label>

      <div class="row newline"><span>{t().characterDialog.border}</span>
        <BorderWidthBox style="width: calc(72px + 2em + 8px)" value={boxWidth === undefined ? '' : boxWidth === null ? 'none' : String(boxWidth)} onChange={setBoxWidth} />
      </div>
      <div class="row"><span>{t().characterDialog.borderColor}</span>
        <ColorPicker editor={null} disabled={!boxed} currentColor={boxColor === undefined ? '' : boxColor} defaultColor="#000000" title={t().characterDialog.borderColor} chevronTitle={t().characterDialog.borderColor}
          onApply={(c) => setBox('boxColor', { color: c }, boxColorIn)} onClear={() => setBox('boxColor', { color: '#000000' }, boxColorIn)} />
      </div>
      <label class="row newline"><span>{t().characterDialog.borderPadding}</span>
        <input type="number" min="0" max="30" step="0.5" disabled={!boxed} value={text(runs.textBorderPadding)}
          onchange={(e) => commitTyped(e.currentTarget, text(runs.textBorderPadding), between(0, 30), String, setPadding)} /><em>pt</em>
      </label>
    </div>

    <FontFeaturesFields {feats} {family} {sample} active={open} hidden={pane !== 'features'} previewExtra={kerning === false ? 'font-kerning: none' : ''}
      onchange={(change) => put('features', (c) => c.command(setShownFeatures(change)), featuresIn, true)}>
      {#snippet extra()}
        <label class="check"><input type="checkbox" {...tickOf(kerning)} onchange={(e) => commitTick(e.currentTarget, kerning, setKerning)} /><span>{t().characterDialog.kerning}</span></label>
      {/snippet}
    </FontFeaturesFields>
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

  /* Both panes share one cell, so switching tabs never resizes the dialog. */
  .panes { display: grid; }
  .panes > :global(*) { grid-area: 1 / 1; }
  .off { visibility: hidden; }

  /* One grid of two equal columns: every field ends on the same edge (ParagraphDialog). */
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 20px; align-content: start; }
  .newline { grid-column: 1; }
  .wide { grid-column: 1; }

  .row { display: flex; align-items: center; gap: 8px; }
  .row > span { flex: 1; white-space: nowrap; color: var(--color-text-muted); }
  .row em { width: 2em; font-style: normal; color: var(--color-text-muted); }

  @media (max-width: 780px) {
    .grid { grid-template-columns: 1fr; }
    .row > span { white-space: normal; }
  }

  .row input, .row select {
    width: 120px;
    height: 26px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }
  .row select { width: calc(120px + 2em + 8px); }
  .row select.font { width: 200px; }
  .row input { text-align: right; }
  /* The spin buttons stay in view, as in the other dialogs' number fields. */
  .row input::-webkit-inner-spin-button { opacity: 1; }

  .checks { display: flex; flex-wrap: wrap; gap: 6px 16px; grid-column: 1 / -1; }
  .check { display: flex; align-items: center; gap: 8px; cursor: pointer; }
</style>
