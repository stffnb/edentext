<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { formatDecimal, parseDecimal } from '../i18n/number';
  import { formatLength, lengthAttrs, parseLength, readLength, unitSymbol } from '../i18n/lengthUnit.svelte';
  import type { Editor } from '@tiptap/core';
  import { shownAlign, shownBlocks, shownIndent, shownPara, type ShownView } from '../utils/selectionFormat';
  import { commitTick, commitTyped } from '../utils/fieldCommit';
  import { selectedBlocks } from '../editor/selectedBlocks';
  import { applyDraft, draftView, type DraftStep } from '../editor/draft';
  import { styleLabel, t } from '../i18n/i18n.svelte';
  import { blockFontSize } from '../utils/fontSize';
  import { atLeastPt, atLeastValue, exactPt } from '../utils/lineSpacing';
  import { MAX_HEADING_LEVEL } from '../styles/headings';
  import type { ParaProps } from '../styles/styleSheet';
  import { styleSheet } from '../styles/sheet.svelte';
  import { blockStyleOf, breaksBefore } from '../editor/extensions/paragraphStyle';
  import type { Node as PMNode } from '@tiptap/pm/model';
  import { DROP_CAP_DEFAULT, MAX_DROP_LINES, normalizeDropCap, type DropCap } from '../editor/extensions/dropCap';

  type Unit = 'cm' | 'chars';
  type Field = 'left' | 'right' | 'first';

  type Pane = 'indents' | 'breaks' | 'dropCaps';

  // Word's Paragraph dialog: changes collect in a draft over all three tabs, which OK and
  // Apply write in one undo step and Cancel drops. Indents and spacing duplicate the ribbon's fields on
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
  let okEl = $state<HTMLButtonElement | null>(null);

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  // The editor the fields read, none while the dialog is closed.
  let live = $derived(open && editor && !editor.isDestroyed ? editor : null);

  // One step per changed field, by the field's key; every other field follows the document.
  let steps = $state.raw<Record<string, DraftStep>>({});
  // The outline level first: it swaps the node the others' steps then write to.
  const inOrder = (s: Record<string, DraftStep>) => Object.entries(s).sort(([a], [b]) => +(b === 'level') - +(a === 'level')).map(([, step]) => step);
  let draft = $derived(live && tick >= 0 ? draftView(live, inOrder(steps)) : null);
  let seen = $derived(read(draft));
  // A typed value counts as a change before its field commits it.
  let typing = $state(false);
  let changed = $derived(typing || (!!live && !!draft && !draft.state.doc.eq(live.state.doc)));

  $effect(() => {
    if (open) reset();
  });
  function reset() {
    steps = {};
    unitPicked = {};
    unitBack = {};
    multiplePicked = false;
    typing = false;
  }

  // Drafts a field's step, or drops it where `keys` then show what they show without it.
  function put(key: string, step: DraftStep | undefined, keys: (keyof Shown)[] = [key as keyof Shown]) {
    if (!live) return;
    const { [key]: _, ...rest } = steps;
    steps = rest;
    if (!step) return;
    const without = seen;
    steps = { ...rest, [key]: step };
    if (keys.every((k) => seen[k] === without[k])) steps = rest;
  }

  // A picked option; the box goes back to what was shown, so one no block takes never stays standing.
  function picked(e: Event & { currentTarget: HTMLSelectElement }, shown: string): string {
    const v = e.currentTarget.value;
    e.currentTarget.value = shown;
    return v;
  }

  // The field being typed in commits on leaving it, which a click on a button does not do everywhere.
  function commitField() {
    const el = document.activeElement;
    if (el instanceof HTMLInputElement && dialogEl?.contains(el)) el.blur();
  }
  function apply(focus = false) {
    commitField();
    typing = false;
    if (live && changed) applyDraft(live, inOrder(steps), focus);
    reset();
  }
  function ok() {
    apply(true);
    open = false;
  }
  // Enter in a field is OK, unless it ends an input method's composition.
  function onKeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || !isTyped(e.target)) return;
    e.preventDefault();
    ok();
  }
  const isTyped = (el: EventTarget | null) => el instanceof HTMLInputElement && el.type !== 'checkbox';
  // Only a press that began beside the dialog closes it, not a text selection dragged out.
  let pressed: EventTarget | null = null;

  const ALIGNS = ['left', 'center', 'right', 'justify'] as const;

  const num = (v: number | undefined) => (v === undefined ? '' : formatDecimal(v));
  // What the selected blocks show, undefined where they differ: a field is blank then, a
  // checkbox half set, and a select gets MIXED, which none of its options has.
  const MIXED = 'mixed';
  type Shown = ReturnType<typeof read>;
  function read(view: ShownView | null) {
    const shown = <T,>(get: (node: PMNode, lent: ParaProps) => T, none: T): T | undefined => (view ? shownBlocks(view, get, none) : none);
    const flag = (f: Flag) => shown((n, lent) => f.on(n, lent), f.none ?? false);
    const capField = <K extends keyof DropCap>(key: K) => shown((n) => (capOf(n) ?? DROP_CAP_DEFAULT)[key], DROP_CAP_DEFAULT[key]);
    const unit = (field: Field): Unit => (shown((n) => n.attrs[`${KEYS[field]}Chars`] != null, false) ? 'chars' : 'cm');
    const indent = (field: Field) => (view ? shownIndent(view, KEYS[field], unitPicked[field] ?? unit(field)) : 0);
    return {
      // The edge the paragraph is drawn at, an unset one's included; '' leaves the box blank.
      align: view ? shownAlign(view) : 'left',
      // '' is the page's own direction (LibreOffice's "Use superordinate object settings").
      dir: shown((n) => (n.attrs.dir as string | null) ?? '', '') ?? MIXED,
      // A heading's level, '' for body text.
      level: shown((n) => (n.type.name === 'heading' ? String(n.attrs.level ?? 1) : ''), '') ?? MIXED,
      left: indent('left'), right: indent('right'), first: indent('first'),
      leftUnit: unit('left'), rightUnit: unit('right'), firstUnit: unit('first'),
      spaceBefore: view ? shownPara(view, 'spaceBefore', 0) : 0,
      spaceAfter: view ? shownPara(view, 'spaceAfter', 0) : 0,
      line: view ? shownPara(view, 'lineHeight', '1') : '1',
      contextualSpacing: flag(FLAGS.contextualSpacing), widowControl: flag(FLAGS.widowControl), keepNext: flag(FLAGS.keepNext),
      keepLines: flag(FLAGS.keepLines), hyphenate: flag(FLAGS.hyphenate), pageBreakBefore: flag(FLAGS.pageBreakBefore),
      // The drop caps of the selection; a field edits its one value in every block.
      cap: shown((n) => !!capOf(n), false),
      capWord: shown((n) => (capOf(n) ?? DROP_CAP_DEFAULT).length === 0, false),
      capLines: capField('lines'), capLength: capField('length'), capDistance: capField('distance'), capStyle: capField('style'),
    };
  }

  // The indent fields count characters when the block does, or once picked.
  let unitPicked = $state<Partial<Record<Field, Unit>>>({});
  const KEYS = { left: 'indent', right: 'indentRight', first: 'indentFirst' } as const;
  let units = $derived({ left: unitPicked.left ?? seen.leftUnit, right: unitPicked.right ?? seen.rightUnit, first: unitPicked.first ?? seen.firstUnit } as Record<Field, Unit>);

  // A fixed spacing is a height in pt ('28pt'), a least one 'min:28pt', the rest factors:
  // a preset, or any multiple typed in.
  const LINE_FACTORS = ['1', '1.15', '1.5', '2', '2.5', '3'];
  let multiplePicked = $state(false);
  let lineKind = $derived(seen.line === undefined ? MIXED : exactPt(seen.line) != null ? 'fixed' : atLeastPt(seen.line) != null ? 'atLeast'
    : multiplePicked || !LINE_FACTORS.includes(String(seen.line)) ? 'multiple' : String(seen.line));
  let linePt = $derived(exactPt(seen.line) ?? atLeastPt(seen.line) ?? 12);
  const putLine = (value: string) => put('line', (c) => c.setLineHeight(value));

  function pickLineKind(v: string) {
    const factor = Number(seen.line);
    const value = v === 'fixed' ? `${linePt}pt` : v === 'atLeast' ? atLeastValue(linePt)
      : v === 'multiple' ? (Number.isFinite(factor) && factor > 0 ? String(seen.line) : '1') : v;
    multiplePicked = v === 'multiple';
    putLine(value);
  }

  let lineAmount = $derived(lineKind === 'multiple' ? num(Number(seen.line) || 1) : num(linePt));
  function setLineAmount(v: number) {
    if (!(v > 0)) return;
    putLine(lineKind === 'fixed' ? `${v}pt` : lineKind === 'atLeast' ? atLeastValue(v) : String(Math.min(v, 10)));
  }

  const LEVELS = Array.from({ length: MAX_HEADING_LEVEL }, (_, i) => i + 1);

  // Each checkbox: what a block shows, its style's setting included, and the attr that sets
  // it, null where the style already gives it.
  type Flag = { attr: string; on: (node: PMNode, lent: ParaProps) => boolean; store: (v: boolean, node: PMNode, lent: ParaProps) => unknown; none?: boolean };
  // A heading keeps with next unless its style or itself opts out.
  const lentKeep = (n: PMNode, lent: ParaProps) => lent.keepNext ?? n.type.name === 'heading';
  const FLAGS = {
    contextualSpacing: { attr: 'contextualSpacing', on: (n, lent) => (n.attrs.contextualSpacing ?? lent.contextualSpacing) === true,
      store: (v, _n, lent) => (v === (lent.contextualSpacing === true) ? null : v) },
    widowControl: { attr: 'widowControl', on: (n, lent) => n.attrs.widowControl !== false && lent.widowControl !== false, store: (v) => (v ? null : false), none: true },
    keepNext: { attr: 'keepNext', on: (n, lent) => n.attrs.keepNext ?? lentKeep(n, lent), store: (v, n, lent) => (v === lentKeep(n, lent) ? null : v) },
    keepLines: { attr: 'keepLines', on: (n, lent) => n.attrs.keepLines === true || lent.keepLines === true, store: (v) => v || null },
    // LibreOffice's Hyphenation checkbox: on unless this paragraph opted out.
    hyphenate: { attr: 'noHyphenation', on: (n) => n.attrs.noHyphenation !== true, store: (v) => (v ? null : true), none: true },
    // The block's own break, else its style's unless the block says 'none'.
    pageBreakBefore: { attr: 'breakBefore', on: (n) => breaksBefore(n), store: (v, _n, lent) => (v === (lent.pageBreakBefore === true) ? null : v ? 'page' : 'none') },
  } satisfies Record<string, Flag>;
  const setFlag = (name: keyof typeof FLAGS, v: boolean) => {
    const f: Flag = FLAGS[name];
    put(name, blocks((n, lent) => (f.on(n, lent) === v ? null : { [f.attr]: f.store(v, n, lent) })));
  };
  const FLOW = ['widowControl', 'keepNext', 'keepLines', 'hyphenate', 'pageBreakBefore'] as const;

  const capOf = (n: PMNode) => normalizeDropCap(n.attrs.dropCap);
  // The drop cap fields share one attr, so their changes gather in one step.
  let capChange: Partial<DropCap> | null = null;
  function setDropCap(change: Partial<DropCap> | null) {
    const all = change && { ...(steps.dropCap ? capChange : null), ...change };
    capChange = all;
    put('dropCap', blocks((n) => ({ dropCap: all && normalizeDropCap({ ...(capOf(n) ?? DROP_CAP_DEFAULT), ...all }) })),
      ['cap', 'capLines', 'capLength', 'capDistance', 'capStyle']);
  }
  let capLength = $derived(seen.capLength === undefined ? '' : String(seen.capLength || 1));
  const distanceText = (cm: number | undefined) => String(lengthAttrs(cm).value);
  const atLeast = (min: number, v: number) => (v >= min ? v : NaN);

  // Every paragraph and heading in the selection takes what `attrs` answers for it (null: nothing).
  const blocks = (attrs: (node: PMNode, lent: ParaProps) => Record<string, unknown> | null): DraftStep => (c) =>
    c.command(({ state, tr }) => {
      for (const { node, pos } of selectedBlocks(state)) {
        const set = /^(paragraph|heading)$/.test(node.type.name) ? attrs(node, blockStyleOf(node).para) : null;
        if (set) tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...set });
      }
      return true;
    });
  const setAttr = (attr: 'dir' | 'spaceBefore' | 'spaceAfter', value: unknown) => put(attr, blocks(() => ({ [attr]: value })));

  // Through the commands, so a field's two units replace each other.
  // A length field reads its unit suffix or the chosen unit; a character count is a plain number.
  function setIndentIn(field: Field, input: HTMLInputElement) {
    const unit = units[field], chars = unit === 'chars';
    commitTyped(input, indentText(field), chars ? parseDecimal : parseLength, chars ? num : formatLength, (v) => applyIndent(field, v, unit));
  }
  const indentText = (field: Field) => (units[field] === 'chars' ? num(seen[field]) : formatLength(seen[field]));
  function applyIndent(field: Field, v: number, unit: Unit) {
    if (isNaN(v)) return;
    unitBack = { ...unitBack, [field]: undefined };
    const chars = unit === 'chars';
    put(field, (c) => (field === 'left' ? (chars ? c.setIndentChars(v) : c.setIndent(v))
      : field === 'right' ? (chars ? c.setIndentRightChars(v) : c.setIndentRight(v))
        : (chars ? c.setIndentFirstChars(v) : c.setIndentFirst(v))), [field, `${field}Unit`]);
  }

  // Switching the unit converts the value at the block's size, as the ruler would show it;
  // switching back brings the value from before, not a twice rounded one.
  let unitBack: Partial<Record<Field, { step?: DraftStep }>> = {};
  function switchUnit(field: Field, unit: Unit) {
    const current = seen[field], back = unitBack[field], step = steps[field];
    unitPicked = { ...unitPicked, [field]: unit };
    if (back) {
      unitBack = { ...unitBack, [field]: undefined };
      put(field, back.step, [field, `${field}Unit`]);
      return;
    }
    if (!live || !current) return;
    const cmPerChar = parseFloat(blockFontSize(live.state.selection.$from.parent)) / 72 * 2.54;
    const next = unit === 'chars' ? current / cmPerChar : current * cmPerChar;
    applyIndent(field, Math.round(next * 1000) / 1000, unit);
    unitBack = { ...unitBack, [field]: { step } };
  }

  const tickOf = (v: boolean | undefined) => ({ checked: v === true, indeterminate: v === undefined });
</script>

{#snippet indentField(field: Field)}
  <input type="text" inputmode="decimal" value={indentText(field)} onchange={(e) => setIndentIn(field, e.currentTarget)} />
  <select class="unit" value={units[field]} onchange={(e) => switchUnit(field, (e.currentTarget as HTMLSelectElement).value as Unit)}>
    <option value="cm">{unitSymbol()}</option><option value="chars">{t().paragraphDialog.chars}</option>
  </select>
{/snippet}

<dialog class="live" bind:this={dialogEl} onclose={() => !dialogEl?.open && (open = false)} onkeydown={onKeydown}
  onpointerdown={(e) => (pressed = e.target)} onclick={(e) => e.target === dialogEl && pressed === dialogEl && (open = false)}
  oninput={(e) => (typing = isTyped(e.target))} onchange={() => (typing = false)} onfocusout={() => (typing = false)} aria-label={t().paragraphDialog.title}>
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
          <select value={seen.align} onchange={(e) => { const v = picked(e, seen.align ?? ''); put('align', (c) => c.setTextAlign(v as never)); }}>
            {#each ALIGNS as a}<option value={a}>{t().align[a]}</option>{/each}
          </select>
        </label>

        <label class="row">
          <span>{t().paragraphDialog.textDirection}</span>
          <select value={seen.dir} onchange={(e) => setAttr('dir', picked(e, seen.dir) || null)}>
            <option value="">{t().paragraphDialog.dirPage}</option>
            <option value="ltr">{t().paragraphDialog.dirLtr}</option>
            <option value="rtl">{t().paragraphDialog.dirRtl}</option>
          </select>
        </label>

        <label class="row">
          <span>{t().paragraphDialog.outlineLevel}</span>
          <select value={seen.level} onchange={(e) => { const v = picked(e, seen.level); put('level', (c) => c.setOutlineLevel(v ? Number(v) : null)); }}>
            <option value="">{t().paragraphDialog.outlineBody}</option>
            {#each LEVELS as l}<option value={String(l)}>{t().navigator.levelN(l)}</option>{/each}
          </select>
        </label>

        <label class="row newline"><span>{t().ribbon.indentLeft}</span>{@render indentField('left')}</label>
        <label class="row"><span>{t().ribbon.indentRight}</span>{@render indentField('right')}</label>
        <label class="row"><span>{t().ruler.firstLineIndent}</span>{@render indentField('first')}</label>

        <label class="row newline"><span>{t().ribbon.spaceBefore}</span><input type="text" inputmode="decimal" value={num(seen.spaceBefore)} onchange={(e) => commitTyped(e.currentTarget, num(seen.spaceBefore), parseDecimal, num, (v) => setAttr('spaceBefore', v))} /><em>pt</em></label>
        <label class="row"><span>{t().ribbon.spaceAfter}</span><input type="text" inputmode="decimal" value={num(seen.spaceAfter)} onchange={(e) => commitTyped(e.currentTarget, num(seen.spaceAfter), parseDecimal, num, (v) => setAttr('spaceAfter', v))} /><em>pt</em></label>

        <label class="check wide">
          <input type="checkbox" {...tickOf(seen.contextualSpacing)} onchange={(e) => commitTick(e.currentTarget, seen.contextualSpacing, (v) => setFlag('contextualSpacing', v))} />
          <span>{t().paragraphDialog.contextualSpacing}</span>
        </label>

        <label class="row newline">
          <span>{t().toolbarExpanded.lineSpacing}</span>
          <select value={lineKind} onchange={(e) => pickLineKind(picked(e, lineKind))}>
            {#each LINE_FACTORS as h}<option value={h}>{h === '1' ? t().toolbarExpanded.lineSingle : h === '2' ? t().toolbarExpanded.lineDouble : num(Number(h))}</option>{/each}
            <option value="multiple">{t().toolbarExpanded.lineMultiple}</option>
            <option value="atLeast">{t().toolbarExpanded.lineAtLeast}</option>
            <option value="fixed">{t().toolbarExpanded.lineFixed}</option>
          </select>
        </label>
        {#if lineKind === 'fixed' || lineKind === 'atLeast'}
          <label class="row"><span>{t().toolbarExpanded.lineAmount}</span><input type="text" inputmode="decimal" value={lineAmount} onchange={(e) => commitTyped(e.currentTarget, lineAmount, parseDecimal, num, setLineAmount)} /><em>pt</em></label>
        {:else if lineKind === 'multiple'}
          <label class="row"><span>{t().toolbarExpanded.lineAmount}</span><input type="text" inputmode="decimal" value={lineAmount} onchange={(e) => commitTyped(e.currentTarget, lineAmount, parseDecimal, num, setLineAmount)} /><em>×</em></label>
        {/if}
      </div>
      <div class="flow" class:off={pane !== 'breaks'}>
        {#each FLOW as name}
          <label class="check">
            <input type="checkbox" {...tickOf(seen[name])} onchange={(e) => commitTick(e.currentTarget, seen[name], (v) => setFlag(name, v))} />
            <span>{t().paragraphDialog[name]}</span>
          </label>
        {/each}
        <p class="hint">{t().paragraphDialog.flowHint}</p>
      </div>
      <div class="grid caps" class:off={pane !== 'dropCaps'}>
        <label class="check wide">
          <input type="checkbox" {...tickOf(seen.cap)} onchange={(e) => commitTick(e.currentTarget, seen.cap, (v) => setDropCap(v ? {} : null))} />
          <span>{t().paragraphDialog.dropCapShow}</span>
        </label>
        <label class="check wide">
          <input type="checkbox" disabled={!seen.cap} {...tickOf(seen.capWord)} onchange={(e) => commitTick(e.currentTarget, seen.capWord, (v) => setDropCap({ length: v ? 0 : 1 }))} />
          <span>{t().paragraphDialog.dropCapWholeWord}</span>
        </label>
        <label class="row newline"><span>{t().paragraphDialog.dropCapChars}</span>
          <input type="number" min="1" max="99" step="1" disabled={!seen.cap || seen.capWord !== false} value={capLength}
            onchange={(e) => commitTyped(e.currentTarget, capLength, (raw) => atLeast(1, Number(raw)), String, (v) => setDropCap({ length: v }))} /><em></em></label>
        <label class="row"><span>{t().paragraphDialog.dropCapLines}</span>
          <input type="number" min="2" max={MAX_DROP_LINES} step="1" disabled={!seen.cap} value={seen.capLines ?? ''}
            onchange={(e) => commitTyped(e.currentTarget, String(seen.capLines ?? ''), (raw) => atLeast(2, Number(raw)), String, (v) => setDropCap({ lines: v }))} /><em></em></label>
        <label class="row newline"><span>{t().paragraphDialog.dropCapDistance}</span>
          <input type="number" {...lengthAttrs(seen.capDistance, 0, 10)} disabled={!seen.cap}
            onchange={(e) => commitTyped(e.currentTarget, distanceText(seen.capDistance), () => atLeast(0, readLength(e.currentTarget)), distanceText, (v) => setDropCap({ distance: v }))} /><em>{unitSymbol()}</em></label>
        <label class="row"><span>{t().findReplace.characterStyle}</span>
          <select disabled={!seen.cap} value={seen.capStyle === undefined ? MIXED : seen.capStyle ?? ''} onchange={(e) => setDropCap({ style: picked(e, seen.capStyle === undefined ? MIXED : seen.capStyle ?? '') || null })}>
            <option value="">{t().ribbon.dropCap.none}</option>
            {#each Object.keys(styleSheet().character) as name}<option value={name}>{styleLabel(name)}</option>{/each}
          </select>
        </label>
      </div>
    </div>

    <div class="actions">
      <button class="secondary" onclick={() => { ok(); onTabs?.(); }}>{t().paragraphDialog.tabsButton}</button>
      <span class="spacer"></span>
      <button onclick={() => (open = false)}>{t().common.cancel}</button>
      <button disabled={!changed} onclick={() => { apply(); okEl?.focus(); }}>{t().common.apply}</button>
      <button class="primary" bind:this={okEl} onclick={ok}>{t().common.ok}</button>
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

  .actions button:disabled { opacity: 0.5; cursor: default; }
  .actions button:not(:disabled):hover { background: var(--color-btn-hover); }

  .actions .primary {
    background: var(--color-primary);
    border-color: var(--color-primary);
    color: #fff;
  }
  /* Outranks the generic button hover, which would leave white text on a light fill. */
  .actions .primary:not(:disabled):hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
