// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Selection, SelectionRange, TextSelection, type SelectionBookmark } from '@tiptap/pm/state';
import type { Node as PmNode, ResolvedPos } from '@tiptap/pm/model';
import type { Mappable } from '@tiptap/pm/transform';

// Several separate stretches of text selected at once (Find & Replace's Select All): every
// command that walks `selection.ranges` (marks, paragraph attributes) acts on each. The DOM
// selection is hidden; the ranges are painted as the `search-selected` highlight.
export class MultiRangeSelection extends Selection {
  constructor(ranges: SelectionRange[]) {
    super(ranges[0].$from, ranges[ranges.length - 1].$to, ranges);
  }

  map(doc: PmNode, mapping: Mappable): Selection {
    const ranges = this.ranges
      .map((r) => [mapping.map(r.$from.pos, 1), mapping.map(r.$to.pos, -1)])
      .filter(([a, b]) => b > a)
      .map(([a, b]) => new SelectionRange(doc.resolve(a), doc.resolve(b)));
    if (ranges.length > 1) return new MultiRangeSelection(ranges);
    if (ranges.length === 1) return TextSelection.create(doc, ranges[0].$from.pos, ranges[0].$to.pos);
    return TextSelection.near(doc.resolve(Math.min(mapping.map(this.from), doc.content.size)));
  }

  eq(other: Selection): boolean {
    return other instanceof MultiRangeSelection && other.ranges.length === this.ranges.length &&
      other.ranges.every((r, i) => r.$from.pos === this.ranges[i].$from.pos && r.$to.pos === this.ranges[i].$to.pos);
  }

  toJSON(): { type: string; ranges: [number, number][] } {
    return { type: 'multiRange', ranges: this.ranges.map((r) => [r.$from.pos, r.$to.pos]) };
  }

  static fromJSON(doc: PmNode, json: { ranges: [number, number][] }): Selection {
    return MultiRangeSelection.of(doc, json.ranges) ?? TextSelection.near(doc.resolve(0));
  }

  getBookmark(): SelectionBookmark {
    return new MultiRangeBookmark(this.ranges.map((r) => [r.$from.pos, r.$to.pos]));
  }

  // The stretches as a selection: one becomes a plain text selection, none is null.
  static of(doc: PmNode, spans: readonly (readonly [number, number])[]): Selection | null {
    const res = (p: number): ResolvedPos => doc.resolve(Math.max(0, Math.min(p, doc.content.size)));
    const ranges = spans.filter(([a, b]) => b > a).map(([a, b]) => new SelectionRange(res(a), res(b)));
    if (!ranges.length) return null;
    return ranges.length === 1 ? TextSelection.create(doc, ranges[0].$from.pos, ranges[0].$to.pos) : new MultiRangeSelection(ranges);
  }
}

MultiRangeSelection.prototype.visible = false;

class MultiRangeBookmark implements SelectionBookmark {
  constructor(readonly spans: [number, number][]) {}
  map(mapping: Mappable): SelectionBookmark {
    return new MultiRangeBookmark(this.spans.map(([a, b]) => [mapping.map(a, 1), mapping.map(b, -1)]));
  }
  resolve(doc: PmNode): Selection {
    return MultiRangeSelection.of(doc, this.spans) ?? TextSelection.near(doc.resolve(0));
  }
}

// A module loaded again (hot reload, a test resetting modules) finds the ID taken.
try { Selection.jsonID('multiRange', MultiRangeSelection); } catch { /* registered by an earlier copy */ }
