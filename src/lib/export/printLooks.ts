// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The vector PDF's page is static HTML, which no decoration reaches: the inline decorations
// that draw a run's look on the page are written into its document as marks first.
import { Mark } from '@tiptap/core';
import { Fragment, type Mark as PMMark, type Node as PMNode } from '@tiptap/pm/model';
import { runBoxes } from '../editor/extensions/runBox';

type Attrs = Record<string, string>;
/** An inline decoration: a `nodeName` among its attributes gives it a span of its own. */
export type Look = { from: number; to: number; attrs: Attrs };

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

/** The document with each look as marks on its text and inline nodes. */
export function withLooks(doc: PMNode, looks: Look[]): PMNode {
  if (!looks.length) return doc;
  const type = doc.type.schema.marks.printLook;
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
        kids.push(marked(child.cut(a - at, b - at), own.filter((l) => l.from <= a && l.to >= b)));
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

/** Every look the page draws on the text of `doc`. */
export function pageLooks(doc: PMNode): Look[] {
  return runBoxes(doc);
}
