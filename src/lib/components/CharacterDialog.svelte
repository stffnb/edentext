<script lang="ts">
  import { formatActive, shownColor, type FormatKind } from '../editor/styleToggle';
  import { setShown, setShownFeatures, setShownUnderline, shownFeatures, shownRunAll, shownUnderline, type RunProp } from '../editor/shownFormat';
  import type { Editor } from '@tiptap/core';
  import { t } from '../i18n/i18n.svelte';
  import { uniformFont, uniformFontSize } from '../utils/selectionFormat';
  import { WEB_SAFE_FONTS, fontLabel, isAsianFont, noteFontUse, otherFonts } from './ribbon/fontList.svelte';
  import { LINE_STYLES } from './formatCommands';
  import { TEXT_SCALE, type LineStyle } from '../editor/extensions/textEffects';
  import { borderAttrValue, parseBorderAttr } from '../editor/extensions/tableCellBorders';
  import ColorPicker from './ColorPicker.svelte';
  import FontSizeField from './FontSizeField.svelte';
  import BorderWidthBox from './BorderWidthBox.svelte';
  import { featuresCss, formatFeatures } from '../utils/fontFeatures';
  import { fontFeatureSupport } from '../fonts/fontFeatureSupport';

  // Word's Font / LibreOffice's Character dialog: everything a run carries in one place,
  // applied live to the selection (a bare caret: to what is typed next), as the paragraph
  // dialog is. The second tab holds what no toolbar sets: position, spacing, width, box.
  let { open = $bindable(false), editor, tick }: { open?: boolean; editor: Editor | null; tick: number } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let pane = $state<'font' | 'position' | 'features'>('font');

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  // A new state per transaction: every value below reads it, so each follows the selection.
  let st = $derived(tick >= 0 && editor ? editor.state : null);
  let ts = $derived(st ? (editor!.getAttributes('textStyle') as Record<string, unknown>) : {});
  let font = $derived(st ? uniformFont(st) : '');
  let sizePt = $derived(st ? parseFloat(uniformFontSize(st)) || undefined : undefined);
  let fonts = $derived.by(() => {
    const list = [...new Set([...WEB_SAFE_FONTS, ...otherFonts()])].sort((a, b) => a.localeCompare(b));
    return font && !list.includes(font) ? [font, ...list] : list;
  });
  // What the text shows, its styles included.
  let color = $derived(st ? shownColor(st, 'color') : null);
  let highlight = $derived(st ? shownColor(st, 'highlight') : null);
  // A checkbox shows what the text shows, its styles included; its toggle takes a style's off.
  const shows = (kind: FormatKind) => !!st && formatActive(st, kind);
  // The line, case, effects, position, spacing, width and box as the text shows them, its
  // styles included, each undefined (a blank field) where the selection mixes values.
  let line = $derived(st ? shownUnderline(st) : null);
  let underline = $derived(line?.style ?? 'none');
  let underlineColor = $derived(line?.color ?? null);
  let runs = $derived<Partial<Record<RunProp, unknown>>>(st ? shownRunAll(st) : {});
  const num = (v: unknown) => (typeof v === 'number' ? v : undefined);

  // Raised or lowered by a share of the run's size, as both dialogs state it; the model keeps pt.
  let position = $derived(shows('superscript') ? 'super' : shows('subscript') ? 'sub' : runs.textPosition === undefined ? '' : num(runs.textPosition) ? 'raised' : 'normal');
  let raisePct = $derived(num(runs.textPosition) != null ? Math.round((num(runs.textPosition)! / (sizePt ?? 12)) * 1000) / 10 : 0);
  let spacing = $derived(num(runs.letterSpacing));
  let scale = $derived(num(runs.textScale));
  let kerning = $derived(runs.kerning === undefined ? null : runs.kerning !== false);
  let hidden = $derived(runs.hidden === undefined ? null : runs.hidden === true);
  // The case as a look (LibreOffice's Case box); Change Case rewrites the letters instead.
  let caps = $derived(runs.caps === undefined ? null : typeof runs.caps === 'string' ? runs.caps : '');
  let box = $derived.by(() => { const b = parseBorderAttr(typeof runs.textBorder === 'string' ? runs.textBorder : null); return b && b !== 'none' ? b : null; });
  let padding = $derived(num(runs.textBorderPadding) ?? 0);
  // OpenType features (LibreOffice's Font Features dialog, Word's Advanced tab): each as the
  // runs show it, undefined where they differ; offered where the font has it, all of them
  // where its file is unknown, and always where a run sets it.
  let feats = $derived(st ? shownFeatures(st) : new Map<string, number | undefined>());
  const featValue = (tag: string, byDefault = 0) => (feats.has(tag) ? feats.get(tag) : byDefault);
  const featOn = (tag: string, byDefault = 0) => (featValue(tag, byDefault) ?? 0) > 0;
  const featMixed = (tag: string) => feats.has(tag) && feats.get(tag) === undefined;
  const pairOf = (a: string, b: string) => (featMixed(a) || featMixed(b) ? '-' : feats.get(b) ? b : feats.get(a) ? a : '');
  let numberStyle = $derived(pairOf('lnum', 'onum'));
  let numberWidth = $derived(pairOf('pnum', 'tnum'));
  const SETS = Array.from({ length: 20 }, (_, i) => `ss${String(i + 1).padStart(2, '0')}`);
  let fontHas = $state<Set<string> | null>(null);
  let family = $derived(font.split(',')[0].trim().replace(/^["']|["']$/g, ''));
  $effect(() => {
    const name = family;
    fontHas = null;
    if (!open || !name) return;
    let live = true;
    void fontFeatureSupport(name).then((has) => { if (live) fontHas = has; });
    return () => { live = false; };
  });
  const offered = (...tags: string[]) => tags.some((tag) => !fontHas || fontHas.has(tag) || feats.has(tag));
  let sets = $derived(SETS.filter((tag) => offered(tag)));
  let offersAny = $derived(offered('liga', 'dlig', 'calt', 'hlig', 'smcp', 'lnum', 'onum', 'pnum', 'tnum', 'frac', 'zero', ...SETS));
  // The selection itself where it is short, else a line that shows ligatures and figures.
  let sample = $derived.by(() => {
    if (!st) return '';
    const { from, to } = st.selection;
    const text = st.doc.textBetween(from, to, ' ').trim();
    return text && text.length <= 60 ? text : 'fi fl ff ffi Th st — 0123456789 1/2';
  });
  let previewStyle = $derived([`font-family: '${family || 'Liberation Serif'}'`,
    featuresCss(formatFeatures(new Map([...feats].filter((e): e is [string, number] => e[1] !== undefined)))),
    kerning === false ? 'font-kerning: none' : ''].filter(Boolean).join('; '));

  function setFeatures(change: Record<string, number | null> | null) {
    if (editor) chain().command(setShownFeatures(change)).run();
  }

  function chain() {
    return editor!.chain().focus();
  }
  // Attributes of the shared TextStyle mark; null clears one, and an emptied mark goes.
  function setRun(attrs: Record<string, unknown>) {
    if (editor) chain().setMark('textStyle', attrs).removeEmptyTextStyle().run();
  }
  const numberOf = (e: Event) => parseFloat((e.currentTarget as HTMLInputElement).value);

  function setFont(name: string) {
    if (!editor || !name) return;
    (isAsianFont(name) ? chain().setFontFamilyAsian(name) : chain().setFontFamily(name)).run();
    noteFontUse(name);
  }

  // Run properties as the text should show them: off where only a style draws one (shownFormat.ts).
  function setShownRun(attrs: Partial<Record<RunProp, unknown>>) {
    if (editor) chain().command(setShown(attrs)).run();
  }
  // The line changes from what the text shows; none takes a style's line off too.
  function setLine(change: Parameters<typeof setShownUnderline>[0]) {
    if (editor) chain().command(setShownUnderline(change)).run();
  }

  // Normal takes a style's raise off; super- and subscript then toggle on from there, so a
  // style's own is kept rather than doubled by the mark.
  function setPosition(kind: string) {
    if (!editor) return;
    const raise = kind === 'raised' ? Math.round((sizePt ?? 12) * 0.33 * 10) / 10 : 0;
    const c = chain().unsetSuperscript().unsetSubscript().command(setShown({ textPosition: raise }));
    if (kind === 'super') c.toggleSuperscript();
    else if (kind === 'sub') c.toggleSubscript();
    c.run();
  }

  function setRaise(pct: number) {
    if (Number.isFinite(pct)) setShownRun({ textPosition: Math.round((pct / 100) * (sizePt ?? 12) * 10) / 10 });
  }

  function setBox(width: string, color: string) {
    const spec = width === 'none' ? null : { widthPt: parseFloat(width), color, line: box?.line ?? 'solid' as const };
    if (spec) setShownRun({ textBorder: borderAttrValue(spec), textBorderPadding: padding });
    else if (editor) chain().command(setShown({ textBorder: 'none' })).setMark('textStyle', { textBorderPadding: null }).removeEmptyTextStyle().run();
  }
</script>

{#snippet fontColorIcon()}
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <text x="8" y="14" text-anchor="middle" font-size="15" font-family="sans-serif" fill="currentColor">A</text>
  </svg>
{/snippet}
{#snippet lineIcon()}
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2 13h12" stroke="currentColor" stroke-width="2"/></svg>
{/snippet}
{#snippet markerIcon()}
  <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M4 13l5-9 5 9z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>
{/snippet}

<dialog class="live" bind:this={dialogEl} onclose={() => !dialogEl?.open && (open = false)} onclick={(e) => e.target === dialogEl && (open = false)} aria-label={t().characterDialog.title}>
  <div class="body">
    <h2>{t().characterDialog.title}</h2>

    <div class="tabs" role="tablist">
      <button role="tab" class:active={pane === 'font'} aria-selected={pane === 'font'} onclick={() => (pane = 'font')}>{t().characterDialog.fontTab}</button>
      <button role="tab" class:active={pane === 'position'} aria-selected={pane === 'position'} onclick={() => (pane = 'position')}>{t().characterDialog.positionTab}</button>
      <button role="tab" class:active={pane === 'features'} aria-selected={pane === 'features'} onclick={() => (pane = 'features')}>{t().characterDialog.featuresTab}</button>
    </div>

    <div class="panes">
      <div class="grid" class:off={pane !== 'font'}>
        <label class="row wide"><span>{t().styles.font}</span>
          <select class="font" dir="ltr" value={font} onchange={(e) => setFont(e.currentTarget.value)}>
            {#if !font}<option value="">—</option>{/if}
            {#each fonts as f}<option value={f} style="font-family: '{f}'">{fontLabel(f)}</option>{/each}
          </select>
        </label>
        <div class="row"><span>{t().toolbarExpanded.fontSize}</span>
          <FontSizeField value={sizePt} onChange={(pt) => editor && (pt ? chain().setFontSize(`${pt}pt`).run() : chain().unsetFontSize().run())} />
        </div>

        <div class="checks newline">
          <label class="check"><input type="checkbox" checked={shows('bold')} onchange={() => editor && chain().toggleBold().run()} /><span>{t().toolbar.bold}</span></label>
          <label class="check"><input type="checkbox" checked={shows('italic')} onchange={() => editor && chain().toggleItalic().run()} /><span>{t().toolbar.italic}</span></label>
          <label class="check"><input type="checkbox" checked={shows('strike')} onchange={() => editor && chain().toggleStrike().run()} /><span>{t().toolbar.strikethrough}</span></label>
          <label class="check"><input type="checkbox" checked={hidden === true} indeterminate={hidden === null} onchange={(e) => setShownRun({ hidden: e.currentTarget.checked })} /><span>{t().ribbon.textEffects.hidden}</span></label>
        </div>

        <div class="row newline"><span>{t().toolbarExpanded.fontColor}</span>
          <ColorPicker editor={null} currentColor={color} defaultColor={color || '#C00000'} title={t().toolbarExpanded.fontColor} chevronTitle={t().toolbarExpanded.chooseFontColor}
            clearLabel={t().toolbarExpanded.noColor} onApply={(c) => editor && chain().setColor(c).run()} onClear={() => editor && chain().unsetColor().run()} icon={fontColorIcon} />
        </div>
        <div class="row"><span>{t().toolbarExpanded.highlightColor}</span>
          <ColorPicker editor={null} currentColor={highlight} defaultColor={highlight || '#FFFF00'} title={t().toolbarExpanded.highlightColor} chevronTitle={t().toolbarExpanded.chooseHighlightColor}
            clearLabel={t().toolbarExpanded.noColor} onApply={(c) => editor && chain().setHighlight({ color: c }).run()} onClear={() => editor && chain().unsetHighlight().run()} icon={markerIcon} />
        </div>

        <label class="row newline"><span>{t().toolbar.underline}</span>
          <select value={underline} onchange={(e) => { const v = e.currentTarget.value; setLine(v === 'none' ? null : { lineStyle: v as LineStyle }); }}>
            {#if underline === ''}<option value="">—</option>{/if}
            <option value="none">{t().characterDialog.noUnderline}</option>
            {#each LINE_STYLES as s}<option value={s}>{t().ribbon.lineStyles[s]}</option>{/each}
          </select>
        </label>
        <div class="row"><span>{t().characterDialog.underlineColor}</span>
          <ColorPicker editor={null} disabled={underline === 'none'} currentColor={underlineColor} defaultColor={underlineColor || '#000000'} title={t().characterDialog.underlineColor} chevronTitle={t().characterDialog.underlineColor}
            clearLabel={t().toolbarExpanded.noColor} onApply={(c) => setLine({ lineColor: c })} onClear={() => setLine({ lineColor: null })} icon={lineIcon} />
        </div>
        <div class="checks">
          {#each [['lineBold', 'bold', t().characterDialog.thickLine], ['lineWords', 'words', t().characterDialog.wordsOnly]] as const as [kind, field, label]}
            <label class="check"><input type="checkbox" disabled={underline === 'none'} checked={line?.[field] === true} indeterminate={line?.[field] === null}
              onchange={(e) => setLine({ [kind]: e.currentTarget.checked || null })} /><span>{label}</span></label>
          {/each}
        </div>
        <label class="row newline"><span>{t().characterDialog.caseLabel}</span>
          <select value={caps ?? '-'} onchange={(e) => setShownRun({ caps: e.currentTarget.value || false })}>
            {#if caps === null}<option value="-">—</option>{/if}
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
          <select value={position} onchange={(e) => setPosition(e.currentTarget.value)}>
            {#if position === ''}<option value="">—</option>{/if}
            <option value="normal">{t().characterDialog.normal}</option>
            <option value="super">{t().toolbarExpanded.superscript}</option>
            <option value="sub">{t().toolbarExpanded.subscript}</option>
            <option value="raised">{t().characterDialog.raiseLower}</option>
          </select>
        </label>
        <label class="row"><span>{t().characterDialog.raiseLower}</span>
          <input type="number" min="-100" max="100" step="1" disabled={position !== 'raised'} value={raisePct} onchange={(e) => setRaise(numberOf(e))} /><em>%</em>
        </label>

        <label class="row newline"><span>{t().characterDialog.letterSpacing}</span>
          <input type="number" min="-20" max="100" step="0.1" value={spacing ?? ''} onchange={(e) => { const v = numberOf(e); if (Number.isFinite(v)) setShownRun({ letterSpacing: v }); }} /><em>pt</em>
        </label>
        <label class="row"><span>{t().characterDialog.scale}</span>
          <input type="number" min={TEXT_SCALE.min} max={TEXT_SCALE.max} step="1" value={scale ?? ''} onchange={(e) => { const v = numberOf(e); if (Number.isFinite(v)) setShownRun({ textScale: v }); }} /><em>%</em>
        </label>
        <label class="check newline"><input type="checkbox" checked={kerning === true} indeterminate={kerning === null} onchange={(e) => editor && chain().setMark('textStyle', { kernFromPt: null }).command(setShown({ kerning: e.currentTarget.checked })).removeEmptyTextStyle().run()} /><span>{t().characterDialog.kerning}</span></label>

        <div class="row newline"><span>{t().characterDialog.border}</span>
          <BorderWidthBox style="width: calc(72px + 2em + 8px)" value={box ? String(box.widthPt) : 'none'} onChange={(w) => setBox(w, box?.color ?? '#000000')} />
        </div>
        <div class="row"><span>{t().characterDialog.borderColor}</span>
          <ColorPicker editor={null} disabled={!box} currentColor={box?.color ?? null} defaultColor={box?.color ?? '#000000'} title={t().characterDialog.borderColor} chevronTitle={t().characterDialog.borderColor}
            onApply={(c) => setBox(String(box?.widthPt ?? 0.5), c)} onClear={() => setBox(String(box?.widthPt ?? 0.5), '#000000')} icon={lineIcon} />
        </div>
        <label class="row newline"><span>{t().characterDialog.borderPadding}</span>
          <input type="number" min="0" max="30" step="0.5" disabled={!box} value={padding} onchange={(e) => { const v = numberOf(e); if (Number.isFinite(v)) setShownRun({ textBorderPadding: v }); }} /><em>pt</em>
        </label>
      </div>

      <div class="grid features" class:off={pane !== 'features'}>
        {#snippet feat(tag: string, label: string, byDefault = 0)}
          <label class="check"><input type="checkbox" data-feature={tag} checked={featOn(tag, byDefault)} indeterminate={featMixed(tag)}
            onchange={(e) => setFeatures({ [tag]: e.currentTarget.checked ? 1 : byDefault ? 0 : null })} /><span>{label}</span></label>
        {/snippet}
        <div class="checks feature-checks">
          {#if offered('liga')}{@render feat('liga', t().characterDialog.featLigatures, 1)}{/if}
          {#if offered('dlig')}{@render feat('dlig', t().characterDialog.featDiscretionary)}{/if}
          {#if offered('calt')}{@render feat('calt', t().characterDialog.featContextual, 1)}{/if}
          {#if offered('hlig')}{@render feat('hlig', t().characterDialog.featHistorical)}{/if}
          {#if offered('smcp')}{@render feat('smcp', t().characterDialog.featSmallCaps)}{/if}
          {#if offered('frac')}{@render feat('frac', t().characterDialog.featFractions)}{/if}
          {#if offered('zero')}{@render feat('zero', t().characterDialog.featSlashedZero)}{/if}
          <label class="check"><input type="checkbox" checked={kerning === true} indeterminate={kerning === null} onchange={(e) => editor && chain().setMark('textStyle', { kernFromPt: null }).command(setShown({ kerning: e.currentTarget.checked })).removeEmptyTextStyle().run()} /><span>{t().characterDialog.kerning}</span></label>
        </div>

        {#if offered('lnum', 'onum')}
          <label class="row newline"><span>{t().characterDialog.featNumberStyle}</span>
            <select data-feature="numForm" value={numberStyle} onchange={(e) => setFeatures({ lnum: e.currentTarget.value === 'lnum' ? 1 : null, onum: e.currentTarget.value === 'onum' ? 1 : null })}>
              {#if numberStyle === '-'}<option value="-">—</option>{/if}
              <option value="">{t().characterDialog.featDefault}</option>
              <option value="lnum">{t().characterDialog.featLining}</option>
              <option value="onum">{t().characterDialog.featOldStyle}</option>
            </select>
          </label>
        {/if}
        {#if offered('pnum', 'tnum')}
          <label class="row" class:newline={!offered('lnum', 'onum')}><span>{t().characterDialog.featNumberSpacing}</span>
            <select data-feature="numSpacing" value={numberWidth} onchange={(e) => setFeatures({ pnum: e.currentTarget.value === 'pnum' ? 1 : null, tnum: e.currentTarget.value === 'tnum' ? 1 : null })}>
              {#if numberWidth === '-'}<option value="-">—</option>{/if}
              <option value="">{t().characterDialog.featDefault}</option>
              <option value="pnum">{t().characterDialog.featProportional}</option>
              <option value="tnum">{t().characterDialog.featTabular}</option>
            </select>
          </label>
        {/if}

        {#if sets.length}
          <fieldset class="sets">
            <legend>{t().characterDialog.featStylisticSets}</legend>
            {#each sets as tag (tag)}
              <label class="check"><input type="checkbox" data-feature={tag} checked={featOn(tag)} indeterminate={featMixed(tag)} onchange={(e) => setFeatures({ [tag]: e.currentTarget.checked ? 1 : null })} /><span>{Number(tag.slice(2))}</span></label>
            {/each}
          </fieldset>
        {/if}

        <div class="preview-wrap">
          <span class="caption">{t().characterDialog.featPreview}</span>
          <div class="preview" dir="auto" style={previewStyle}>{sample}</div>
          <p class="hint">{fontHas && !offersAny ? t().characterDialog.featNone : fontHas ? t().characterDialog.featHintKnown : t().characterDialog.featHint}</p>
        </div>
        <div class="reset"><button disabled={!feats.size} onclick={() => setFeatures(null)}>{t().characterDialog.featReset}</button></div>
      </div>
    </div>

    <div class="actions">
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
    width: max-content;
    min-width: 560px;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }

  h2 { font-size: 1rem; }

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
  .panes > * { grid-area: 1 / 1; }
  .off { visibility: hidden; }

  /* One grid of two equal columns: every field ends on the same edge (ParagraphDialog). */
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 20px; align-content: start; }
  .newline { grid-column: 1; }
  .wide { grid-column: 1; }

  .row { display: flex; align-items: center; gap: 8px; }
  .row > span { flex: 1; white-space: nowrap; color: var(--color-text-muted); }
  .row em { width: 2em; font-style: normal; color: var(--color-text-muted); }

  @media (max-width: 600px) {
    .grid { grid-template-columns: 1fr; }
    .row > span { white-space: normal; }
  }

  .row input, .row select {
    width: 72px;
    height: 26px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }
  .row select { width: calc(72px + 2em + 8px); }
  .row select.font { width: 180px; }
  .row input { text-align: right; }
  /* The spin buttons stay in view, as in the other dialogs' number fields. */
  .row input::-webkit-inner-spin-button { opacity: 1; }

  .sets { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(10, auto); gap: 4px 10px; border: 1px solid var(--color-border); border-radius: var(--radius); padding: 6px 10px 8px; margin: 0; }
  .sets legend { color: var(--color-text-muted); padding: 0 4px; }
  .preview-wrap { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 4px; }
  .preview-wrap .caption, .hint { color: var(--color-text-muted); }
  .hint { margin: 0; font-size: 0.8rem; }
  .preview { border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-page-bg, #fff); color: var(--color-page-text, #000);
    padding: 8px 12px; font-size: 22px; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 520px; }
  .reset { grid-column: 1 / -1; display: flex; justify-content: flex-end; }
  .reset button { border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 4px 12px; font: inherit; cursor: pointer; }
  .reset button:disabled { opacity: 0.5; cursor: default; }
  .checks { display: flex; flex-wrap: wrap; gap: 6px 16px; grid-column: 1 / -1; }
  .check { display: flex; align-items: center; gap: 8px; cursor: pointer; }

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
  .actions .primary { background: var(--color-primary); border-color: var(--color-primary); color: #fff; }
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
