// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The outer-edge drag math (tableColumnResize.ts): Word semantics — only the adjacent
// column gives up width, every other gridline stays put, and the edge stops at the
// text margin / the column minimum.
import { describe, it, expect } from 'vitest';
import { generateHTML, getSchema } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { ResizableTableRow } from '../../src/lib/editor/extensions/tableRow';
import { scaleTable } from '../../src/lib/editor/extensions/tableScale';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { Table, TableRow, TableCell, TableHeader } from '@tiptap/extension-table';
import { edgeResize, TableColumnResize } from '../../src/lib/editor/extensions/tableColumnResize';
import { placeTable } from '../../src/lib/editor/extensions/tableDistribute';

type Result = { marginLeftPx: number; marginRightPx: number; percents: number[] };

// A 3-column table at 300/200/100 px.
const PERCENTS = [50, 100 / 3, 100 / 6];

// Resulting column widths in px: the table width changes by whatever the margins gave up.
const cols = (r: Result, tableWidth: number, ml = 0, mr = 0): number[] => {
  const width = tableWidth - (r.marginLeftPx - ml) - (r.marginRightPx - mr);
  return r.percents.map((p) => (p / 100) * width);
};

describe('edgeResize', () => {
  it('left edge: only column 1 shrinks, the others keep their width', () => {
    const r = edgeResize(PERCENTS, 600, 0, 0, 'left', 100);
    expect(r.marginLeftPx).toBe(100);
    expect(r.marginRightPx).toBe(0);
    const [a, b, c] = cols(r, 600);
    expect(a).toBeCloseTo(200);
    expect(b).toBeCloseTo(200);
    expect(c).toBeCloseTo(100);
  });

  it('right edge: only the last column grows, reclaiming its own margin', () => {
    const r = edgeResize(PERCENTS, 450, 0, 150, 'right', 100);
    expect(r.marginRightPx).toBe(50);
    const [a, b, c] = cols(r, 450, 0, 150);
    expect(a).toBeCloseTo(225);
    expect(b).toBeCloseTo(150);
    expect(c).toBeCloseTo(175);
  });

  it('stops at the text margin and never goes negative', () => {
    const r = edgeResize(PERCENTS, 600, 0, 0, 'right', 100); // no right margin to reclaim
    expect(r.marginRightPx).toBe(0);
    expect(r.percents).toEqual(PERCENTS);
  });

  it('keeps the adjacent column above the minimum width', () => {
    const r = edgeResize(PERCENTS, 600, 0, 0, 'left', 500); // column 1 is only 300px
    expect(r.marginLeftPx).toBe(270); // 300 - CELL_MIN_PX
    expect(cols(r, 600)[0]).toBeCloseTo(30);
  });
});

// The static HTML path (generateHTML) feeds the PDF export, which has no node view.
describe('table margins in rendered HTML', () => {
  const exts = [Document, Paragraph, Text, Table, TableRow, TableCell, TableHeader, TableColumnResize];
  const table = (attrs: Record<string, number>) => ({
    type: 'doc',
    content: [{ type: 'table', attrs, content: [
      { type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph' }] }] },
    ] }],
  });

  it('renders the margins and the matching width', () => {
    const html = generateHTML(table({ marginLeft: 2, marginRight: 3 }), exts);
    expect(html).toContain('margin-left: 2cm');
    expect(html).toContain('margin-right: 3cm');
    // jsdom's CSS parser normalizes absolute lengths in `width` to px (browsers don't).
    const [, value, unit] = html.match(/width: calc\(100% - ([\d.]+)(cm|px)\)/) ?? [];
    expect(unit).toBeTruthy();
    expect(unit === 'px' ? Number(value) / (96 / 2.54) : Number(value)).toBeCloseTo(5, 3);
  });

  it('leaves a full-width table unstyled', () => {
    expect(generateHTML(table({ marginLeft: 0, marginRight: 0 }), exts)).not.toContain('margin-left');
  });
});

// The table geometry commands (tableDistribute.ts) place a table by sharing out the space
// beside it: the width stays, a left table keeps its indent where it fits.
describe('placeTable', () => {
  it.each([
    ['left', 9, 2, { marginLeft: 2, marginRight: 7 }],
    ['left', 1, 2, { marginLeft: 1, marginRight: 0 }],
    ['left', 9, -0.19, { marginLeft: -0.19, marginRight: 9.19 }],
    ['center', 9, 2, { marginLeft: 4.5, marginRight: 4.5 }],
    ['right', 9, 2, { marginLeft: 9, marginRight: 0 }],
  ] as const)('%s with %scm free, indent %s', (align, free, ml, want) => {
    expect(placeTable(free, align, ml)).toEqual(want);
  });
});

// The corner handle's scale (tableScale.ts): the width moves the margin across from the
// handle, within the text column; only rows with a set height scale down the page.
describe('scaleTable', () => {
  const schema = getSchema([Document, Paragraph, Text, Table, ResizableTableRow, TableCell, TableHeader, TableColumnResize]);
  const cell = { type: 'tableCell', content: [{ type: 'paragraph' }] };
  const doc = (attrs: Record<string, unknown>) => schema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', attrs, content: [
    { type: 'tableRow', attrs: { rowHeight: 40 }, content: [cell] },
    { type: 'tableRow', content: [cell] },
  ] }] });
  const scaled = (attrs: Record<string, unknown>, width: number, fx: number, fy: number, rtl = false) => {
    const state = EditorState.create({ doc: doc(attrs) });
    const out = scaleTable(state.tr, 0, width, fx, fy, rtl).doc.firstChild!;
    return { ml: out.attrs.marginLeft, mr: out.attrs.marginRight, rows: [out.child(0).attrs.rowHeight, out.child(1).attrs.rowHeight] };
  };

  it.each([
    ['shrinks from the right', { marginLeft: 1, marginRight: 0 }, 10, 0.5, false, { ml: 1, mr: 5 }],
    ['grows no further than the text column', { marginLeft: 1, marginRight: 2 }, 10, 2, false, { ml: 1, mr: 0 }],
    ['right to left keeps the right edge', { marginLeft: 0, marginRight: 1 }, 10, 0.5, true, { ml: 5, mr: 1 }],
    ['centred grows both ways', { marginLeft: 2, marginRight: 2, align: 'center' }, 10, 1.2, false, { ml: 1, mr: 1 }],
  ] as const)('%s', (_name, attrs, width, fx, rtl, want) => {
    const r = scaled(attrs, width, fx, 1, rtl);
    expect({ ml: r.ml, mr: r.mr }).toEqual(want);
  });

  it('scales set row heights and leaves automatic ones automatic', () => {
    expect(scaled({ marginLeft: 0, marginRight: 0 }, 10, 1, 1.5).rows).toEqual([60, null]);
  });
});
