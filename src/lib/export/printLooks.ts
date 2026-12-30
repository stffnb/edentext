// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The vector PDF's page is static HTML, which no decoration reaches: the inline decorations
// that draw a run's look on the page are written into its document as marks first.
import { Mark, type Editor } from '@tiptap/core';
import { Fragment, type Mark as PMMark, type Node as PMNode } from '@tiptap/pm/model';
import { blockInk } from '../editor/extensions/autoInk';
import { eastAsianLayoutKey } from '../editor/extensions/eastAsianLayout';
import { fitTextKey } from '../editor/extensions/fitText';
import { justifyShrinkKey } from '../editor/extensions/justifyShrink';
import { runBoxes } from '../editor/extensions/runBox';
import { inkClass } from '../utils/color';
import { livePage } from './printPlaces';

type Attrs = Record<string, string>;
/** An inline decoration: a `nodeName` among its attributes gives it a span of its own. */
export type Look = { from: number; to: number; attrs: Attrs };
/** A widget of plain text, after the text ending at `pos` (`before`) or ahead of what starts there. */
export type LookText = { pos: number; before: boolean; text: string; attrs: Attrs };

// Innermost of all marks, as a decoration's span is; `piece` keeps neighbours apart.
export const PrintLook = Mark.create({
  name: 'printLook',
  priority: -1,
  excludes: '',
  addAttributes: () => ({ attrs: { default: null, rendered: false }, piece: { default: 0, rendered: false } }),
  renderHTML: ({ mark }) => ['span', mark.attrs.attrs, 0],
});

// The spans of the looks on one piece, outermost first, as the view nests decorations.
function levels(looks: Look[]): Attrs[] {
  const out: Attrs[] = [{}];
  for (const { attrs: { nodeName, ...attrs } } of looks) {
    if (nodeName) out.unshift({});
    const top = out[0];
    if (attrs.class) top.class = top.class ? `${top.class} ${attrs.class}` : attrs.class;
    if (attrs.style) top.style = top.style ? `${top.style};${attrs.style}` : attrs.style;
  }
  return out;
}

/** The document with each look as marks on its text and inline nodes, and each widget's text. */
export function withLooks(doc: PMNode, { looks, texts }: { looks: Look[]; texts: LookText[] }): PMNode {
  if (!looks.length) return doc;
  const { schema } = doc.type, type = schema.marks.printLook;
  const sorted = [...looks].sort((a, b) => a.from - b.from);
  let first = 0, piece = 0;
  const marked = (node: PMNode, own: Look[]): PMNode => {
    if (!own.length) return node;
    piece++;
    const marks: PMMark[] = levels(own).map((attrs, i, all) => type.create({ piece, attrs: node.isText || i < all.length - 1 ? attrs : { ...attrs, 'data-print-atom': '' } }));
    return node.mark([...node.marks, ...marks]);
  };
  const walk = (node: PMNode, start: number): PMNode => {
    if (!node.childCount) return node;
    const kids: PMNode[] = [];
    node.forEach((child, offset) => {
      const at = start + offset, end = at + child.nodeSize;
      while (first < sorted.length && sorted[first].to <= at) first++;
      const own: Look[] = [];
      if (child.isInline) for (let i = first; i < sorted.length && sorted[i].from < end; i++) if (sorted[i].to > at) own.push(sorted[i]);
      if (!child.isText) {
        kids.push(marked(walk(child, at + 1), own.filter((l) => l.from <= at && l.to >= end)));
        return;
      }
      const cuts = [...new Set([at, end, ...own.flatMap((l) => [l.from, l.to])])].filter((p) => p >= at && p <= end).sort((a, b) => a - b);
      for (let i = 1; i < cuts.length; i++) {
        const [a, b] = [cuts[i - 1], cuts[i]];
        const widget = (t: LookText) => { kids.push(marked(schema.text(t.text, child.marks), [{ from: a, to: b, attrs: t.attrs }])); };
        texts.filter((t) => !t.before && t.pos === a).forEach(widget);
        kids.push(marked(child.cut(a - at, b - at), own.filter((l) => l.from <= a && l.to >= b)));
        texts.filter((t) => t.before && t.pos === b).forEach(widget);
      }
    });
    return node.copy(Fragment.fromArray(kids));
  };
  return walk(doc, 0);
}

/** An inline node takes its look on its own element, as on the page. */
export function settleAtoms(host: HTMLElement): void {
  for (const span of Array.from(host.querySelectorAll<HTMLElement>('span[data-print-atom]'))) {
    const el = span.firstElementChild;
    if (!el || span.childNodes.length !== 1) continue;
    if (span.className) el.classList.add(...span.className.split(' '));
    const style = span.getAttribute('style'), own = el.getAttribute('style');
    if (style) el.setAttribute('style', own ? `${own};${style}` : style);
    span.replaceWith(el);
  }
}

/** Every look the page draws on the text of `doc`: what its styles say, and what was measured
 *  in the live view, where that still shows this very text. */
export function pageLooks(doc: PMNode): { looks: Look[]; texts: LookText[] } {
  const looks = runBoxes(doc), texts: LookText[] = [];
  const state = (livePage() as (HTMLElement & { editor?: Editor }) | null)?.editor?.state;
  if (!state || state.doc.content.size !== doc.content.size || state.doc.textContent !== doc.textContent) return { looks, texts };
  for (const key of [fitTextKey, eastAsianLayoutKey, justifyShrinkKey]) {
    for (const d of key.getState(state)?.find() ?? []) {
      const { attrs, toDOM } = (d as unknown as { type: { attrs?: Attrs; toDOM?: () => HTMLElement } }).type;
      if (attrs) looks.push({ from: d.from, to: d.to, attrs });
      else if (toDOM) {
        const el = toDOM();
        texts.push({ pos: d.from, before: d.spec.side < 0, text: el.textContent ?? '', attrs: el.className ? { class: el.className } : {} });
      }
    }
  }
  return { looks, texts };
}

/** The ink class of every fill the document states (autoInk.ts, textBox.ts), a run box's aside. */
export function inkFills(host: HTMLElement): void {
  for (const el of Array.from(host.querySelectorAll<HTMLElement>('[style*="background"], [data-fill]'))) {
    if (el.matches('.rb, .ink-dark, .ink-light')) continue;
    const { fill, fillGradient, fillOpacity } = el.dataset;
    const stops = fillGradient ? (JSON.parse(fillGradient).stops as { color: string }[]).map((s) => s.color) : fill;
    const ink = el.hasAttribute('data-textbox') ? inkClass(stops, Number(fillOpacity ?? 1)) : blockInk(el.style.backgroundColor);
    if (ink) el.classList.add(...ink.split(' '));
  }
}

/** The table row no page's columns hold runs on in one, as the page shows it (columnsFlow.ts). */
export function takeLoneRows(host: HTMLElement): void {
  const live = Array.from(livePage()?.querySelectorAll<HTMLElement>(':scope > .columns-node') ?? []), copies = host.querySelectorAll<HTMLElement>(':scope > .columns-node');
  if (live.length !== copies.length) return;
  live.forEach((el, i) => {
    if (el.dataset.colLone === undefined) return;
    copies[i].dataset.colLone = '';
    copies[i].style.columnCount = 'auto';
    copies[i].style.width = el.style.width;
  });
}

/** The blocks a section beside frames opens its columns with, as the page's plan has them
 *  (columnFill.ts): the engine balancing them itself tears a frame (WebKit) too early. */
export function takeColumnCuts(host: HTMLElement): void {
  const live = Array.from(livePage()?.querySelectorAll<HTMLElement>(':scope > .columns-node') ?? []), copies = host.querySelectorAll<HTMLElement>(':scope > .columns-node');
  if (live.length !== copies.length) return;
  live.forEach((el, i) => {
    if (!el.querySelector(':scope > p :is([data-wrap="left"], [data-wrap="right"])')) return;
    const spacers = Array.from(el.querySelectorAll<HTMLElement>(':scope > [data-col-spacer]'));
    const blocks = Array.from(el.children).filter((c) => !(c instanceof HTMLElement && (c.dataset.colSpacer || c.dataset.pageBreakSpacer)));
    if (blocks.length !== copies[i].children.length) return;
    for (const spacer of spacers) {
      const at = blocks.indexOf(spacer.nextElementSibling!);
      if (at > 0) (copies[i].children[at] as HTMLElement).style.breakBefore = 'column';
    }
  });
}

// The engine cuts no turned cell, so one a page cuts is level here and holds its text in a turned
// box as long as its part; `data-row-part` is the height of the parts before it, less page gaps.
function boxTurned(td: HTMLElement, live: HTMLElement): void {
  const box = td.ownerDocument.createElement('div'), align = td.style.verticalAlign;
  box.className = 'print-turned';
  box.dataset.flow = live.dataset.textFlow;
  box.style.cssText = `height:${live.style.getPropertyValue('--row-part')};margin-top:${live.dataset.rowPart}px;justify-content:${align === 'middle' ? 'center' : align === 'bottom' ? 'flex-end' : 'flex-start'}`;
  box.append(...Array.from(td.childNodes));
  td.append(box);
  td.removeAttribute('data-text-flow');
  td.style.verticalAlign = 'top';
  td.parentElement!.classList.add('print-parts');
}

/** What an exact row's cells hold beyond its height and how long a turned cell's lines run,
    measured in the live view (tableRow.ts). */
export function takeCellMeasures(host: HTMLElement): void {
  const cells = (root: HTMLElement | null) => Array.from(root?.querySelectorAll<HTMLElement>('tr:not([data-page-break-spacer], [data-col-spacer], [data-col-header]) > :is([data-fixed-height] > *, [data-text-flow])') ?? []);
  const live = cells(livePage()), copies = cells(host);
  if (live.length !== copies.length) return;
  copies.forEach((td, i) => {
    for (const name of ['--exact-over', '--row-text', '--row-part']) {
      const value = live[i].style.getPropertyValue(name);
      if (value) td.style.setProperty(name, value);
    }
    if (live[i].dataset.rowPart !== undefined) boxTurned(td, live[i]);
  });
}
