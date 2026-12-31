<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { HeldNode } from '../editor/held';
  import type { Editor } from '@tiptap/core';
  import { MIN_CONTENT_CM, PX_PER_CM, type PageMargins } from '../storage/pageMargins';
  import { formatDecimal } from '../i18n/number';
  import { activeTabStops, OPEN_TABS_DIALOG_EVENT, type TabAlign, type TabStop } from '../editor/extensions/tabStops';
  import { t, uiRtl } from '../i18n/i18n.svelte';
  import { scaleMarks, snapCm, snapStepCm } from './rulerScale';
  import { formatLength, lengthUnit } from '../i18n/lengthUnit.svelte';
  import { readerScroll } from '../editor/extensions/scrollAnchor';

  // Horizontal ruler: the tab stops and indents of the block the cursor is in.
  // Positions are cm from the text margin the block starts at, the attr's own origin:
  // the left one, or the right one of a right-to-left block, where the ruler runs mirrored.
  // A section on other paper than the widest is centred on the sheet, so `page` places the
  // measured page on it: unscaled px from the sheet's left edge, its width and own margins.
  let { editor, tick, zoom, width, page, gutter = 0, pageRtl = false, editable = false, onMargin }: {
    editor: Editor | null;
    tick: number;
    zoom: number;
    width: number; // the sheet's SCALED width in px (.paper-scaler's)
    // `inner`: the side a mirrored page's inner margin is shown on.
    page: { left: number; width: number; margins: PageMargins; inner?: 'left' | 'right' | null };
    gutter?: number; // the balloon strip .paper-scaler reserves beside the page
    pageRtl?: boolean;
    editable?: boolean;
    // Called on the press; what it returns ends the drag, writing the page's side as shown.
    onMargin?: () => (edge?: 'left' | 'right', cm?: number) => void;
  } = $props();

  const TYPES: TabAlign[] = ['left', 'center', 'right', 'decimal'];
  const DRAG_OFF_PX = 18; // pulled this far off the ruler = drop the stop

  let type = $state<TabAlign>('left');
  let strip: HTMLDivElement;

  const scale = $derived(zoom / 100);
  type Side = 'left' | 'right';
  // A page margin being dragged: the ruler measures from where it will be.
  let marginDrag = $state<{ edge: Side; cm: number; from: number; grab: number } | null>(null);
  const margins = $derived(marginDrag ? { ...page.margins, [marginDrag.edge]: marginDrag.cm } : page.margins);
  const pageCm = $derived(page.width / PX_PER_CM);
  // Scaled px the page stands in from the sheet's edges: the strip spans the page alone.
  const before = $derived(page.left * scale);
  const after = $derived(Math.max(0, width - (page.left + page.width) * scale));
  // The block under the cursor; `tick` re-evaluates it on every transaction.
  const info = $derived(tick >= 0 && editor ? activeTabStops(editor.state) : null);

  // The block's own direction, else the page's.
  const rtl = $derived.by(() => {
    const dir = tick >= 0 ? editor?.state.selection.$from.parent.attrs.dir : null;
    return dir ? dir === 'rtl' : pageRtl;
  });
  // The margin the text starts at, and where it lies on the page.
  const startMargin = $derived(rtl ? margins.right : margins.left);
  const originCm = $derived(rtl ? pageCm - margins.right : margins.left);
  const sign = $derived(rtl ? -1 : 1);

  // cm from the starting text margin → px within the strip, and back.
  const px = (cm: number) => (originCm + sign * cm) * PX_PER_CM * scale;
  const cmAt = (clientX: number) =>
    snapCm(sign * ((clientX - strip.getBoundingClientRect().left) / scale / PX_PER_CM - originCm));
  // Marks stay on the page.
  const onPage = (cm: number) => cm >= -startMargin && cm <= pageCm - startMargin;

  const textCm = $derived(Math.max(0, pageCm - margins.left - margins.right));
  const { ticks, subTicks } = $derived(scaleMarks(startMargin, pageCm, scale, lengthUnit()));

  // Marker glyphs in a shared 10×10 box: L / ⊥ / ⅃, plus ⊥ with a dot for decimal. The
  // stem is the stop's own position, so it stays centred in the box and the foot's
  // direction carries the type.
  const MARK: Record<TabAlign, string> = {
    left: 'M5,1 V9 M4.2,9 H9.5',
    center: 'M5,1 V9 M0.5,9 H9.5',
    right: 'M5,1 V9 M0.5,9 H5.8',
    decimal: 'M5,1 V9 M0.5,9 H9.5',
  };

  type Drag =
    | { kind: 'stop'; index: number }
    | { kind: 'indent' }
    | { kind: 'indentRight' }
    | { kind: 'first' };
  let drag = $state<{ target: Drag; cm: number; from: number; off: boolean } | null>(null);
  let stop: TabStop | null = null; // the one dragged, as it was

  function apply(stops: TabStop[]) {
    editor?.chain().focus().setTabStops(stops).run();
  }

  // A second press on the same unmoved stop within this time is a double-click, opening the
  // Tabs dialog. Counted here: the pointer capture sends the clicks to the strip, not the stop.
  const DOUBLE_CLICK_MS = 500;
  let lastPress = { index: -1, at: 0 };

  // The press still is a click: the end margin's edge and the right indent stand where a
  // right tab belongs, so there it is one on the ruler and only a drag moves the handle.
  const CLICK_PX = 3;
  let click: { x: number } | null = null;
  const clicked = (event: PointerEvent) => event.type === 'pointerup' && !!click;

  // The paragraph a drag began in: a caret that others' edits moved on writes into no other one.
  let block: HeldNode | null = null;
  $effect(() => () => block?.release());
  const caretBlock = () => { const at = editor!.state.selection.$from; return at.depth ? at.before() : null; };

  function start(event: PointerEvent, target: Drag) {
    if (!editor || !info || event.button !== 0) return;
    event.preventDefault(); // keep the caret (and thus the target block) where it is
    event.stopPropagation();
    if (target.kind === 'stop') {
      const again = lastPress.index === target.index && event.timeStamp - lastPress.at < DOUBLE_CLICK_MS;
      lastPress = again ? { index: -1, at: 0 } : { index: target.index, at: event.timeStamp };
      if (again) { window.dispatchEvent(new CustomEvent(OPEN_TABS_DIALOG_EVENT)); return; }
    }
    strip.setPointerCapture(event.pointerId);
    click = { x: event.clientX };
    const cm = cmAt(event.clientX);
    drag = { target, cm, from: cm, off: false };
    stop = target.kind === 'stop' ? info.stops[target.index] : null;
    const at = caretBlock();
    block?.release();
    block = at === null ? null : new HeldNode(editor, at);
  }

  function move(event: PointerEvent) {
    if (click && Math.abs(event.clientX - click.x) > CLICK_PX) click = null;
    if (moveMargin(event) || !drag) return;
    const rect = strip.getBoundingClientRect();
    const off = event.clientY < rect.top - DRAG_OFF_PX || event.clientY > rect.bottom + DRAG_OFF_PX;
    drag = { ...drag, cm: cmAt(event.clientX), off: drag.target.kind === 'stop' && off };
  }

  function end(event: PointerEvent) {
    if (endMargin(event) || !drag || !info) return;
    const { target, cm, from, off } = drag, at = block?.take();
    block?.release();
    block = drag = null;
    strip.releasePointerCapture(event.pointerId);
    if (at === null || (at !== undefined && at !== caretBlock())) return;
    // A click that never moved writes nothing, or it would snap the marker to the pointer
    // (a double-click opening the Tabs dialog nudged its stop).
    if (!off && cm === from) {
      if (target.kind === 'indentRight' && clicked(event)) placeStop(textCm - info.indentRight);
      return;
    }
    lastPress = { index: -1, at: 0 }; // a press that moved its stop starts no double-click
    if (target.kind === 'stop') {
      // By its place: others may have set one before it.
      const index = info.stops.findIndex((s) => s.pos === stop?.pos && s.align === stop.align);
      if (index < 0) return;
      const rest = info.stops.filter((_, i) => i !== index);
      // Dragging moves the stop, so it keeps its alignment and its leader; it stays in the
      // text column, where a click adds one, so it never hides in the margin.
      apply(off ? rest : [...rest, { ...info.stops[index], pos: Math.min(Math.max(cm, 0), textCm) }]);
    } else if (target.kind === 'indent') {
      // Moves the whole block: the first line keeps its offset from the indent.
      editor?.chain().focus().setIndent(Math.max(0, cm)).run();
    } else if (target.kind === 'indentRight') {
      // Measured from the right text edge inwards, mirroring the left indent. Snapped
      // again: the pointer's own snap doesn't survive the subtraction from textCm.
      const snapped = snapCm(Math.max(0, textCm - cm));
      editor?.chain().focus().setIndentRight(snapped).run();
    } else {
      editor?.chain().focus().setIndentFirst(cm - info.indent).run();
    }
  }

  // A click on empty ruler adds a stop of the selected type.
  function addStop(event: PointerEvent) {
    if (!editor || !info || event.button !== 0) return;
    // The margin's own band counts as the text edge: the pointer's snap may lie off it.
    const atEnd = Math.abs(event.clientX - strip.getBoundingClientRect().left - px(textCm)) <= BAND_PX / 2 + 1;
    const cm = atEnd ? textCm : cmAt(event.clientX);
    if (cm <= 0 || cm > textCm) return;
    event.preventDefault();
    placeStop(cm);
  }

  function placeStop(cm: number) {
    if (info) apply([...info.stops, { pos: cm, align: type }]);
  }

  // The page margins, dragged at the shading's edge as the vertical ruler's: each keeps the
  // other plus a strip of text clear, at most the page setup fields' 10 cm.
  const MAX_MARGIN_CM = 10;
  const BAND_PX = 7; // .page-margin's width
  const otherSide = (edge: Side): Side => (edge === 'left' ? 'right' : 'left');
  const maxMargin = (edge: Side) =>
    Math.max(0, Math.min(MAX_MARGIN_CM, pageCm - page.margins[otherSide(edge)] - MIN_CONTENT_CM));
  const clampMargin = (edge: Side, cm: number) =>
    Math.round(snapCm(Math.min(maxMargin(edge), Math.max(0, cm))) * 100) / 100;
  const marginLabel = (edge: Side) => (page.inner
    ? (edge === page.inner ? t().ruler.innerMargin : t().ruler.outerMargin)
    : edge === 'left' ? t().ruler.leftMargin : t().ruler.rightMargin);

  let setMargin: ReturnType<NonNullable<typeof onMargin>> | undefined;
  $effect(() => () => setMargin?.());

  function grabMargin(event: PointerEvent, edge: Side) {
    if (!editable || !onMargin || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation(); // no tab stop where the press lands
    strip.setPointerCapture(event.pointerId);
    click = { x: event.clientX };
    setMargin?.();
    setMargin = onMargin();
    const from = page.margins[edge];
    marginDrag = { edge, cm: from, from, grab: event.clientX + readerScroll(strip).x };
  }

  function moveMargin(event: PointerEvent): boolean {
    if (!marginDrag) return false;
    const travel = (event.clientX + readerScroll(strip).x - marginDrag.grab) / scale / PX_PER_CM;
    const { edge, from } = marginDrag;
    marginDrag = { ...marginDrag, cm: clampMargin(edge, from + (edge === 'left' ? travel : -travel)) };
    return true;
  }

  function endMargin(event: PointerEvent): boolean {
    if (!marginDrag) return false;
    const { edge, cm, from } = marginDrag;
    marginDrag = null;
    strip.releasePointerCapture(event.pointerId);
    if (cm !== from) setMargin?.(edge, cm); else setMargin?.();
    setMargin = undefined;
    if (cm === from && edge === (rtl ? 'left' : 'right') && clicked(event)) addStop(event);
    return true;
  }

  // The arrow moves the boundary the way it points, one snap step at a time.
  function marginKey(event: KeyboardEvent, edge: Side) {
    if (!editable || !onMargin || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    const right = event.key === 'ArrowRight' ? 1 : -1;
    const next = clampMargin(edge, page.margins[edge] + (edge === 'left' ? right : -right) * snapStepCm());
    if (next !== page.margins[edge]) onMargin()(edge, next);
  }
  const marginX = (edge: Side) => (edge === 'left' ? margins.left : pageCm - margins.right) * PX_PER_CM * scale;

  const preview = $derived(drag && !drag.off ? drag.cm : null);

  // Is this the marker being dragged, and where does it draw? While dragging it
  // follows the pointer, otherwise it sits at its stored position.
  const dragging = (t: Drag) => !!drag && drag.target.kind === t.kind
    && (t.kind !== 'stop' || (drag.target as { index: number }).index === t.index);
  const at = (t: Drag, stored: number) => (dragging(t) && preview != null ? preview : stored);
</script>

<!-- The strip beside the page is reserved here too, so the auto margins centre the
     ruler over the same footprint as .paper-scaler and it stays above the page. -->
<div class="ruler" data-sticky-top dir="ltr" style="width: {width + gutter}px; padding-left: {before}px; padding-right: {after + gutter}px">
  <!-- Above the vertical ruler, which a right-to-left interface puts on the right. -->
  <button
    class="tab-type"
    style={uiRtl() ? `left: auto; right: ${after + gutter - 28}px` : `left: ${before - 28}px`}
    onpointerdown={(e) => e.preventDefault()}
    onclick={() => (type = TYPES[(TYPES.indexOf(type) + 1) % TYPES.length])}
    title={t().ruler.tabType[type]}
  >
    <svg viewBox="0 0 10 10"><path d={MARK[type]} /><circle cx="7.8" cy="6.6" r="1.1" class:hide={type !== 'decimal'} /></svg>
  </button>

  <div
    class="strip"
    bind:this={strip}
    onpointerdown={addStop}
    onpointermove={move}
    onpointerup={end}
    onpointercancel={end}
    role="presentation"
  >
    <div class="margin" style="left: 0; width: {Math.min(px(0), px(textCm))}px"></div>
    <div class="margin" style="left: {Math.max(px(0), px(textCm))}px"></div>

    {#each ticks as { cm, label } (cm)}
      {#if onPage(cm)}
        <div class="tick" style="left: {px(cm)}px">
          {#if cm > 0 && cm < textCm && label}<span>{label}</span>{/if}
        </div>
      {/if}
    {/each}
    {#each subTicks as { cm, half } (cm)}
      {#if onPage(cm)}
        <div class="sub" class:half style="left: {px(cm)}px"></div>
      {/if}
    {/each}

    {#if onMargin}
      {#each ['left', 'right'] as const as edge (edge)}
        <div
          class="page-margin"
          class:dragging={marginDrag?.edge === edge}
          class:locked={!editable}
          style="left: {marginX(edge)}px"
          role="slider"
          tabindex={editable ? 0 : -1}
          aria-orientation="horizontal"
          aria-label={marginLabel(edge)}
          aria-disabled={!editable}
          aria-valuemin={0}
          aria-valuemax={Math.round(maxMargin(edge) * 100) / 100}
          aria-valuenow={Math.round(margins[edge] * 100) / 100}
          aria-valuetext={formatLength(margins[edge], true)}
          title={marginLabel(edge)}
          onpointerdown={(e) => grabMargin(e, edge)}
          onkeydown={(e) => marginKey(e, edge)}
        ></div>
      {/each}
    {/if}

    {#if info}
      {#each info.stops as stop, i (i)}
        <div
          class="stop"
          class:dragging={dragging({ kind: 'stop', index: i })}
          style="left: {px(at({ kind: 'stop', index: i }, stop.pos))}px"
          onpointerdown={(e) => start(e, { kind: 'stop', index: i })}
          role="presentation"
          title={t().ruler.tabType[stop.align]}
        >
          <svg viewBox="0 0 10 10" class:mirrored={rtl}><path d={MARK[stop.align]} /><circle cx="7.8" cy="6.6" r="1.1" class:hide={stop.align !== 'decimal'} /></svg>
        </div>
      {/each}

      <div
        class="indent top"
        style="left: {px(at({ kind: 'first' }, info.indent + info.indentFirst))}px"
        onpointerdown={(e) => start(e, { kind: 'first' })}
        role="presentation"
        title={t().ruler.firstLineIndent}
      ></div>
      <div
        class="indent bottom"
        style="left: {px(at({ kind: 'indent' }, info.indent))}px"
        onpointerdown={(e) => start(e, { kind: 'indent' })}
        role="presentation"
        title={t().ruler.leftIndent}
      ></div>
      <div
        class="indent bottom"
        style="left: {px(at({ kind: 'indentRight' }, textCm - info.indentRight))}px"
        onpointerdown={(e) => start(e, { kind: 'indentRight' })}
        role="presentation"
        title={t().ruler.rightIndent}
      ></div>
    {/if}
  </div>
  {#if marginDrag}
    <!-- Where the text column will begin or end, down the page. -->
    <div class="ruler-guide" style="left: {before + marginX(marginDrag.edge)}px"></div>
  {/if}
</div>

<style>
  .ruler {
    /* Sticky against .editor's content box, which already clears the toolbar island.
       The negative margin eats most of that padding (it was spacing the page, not a
       ruler); `top` matches it, or the bar would jump down that far once it scrolls. */
    position: sticky;
    top: -1.125rem;
    z-index: 5;
    margin: -1.125rem auto 0.5rem;
    height: 22px;
    display: flex;
    align-items: stretch;
    user-select: none;
    color: var(--color-text);
  }

  .tab-type {
    position: absolute;
    left: -28px;
    width: 22px;
    height: 22px;
    padding: 2px;
    border: 1px solid var(--color-border);
    border-radius: 3px;
    background: var(--color-surface);
    color: var(--color-text);
    cursor: pointer;
  }

  /* The bar is chrome, not page: --color-surface separates it from the editor
     background in every theme (which --color-bg, being that background, did not). */
  .strip {
    position: relative;
    flex: 1;
    background: var(--color-surface);
    /* --color-border is a hairline meant for white-on-white panels; against the
       editor background the bar needs its own outline to read as one object. */
    border: 1px solid color-mix(in srgb, var(--color-text) 25%, transparent);
    border-radius: 2px;
    overflow: hidden;
    cursor: default;
  }

  /* The margins are shaded, the printable column left plain. A currentColor tint
     darkens a light bar and lightens a dark one, so one rule fits every theme. */
  .margin {
    position: absolute;
    top: 0;
    bottom: 0;
    right: 0;
    background: currentColor;
    opacity: 0.18;
  }

  .tick {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 0;
    transform: translateX(-0.5px);
  }

  /* The mark itself sits along the top edge, clear of the tab markers below. */
  .tick::before {
    content: '';
    position: absolute;
    top: 0;
    height: 4px;
    border-left: 1px solid currentColor;
    opacity: 0.55;
  }

  /* Quarter and half marks sit on the label's line, the half one longer. */
  .sub {
    position: absolute;
    top: 50%;
    height: 3px;
    border-left: 1px solid currentColor;
    opacity: 0.45;
    transform: translate(-0.5px, -50%);
  }

  .sub.half {
    height: 7px;
  }

  .tick span {
    position: absolute;
    left: 50%;
    top:50%;
    transform: translate(-50%, -50%);
    font-size: 10px;
    line-height: 1;
    color: var(--color-text);
    opacity: 0.8;
  }

  .stop {
    position: absolute;
    bottom: 0;
    width: 11px;
    height: 11px;
    margin-left: -5.5px;
    cursor: ew-resize;
    color: var(--color-text);
    /* Above the indent handles: a stop dragged to the text edge sits on the right
       indent's handle, which would otherwise take every grab and keep it undeletable. */
    z-index: 1;
  }
  /* A stop's foot points the way the text runs from it. */
  .stop svg.mirrored {
    transform: scaleX(-1);
  }

  .stop.dragging {
    opacity: 0.6;
  }

  /* Block, or the svg sits on the text baseline: it hung 3px below its box and the
     strip's overflow clipped the glyph's foot, leaving every type a bare stem. */
  svg {
    display: block;
    width: 100%;
    height: 100%;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
  }

  circle {
    fill: currentColor;
    stroke: none;
  }

  .hide {
    display: none;
  }

  /* Indent handles: first line points down from the top edge, the block's left
     indent points up from the bottom edge. */
  /* A page margin's edge: a band across the strip under the markers, which win a press
     where they overlap it. */
  .page-margin {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 7px;
    margin-left: -3.5px;
    cursor: ew-resize;
    touch-action: none;
  }

  .page-margin.locked {
    cursor: default;
  }

  .page-margin:focus-visible {
    outline: 2px solid var(--w-accent);
    outline-offset: -1px;
  }

  .ruler-guide {
    position: absolute;
    top: 100%;
    height: 100vh;
    border-left: 1px dashed var(--w-accent);
    pointer-events: none;
  }

  .indent {
    position: absolute;
    width: 0;
    height: 0;
    margin-left: -5px;
    border-left: 5px solid transparent;
    border-right: 5px solid transparent;
    cursor: ew-resize;
  }

  .indent.top {
    top: 0;
    border-top: 6px solid var(--w-accent);
  }

  .indent.bottom {
    bottom: 0;
    border-bottom: 6px solid var(--w-accent);
  }
</style>
