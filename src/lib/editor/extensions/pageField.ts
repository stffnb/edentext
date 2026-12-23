// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Node, type Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { ChapterStart } from '../../utils/chapterField';
import { asPageFieldFormat, pageFieldNumber } from '../../utils/pageFieldFormat';
import { pagePrint, type PagePrint } from './indexEntry';
import { FORCE_PAGE_RECALC, isSplitPane, pageOfElement, scheduleFieldRound, type VMargins } from './pageBreaks';

// Inline atom fields: current page number and total page count. In a header/footer the
// DOM text is a placeholder — HeaderFooterLayer.svelte patches each [data-page-field]
// span per page; in the body (`BodyPageNumber`/`BodyPageCount`) a node view shows the
// page it sits on. Round-trips to ODF <text:page-number>/<text:page-count> and Word's
// PAGE/NUMPAGES. `format` is the field's own number format; null counts as its section does.

function pageFieldNode(name: string, kind: 'number' | 'count') {
  return Node.create({
    name,
    group: 'inline',
    inline: true,
    atom: true,

    addAttributes() {
      return {
        format: {
          default: null,
          parseHTML: (el: HTMLElement) => asPageFieldFormat(el.getAttribute('data-num-format')),
        },
      };
    },

    parseHTML() {
      return [{ tag: `span[data-page-field="${kind}"]` }];
    },

    renderHTML({ node }) {
      return ['span', { 'data-page-field': kind, ...(node.attrs.format ? { 'data-num-format': node.attrs.format } : {}) }, '1'];
    },
  });
}

export const PageNumber = pageFieldNode('pageNumber', 'number');
export const PageCount = pageFieldNode('pageCount', 'count');

// An insert picked outside the header or footer it goes into (Insert ▸ Page Number): it
// runs once HeaderFooterLayer has opened that zone's editor, and is dropped by any other.
let zoneRequest: { zone: string; run: (editor: Editor) => void } | null = null;

export function whenZoneOpens(zone: string, run: (editor: Editor) => void): void {
  zoneRequest = { zone, run };
}

export function zoneOpened(zone: string, editor: Editor): void {
  const request = zoneRequest;
  zoneRequest = null;
  if (request?.zone === zone) request.run(editor);
}

// The label each sheet prints (its section's format and restart), as HeaderFooterLayer
// resolves it for the zones; the body's fields show the same.
let sheetLabels: string[] = [];
let sheetNumbers: number[] = [];

/** What each sheet prints as its page number, and that number itself. */
export const shownPageNumbers = (): { labels: string[]; numbers: number[] } => ({ labels: sheetLabels, numbers: sheetNumbers });

/** What a page number or count field shows on `page` of `total`: its own format, else the
 *  section's label for a number and digits for a count. */
export function pageFieldText(el: Element, page: number, total: number, labels = sheetLabels, numbers = sheetNumbers): string {
  const count = el.getAttribute('data-page-field') === 'count', format = asPageFieldFormat(el.getAttribute('data-num-format'));
  if (format) return pageFieldNumber(count ? total : numbers[page - 1] ?? page, format);
  return count ? String(total) : labels[page - 1] ?? String(page);
}

export function setPageLabels(labels: string[], numbers: number[]): void {
  const same = labels.length === sheetLabels.length && labels.every((l, i) => l === sheetLabels[i] && numbers[i] === sheetNumbers[i]);
  sheetNumbers = numbers;
  if (same) return;
  sheetLabels = labels;
  for (const batch of bodyBatches) batch.schedule();
  for (const run of labelListeners) run();
}

const labelListeners = new Set<() => void>();
/** Calls `run` when a page prints another number than before; returns the unsubscribe. */
export function onPageLabels(run: () => void): () => void {
  labelListeners.add(run);
  return () => { labelListeners.delete(run); };
}

/** What a sheet (from 1) prints as its number, for a field or index row naming that page. */
export const sheetPrint = (sheet: number): PagePrint => pagePrint(sheetLabels[sheet - 1] ?? sheet);

let chapterStarts: readonly ChapterStart[] = [];
/** The headings a chapter field in a header or footer names, by page. */
export const shownChapters = (): readonly ChapterStart[] => chapterStarts;
export function setChapterStarts(starts: readonly ChapterStart[]): void { chapterStarts = starts; }

const bodyBatches = new Set<PageFieldBatch>();
const batchOf = new WeakMap<EditorView, PageFieldBatch>();

// Every body page field of one view resolves in the shared field round, on each layout
// that differs (pm-pagecount) and whenever one is added or the labels change. Only its
// DOM changes; a changed width asks for a layout pass, not a document change.
class PageFieldBatch {
  views = new Set<BodyPageFieldView>();
  private pages = 0;

  constructor(readonly view: EditorView) {
    view.dom.addEventListener('pm-pagecount', (e) => {
      this.pages = Number((e as CustomEvent).detail?.numPages) || this.pages;
      this.schedule();
    });
  }

  schedule(): void {
    if (!this.views.size) return;
    scheduleFieldRound(this.view, this, (vm) => this.measure(vm));
  }

  // Each field's text by its document position, as this view shows it now.
  shownAt(): Map<number, string> {
    const out = new Map<number, string>();
    for (const field of this.views) {
      const pos = field.dom.isConnected ? this.view.posAtDOM(field.dom, 0) : -1;
      if (pos >= 0) out.set(pos, field.dom.textContent ?? '');
    }
    return out;
  }

  private measure(vm: VMargins) {
    // A split view's second pane lays out nothing of its own (its pages are the first
    // pane's), so each of its fields shows what the first pane's field at its position reads.
    if (isSplitPane(this.view)) {
      const main = [...bodyBatches].find((b) => b !== this && b.views.size > 0 && !isSplitPane(b.view) && b.view.state.doc === this.view.state.doc);
      if (!main) return;
      const shown = main.shownAt();
      const jobs: [BodyPageFieldView, string][] = [];
      for (const field of this.views) {
        const text = field.dom.isConnected ? shown.get(this.view.posAtDOM(field.dom, 0)) : undefined;
        if (text !== undefined) jobs.push([field, text]);
      }
      return () => { for (const [field, text] of jobs) field.show(text); };
    }
    const total = sheetLabels.length || this.pages || 1;
    const jobs: [BodyPageFieldView, string][] = [];
    for (const field of this.views) {
      if (!field.dom.isConnected) continue;
      const page = field.kind === 'count' ? 1 : pageOfElement(this.view, field.dom, vm.grid);
      jobs.push([field, pageFieldText(field.dom, page, total)]);
    }
    return (tr: Transaction) => {
      let changed = false;
      for (const [field, text] of jobs) changed = field.show(text) || changed;
      if (changed) tr.setMeta(FORCE_PAGE_RECALC, true);
      for (const pane of bodyBatches) if (pane !== this && isSplitPane(pane.view)) pane.schedule();
    };
  }
}

class BodyPageFieldView {
  dom: HTMLElement;
  private batch: PageFieldBatch;

  constructor(node: PMNode, view: EditorView, readonly kind: 'number' | 'count') {
    this.dom = document.createElement('span');
    this.dom.dataset.pageField = kind;
    this.dom.setAttribute('contenteditable', 'false');
    if (node.attrs.format) this.dom.dataset.numFormat = node.attrs.format;
    this.dom.textContent = pageFieldText(this.dom, 1, sheetLabels.length || 1, ['1'], [1]);
    let batch = batchOf.get(view);
    if (!batch) {
      batchOf.set(view, (batch = new PageFieldBatch(view)));
      bodyBatches.add(batch);
    }
    this.batch = batch;
    batch.views.add(this);
    batch.schedule();
  }

  show(text: string): boolean {
    if (this.dom.textContent === text) return false;
    this.dom.textContent = text;
    return true;
  }

  update(node: PMNode): boolean {
    return node.type.name === (this.kind === 'count' ? 'pageCount' : 'pageNumber') && (node.attrs.format ?? undefined) === this.dom.dataset.numFormat;
  }

  ignoreMutation(): boolean {
    return true;
  }

  destroy(): void {
    this.batch.views.delete(this);
  }
}

// The body's variants: the same nodes, drawn per page by the view above.
export const BodyPageNumber = PageNumber.extend({
  addNodeView: () => ({ node, view }) => new BodyPageFieldView(node, view, 'number'),
});
export const BodyPageCount = PageCount.extend({
  addNodeView: () => ({ node, view }) => new BodyPageFieldView(node, view, 'count'),
});

// The chapter heading in force on the page — the running head every manual has (in a
// header the chapter at the page's top, in a footer the last begun on it, as
// LibreOffice resolves its <text:chapter>); `text` is the file's cached name.
export const ChapterField = Node.create({
  name: 'chapterField',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      level: {
        default: 1,
        parseHTML: (el: HTMLElement) => Number(el.getAttribute('data-level')) || 1,
      },
      text: {
        default: '',
        parseHTML: (el: HTMLElement) => el.textContent ?? '',
      },
      // What the field shows of its heading (ODF text:display); null is the name.
      display: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-display'),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-page-field="chapter"]' }];
  },

  renderHTML({ node }) {
    return ['span', { 'data-page-field': 'chapter', 'data-level': String(node.attrs.level),
      ...(node.attrs.display ? { 'data-display': node.attrs.display } : {}) }, node.attrs.text || ' '];
  },
});
