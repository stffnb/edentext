<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { cmToPx, type PageMargins } from '../storage/pageMargins';
  import { autoDistanceCm, type LineNumbering } from '../storage/lineNumbering';
  import { sectionOpeners } from '../utils/sectionOpener';
  import { columnStart, numberedBlocks, textLines } from '../utils/textLines';
  import { drawnZoom } from '../utils/zoom';

  // Numbers left of the text, one per rendered line. CSS exposes no line boxes, so
  // every line has to be measured: a Range over each block yields one client rect per
  // run per line, and rects merged by vertical overlap are the lines.
  //
  // Measures every block in the document on each settle. Fine while numbering
  // is on and the document is ordinary; a 400-page one would want a windowed pass keyed
  // to a running count per page.
  let { editor, tick, lineNumbering, sectionNumbering, pageBoxes, marginsAt, isLeft = () => false }: {
    editor: Editor | null;
    tick: number;
    lineNumbering: LineNumbering;
    /** Every section's own where they differ (index 0 = the first), else null. */
    sectionNumbering: LineNumbering[] | null;
    /** One box per page (Editor.svelte): a section on its own paper differs in size. */
    pageBoxes: { top: number; left: number; height: number; width: number }[];
    /** The margins of a page's own section, or of another one on it. */
    marginsAt: (page: number, section?: number) => PageMargins;
    /** Whether a page is a left-hand one, where mirrored margins change sides. */
    isLeft?: (page: number) => boolean;
  } = $props();

  // The page a document-px top falls on, against boxes that may differ in height.
  const pageAt = (top: number) => {
    for (let i = pageBoxes.length - 1; i >= 0; i--) if (top >= pageBoxes[i].top) return i + 1;
    return 1;
  };
  // Measured from the page's own left edge: a narrower section's page is centred.
  const leftOf = ({ top, label, section, column }: Mark) => {
    const page = pageAt(top), m = marginsAt(page, section);
    const text = (pageBoxes[page - 1]?.left ?? 0) + cmToPx(m.mirrored && isLeft(page) ? m.right : m.left), far = cmToPx(numberingOf(section).distanceCm ?? autoDistanceCm(!!column));
    // Beside a further column only the gap is free: closer to the text, but clear of the column before.
    return column?.left ? text + column.left - Math.max(1, Math.min(far, column.gap - label.length * DIGIT_PX - 2)) : text - far;
  };
  // A section past the last one stored shows that one's, as its header does.
  const numberingOf = (section?: number) =>
    (section !== undefined && sectionNumbering?.[Math.min(section, sectionNumbering.length - 1)]) || lineNumbering;

  /** `section` only where the sections differ. */
  type Mark = { top: number; label: string; section?: number; column?: { left: number; gap: number } };
  // Half an em of the 10 pt the numbers are set in.
  const DIGIT_PX = (5 * 96) / 72;
  let marks = $state<Mark[]>([]);
  let host = $state<HTMLElement | null>(null);
  let paper: HTMLElement | null = null;
  let scheduled = false;

  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; measure(); });
  };

  $effect(() => {
    // Re-measure on every edit and on each pagination settle.
    void tick;
    void lineNumbering;
    void sectionNumbering;
    void pageBoxes;
    schedule();
  });

  $effect(() => {
    const el = host;
    if (!el) return;
    paper = el.closest('.paper') as HTMLElement | null;
    paper?.addEventListener('pm-pagecount', schedule);
    return () => paper?.removeEventListener('pm-pagecount', schedule);
  });

  function measure(): void {
    const view = editor?.view;
    if (!view || !host?.isConnected) { marks = []; return; }
    const dom = view.dom as HTMLElement;
    const rect = dom.getBoundingClientRect();
    // The zoom transform scales every measured rect; page boxes and the layer's own
    // coordinates are unscaled document px, so divide the scale back out.
    const scale = drawnZoom(dom);
    const origin = rect.top;
    const out: Mark[] = [];
    // The section each top-level element is in, read only where that changes a number.
    const sections = new Map<Element, number>();
    if (sectionNumbering) {
      const openers = new Set(sectionOpeners(view.state.doc).map((o) => view.nodeDOM(o.top)));
      let n = 0;
      for (const el of dom.children) sections.set(el, openers.has(el) ? ++n : n);
    }
    // null = nothing counted yet: the first numbered line begins the count.
    let count: number | null = null;
    // The page and the section of the last counted line.
    let page = 1;
    let last: number | undefined;
    for (const block of numberedBlocks(dom)) {
      let top: Element = block;
      while (sectionNumbering && top.parentElement && top.parentElement !== dom) top = top.parentElement;
      const section = sections.get(top);
      const numbering = numberingOf(section);
      if (!numbering.on) continue;
      const empty = !block.textContent?.trim();
      const columns = block.closest('.columns-node');
      const lines = textLines(block).map((l) => ({ left: l.left, top: (l.top - origin) / scale, height: (l.bottom - l.top) / scale }));
      for (const line of lines) {
        const linePage = pageAt(line.top);
        // A trailing block pushed past the page surface (into the gap) is no line of
        // either page; numbering it would print into the gap.
        const box = pageBoxes[linePage - 1];
        if (box && line.top > box.top + box.height) continue;
        if (empty && !numbering.countEmpty) continue;
        const restarts: boolean = count === null || (numbering.restart === 'page' && linePage !== page)
          || (numbering.restart === 'section' && section !== last);
        count = restarts ? numbering.start ?? 1 : count! + 1;
        page = linePage;
        last = section;
        if (count % numbering.interval === 0) {
          out.push({ top: line.top + line.height / 2, label: String(count), section, column: columns ? columnStart(columns, line.left, scale) : undefined });
        }
      }
    }
    marks = out;
  }
</script>

<div class="line-number-layer" bind:this={host} aria-hidden="true">
  {#each marks as m}
    <span class="line-number" style="top: {m.top}px; right: calc(100% - {leftOf(m)}px);">{m.label}</span>
  {/each}
</div>

<style>
  /* A sibling of .band-layer inside the scaled .paper, so a top measured against
     .tiptap is the top it draws at; the numbers hang into the left margin. */
  .line-number-layer {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .line-number {
    position: absolute;
    transform: translateY(-50%);
    font-family: var(--font-serif);
    font-size: 10pt;
    line-height: 1;
    color: var(--color-page-text);
    white-space: nowrap;
  }
</style>
