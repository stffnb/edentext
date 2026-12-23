// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Table styles: region resolution (precedence, banding, shared grid lines) and the
// command that materializes them into cell attrs, incl. re-banding after a row insert.
import { describe, it, expect } from 'vitest';
import { Editor, Extension, type AnyExtension } from '@tiptap/core';
import { history, undo } from '@tiptap/pm/history';
import type { Plugin } from '@tiptap/pm/state';
import { prosemirrorToYXmlFragment, ySyncPlugin } from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import { addRowAfter } from '@tiptap/pm/tables';
import { insertLines } from '../../src/lib/editor/extensions/tableInsert';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import Bold from '@tiptap/extension-bold';
import { Table, TableHeader, TableCell } from '@tiptap/extension-table';
import { ResizableTableRow } from '../../src/lib/editor/extensions/tableRow';
import { TableCellBackground } from '../../src/lib/editor/extensions/tableCellBackground';
import { TableCellBorders } from '../../src/lib/editor/extensions/tableCellBorders';
import { TableReorder } from '../../src/lib/editor/extensions/tableReorder';
import { TableSort } from '../../src/lib/editor/extensions/tableSort';
import { TableStyle } from '../../src/lib/editor/extensions/tableStyle';
import { HEADER_SHADE, TableHeaderRow, isHeaderStyled } from '../../src/lib/editor/extensions/tableHeaderRow';
import {
  DEFAULT_TABLE_LOOK, TABLE_REGIONS, builtinTableStyles, parseTableLook, previewCellCss,
  previewTextCss, resolveTableCell, styleLook, tableLookAttr,
  type TableLook, type TableRegion, type TableStyle as TableStyleDef,
} from '../../src/lib/styles/tableStyles';

import { roundTrips } from '../docxFixture';

type N = any;

const RULE = '1pt solid #000000';

const banded: TableStyleDef = {
  name: 'Test Bands',
  border: null,
  innerBorder: 'none',
  regions: {
    headerRow: { fill: '#EEEEEE', text: { bold: true }, borders: { bottom: RULE } },
    bandedRow: { fill: '#FAFAFA' },
    firstColumn: { text: { italic: true } },
  },
};
const styles = { [banded.name]: banded };

const ALL_ON: TableLook = {
  headerRow: true, lastRow: true, firstColumn: true,
  lastColumn: true, bandedRow: true, bandedColumn: true,
};

const at = (style: TableStyleDef, row: number, col: number, rows = 4, cols = 2, look = ALL_ON) =>
  resolveTableCell(style, { row, col, rows, cols }, look);

describe('resolveTableCell', () => {
  it('layers overlapping regions in Word precedence order', () => {
    const corner = at(banded, 0, 0);
    expect(corner.regions).toEqual(['firstColumn', 'headerRow']);
    // Both contribute: the header's bold and the first column's italic.
    expect(corner.text).toEqual({ italic: true, bold: true });
    expect(corner.fill).toBe('#EEEEEE');
  });

  it('starts the stripes at the first body row, past a header row', () => {
    expect(at(banded, 1, 1).fill).toBe('#FAFAFA'); // first body row
    expect(at(banded, 2, 1).fill).toBe(null);
    expect(at(banded, 3, 1).fill).toBe('#FAFAFA');

    // Without a header region the body starts at row 0, and so do the stripes.
    const noHeader: TableStyleDef = { ...banded, regions: { bandedRow: { fill: '#FAFAFA' } } };
    expect(at(noHeader, 0, 0).fill).toBe('#FAFAFA');
    expect(at(noHeader, 1, 0).fill).toBe(null);
  });

  it('gives both cells of a grid line the same border', () => {
    // The rule under the header row, seen from above and from below.
    expect(at(banded, 0, 0).borders.borderBottom).toBe(RULE);
    expect(at(banded, 1, 0).borders.borderTop).toBe(RULE);
    // Outer edges take `border`, inner lines `innerBorder`.
    expect(at(banded, 0, 0).borders.borderTop).toBe(null);
    expect(at(banded, 0, 0).borders.borderRight).toBe('none');
    expect(at(banded, 0, 1).borders.borderLeft).toBe('none');
    expect(at(banded, 0, 1).borders.borderRight).toBe(null);
  });
});

const cell = (text: string): N => ({
  type: 'tableCell',
  attrs: { colspan: 1, rowspan: 1, colwidth: null },
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});
const row = (...cells: N[]): N => ({ type: 'tableRow', content: cells });

function makeEditor(rows = 3, registry: Record<string, TableStyleDef> = styles, extra: AnyExtension[] = []) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const content = Array.from({ length: rows }, (_, r) => row(cell(`a${r}`), cell(`b${r}`)));
  return new Editor({
    element: el,
    extensions: [
      Document, Paragraph, Text, Bold,
      Table.configure({ resizable: false }), ResizableTableRow, TableHeader, TableCell,
      TableCellBackground, TableCellBorders, TableHeaderRow,
      TableStyle.configure({ styles: () => registry }), TableSort, TableReorder, ...extra,
    ],
    content: { type: 'doc', content: [{ type: 'table', content }] },
  });
}

const table = (editor: Editor): N => editor.getJSON().content![0];
const fills = (editor: Editor): (string | null)[] =>
  table(editor).content.map((r: N) => r.content[0].attrs.backgroundColor ?? null);

describe('table style options (Word\'s tblLook)', () => {
  it('only paints a region the table opts into', () => {
    const off: TableLook = { ...ALL_ON, headerRow: false };
    expect(at(banded, 0, 1).fill).toBe('#EEEEEE');
    // The header's own fill is gone; row 0 is the body's first stripe now.
    expect(at(banded, 0, 1, 4, 2, off).fill).toBe('#FAFAFA');
    // The header's rule goes with it, from both sides of that grid line.
    expect(at(banded, 0, 0, 4, 2, off).borders.borderBottom).toBe('none');
    expect(at(banded, 1, 0, 4, 2, off).borders.borderTop).toBe('none');
  });

  it('shifts the banding when the header row is switched off', () => {
    const off: TableLook = { ...ALL_ON, headerRow: false };
    // Header on: row 0 is the header, so the first stripe is row 1.
    expect([0, 1, 2, 3].map(r => at(banded, r, 1).fill)).toEqual([
      '#EEEEEE', '#FAFAFA', null, '#FAFAFA',
    ]);
    // Header off: the body starts at row 0, so the stripes move up one row.
    expect([0, 1, 2, 3].map(r => at(banded, r, 1, 4, 2, off).fill)).toEqual([
      '#FAFAFA', null, '#FAFAFA', null,
    ]);
  });

  it('drops the banding entirely when switched off', () => {
    const off: TableLook = { ...ALL_ON, bandedRow: false };
    expect([1, 2, 3].map(r => at(banded, r, 1, 4, 2, off).fill)).toEqual([null, null, null]);
    // The header still counts for the (now unused) body offset, and still paints.
    expect(at(banded, 0, 1, 4, 2, off).fill).toBe('#EEEEEE');
  });

  it('round-trips the look attr, defaulting to Word\'s', () => {
    expect(parseTableLook(null)).toEqual(DEFAULT_TABLE_LOOK);
    expect(parseTableLook('')).toEqual({
      headerRow: false, lastRow: false, firstColumn: false,
      lastColumn: false, bandedRow: false, bandedColumn: false,
    });
    const look = parseTableLook('headerRow bandedRow');
    expect(look.headerRow && look.bandedRow).toBe(true);
    expect(look.firstColumn || look.lastRow).toBe(false);
    expect(parseTableLook(tableLookAttr(ALL_ON))).toEqual(ALL_ON);
  });
});

describe('built-in styles', () => {
  it('has families that shade the emphasis areas, not only embolden them', () => {
    const sheet = builtinTableStyles();
    const shaded = Object.values(sheet).filter(
      st => ['firstColumn', 'lastColumn', 'lastRow'].every(r => st.regions[r as TableRegion]?.fill),
    );
    // The colourful families (box lists + the two accent tables) fill those areas, so
    // switching one on is as visible as the header row.
    expect(shaded.map(st => st.name)).toContain('Box List Blue');
    expect(shaded.length).toBeGreaterThanOrEqual(6);
    // …and the plain/rule-based ones deliberately stay text-only.
    expect(sheet['Academic'].regions.firstColumn?.fill).toBeUndefined();
    expect(sheet['Academic'].regions.firstColumn?.text?.bold).toBe(true);
  });

  it('renders no two built-ins identically', () => {
    // Each style is previewed the way it is applied: its own options over the default.
    // Giving every style all six areas once made the two list styles indistinguishable.
    const signature = (style: TableStyleDef) => {
      const look = styleLook(style, DEFAULT_TABLE_LOOK);
      const cells: string[] = [];
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 4; c++) {
          cells.push(previewCellCss(style, r, c, 5, 4, look) + previewTextCss(style, r, c, 5, 4, look));
        }
      }
      return cells.join('|');
    };
    const seen = new Map<string, string>();
    for (const style of Object.values(builtinTableStyles())) {
      const sig = signature(style);
      expect(seen.get(sig), `${style.name} looks exactly like ${seen.get(sig)}`).toBeUndefined();
      seen.set(sig, style.name);
    }
  });

  it('gives every built-in all six areas, so no toggle is a no-op', () => {
    for (const style of Object.values(builtinTableStyles())) {
      for (const region of TABLE_REGIONS) {
        expect(style.regions[region], `${style.name} / ${region}`).toBeDefined();
      }
    }
  });
});

describe('preview tiles', () => {
  it('shows a bold-only region, which the fills alone cannot', () => {
    const bar = (r: number, c: number, look = ALL_ON) =>
      previewTextCss(banded, r, c, 4, 2, look);
    // The first column is emphasis-only: no fill, so the tile can only show it via
    // the text line's weight.
    const fill = (r: number, c: number) => /^background: [^;]*/.exec(previewCellCss(banded, r, c, 4, 2, ALL_ON))![0];
    expect(fill(1, 0)).toBe(fill(1, 1)); // identical cell background
    // The fixture's first column is italic-only, the header bold — both must show.
    expect(bar(1, 0)).toContain('skewX'); // first column: italic
    expect(bar(1, 1)).toContain('none');  // body: upright
    expect(bar(0, 1)).toContain('height: 2px'); // header row: bold
    expect(bar(1, 1)).toContain('height: 1px');

    // Switching the area off levels them out again.
    const off: TableLook = { ...ALL_ON, firstColumn: false };
    expect(bar(1, 0, off)).toBe(bar(1, 1, off));
  });
});

describe('header toggles and style options are one state', () => {
  it('drives the look on a styled table, the shading otherwise', () => {
    const editor = makeEditor(3);
    editor.commands.focus('start');

    // No style: the toolbar toggle paints the header fill, as before.
    editor.commands.toggleHeaderRowStyle();
    expect(isHeaderStyled(editor.state, 'row')).toBe(true);
    expect(table(editor).content[0].content[0].attrs.backgroundColor).toBe(HEADER_SHADE);
    editor.commands.toggleHeaderRowStyle();
    expect(isHeaderStyled(editor.state, 'row')).toBe(false);

    // With a style the same button flips the Table Style Option instead — so the
    // toolbar button and the gallery checkbox can never disagree.
    editor.commands.setTableStyle('Test Bands');
    expect(isHeaderStyled(editor.state, 'row')).toBe(true);
    editor.commands.toggleHeaderRowStyle();
    expect(parseTableLook(table(editor).attrs.tableLook).headerRow).toBe(false);
    expect(isHeaderStyled(editor.state, 'row')).toBe(false);
    expect(table(editor).content[0].content[0].attrs.backgroundColor).toBe('#FAFAFA');

    // And the other way round: setting the option updates the button's state.
    editor.commands.setTableLook('headerRow', true);
    expect(isHeaderStyled(editor.state, 'row')).toBe(true);
    editor.destroy();
  });

  it('maps the header-column button onto the first-column option', () => {
    const editor = makeEditor(3);
    editor.commands.focus('start');
    editor.commands.setTableStyle('Test Bands');
    expect(isHeaderStyled(editor.state, 'column')).toBe(true);
    editor.commands.toggleHeaderColumnStyle();
    expect(parseTableLook(table(editor).attrs.tableLook).firstColumn).toBe(false);
    expect(isHeaderStyled(editor.state, 'column')).toBe(false);
    editor.destroy();
  });
});

describe('setTableStyle', () => {
  it('materializes fill, borders and regions, and is idempotent', () => {
    const editor = makeEditor();
    editor.commands.focus('start');
    editor.commands.setTableStyle('Test Bands');

    const t = table(editor);
    expect(t.attrs.tableStyle).toBe('Test Bands');
    expect(t.content[0].content[0].attrs.backgroundColor).toBe('#EEEEEE');
    expect(t.content[0].content[0].attrs.region).toBe('firstColumn headerRow');
    expect(t.content[0].content[1].attrs.region).toBe('headerRow');
    expect(t.content[0].content[0].attrs.borderBottom).toBe(RULE);
    expect(t.content[1].content[0].attrs.borderTop).toBe(RULE);
    expect(fills(editor)).toEqual(['#EEEEEE', '#FAFAFA', null]);

    // Applying again changes nothing — the re-band plugin depends on this.
    const before = JSON.stringify(editor.getJSON());
    editor.commands.setTableStyle('Test Bands');
    expect(JSON.stringify(editor.getJSON())).toBe(before);
    editor.destroy();
  });

  it('re-bands when a row is inserted', () => {
    const editor = makeEditor();
    editor.commands.focus('start');
    editor.commands.setTableStyle('Test Bands');
    expect(fills(editor)).toEqual(['#EEEEEE', '#FAFAFA', null]);

    // Cursor is in the header row; a row added after it shifts every stripe below.
    editor.commands.addRowAfter();
    expect(fills(editor)).toEqual(['#EEEEEE', '#FAFAFA', null, '#FAFAFA']);
    editor.destroy();
  });

  it('clears the style-owned attrs again', () => {
    const editor = makeEditor();
    editor.commands.focus('start');
    editor.commands.setTableStyle('Test Bands');
    editor.commands.setTableStyle(null);

    const t = table(editor);
    expect(t.attrs.tableStyle).toBe(null);
    for (const r of t.content) {
      for (const c of r.content) {
        expect(c.attrs.backgroundColor).toBe(null);
        expect(c.attrs.region).toBe(null);
        expect(c.attrs.borderTop).toBe(null);
      }
    }
    editor.destroy();
  });

  it('re-derives the regions of an imported table from the name alone', () => {
    // An imported file carries the style name and the baked fill, but no region attrs
    // (ODF/DOCX have no such concept) — refreshTableStyles restores them on load.
    const el = document.createElement('div');
    document.body.appendChild(el);
    const editor = new Editor({
      element: el,
      extensions: [
        Document, Paragraph, Text, Bold,
        Table.configure({ resizable: false }), ResizableTableRow, TableHeader, TableCell,
        TableCellBackground, TableCellBorders,
        TableStyle.configure({ styles: () => styles }),
      ],
      content: {
        type: 'doc',
        content: [{
          type: 'table',
          attrs: { tableStyle: 'Test Bands' },
          content: [row(cell('H'), cell('H2')), row(cell('a'), cell('b'))],
        }],
      },
    });
    expect(table(editor).content[0].content[0].attrs.region).toBe(null);

    editor.commands.refreshTableStyles();
    expect(table(editor).content[0].content[0].attrs.region).toBe('firstColumn headerRow');
    expect(table(editor).content[0].content[0].attrs.backgroundColor).toBe('#EEEEEE');
    editor.destroy();
  });

  it('places a merged cell by its top-left grid position', () => {
    const editor = makeEditor();
    editor.commands.focus('start');
    // Merge the two cells of the second row, then style: the merged cell is row 1.
    const cells: number[] = [];
    editor.state.doc.descendants((n, pos) => { if (n.type.name === 'tableCell') cells.push(pos); });
    editor.commands.setCellSelection({ anchorCell: cells[2], headCell: cells[3] });
    editor.commands.mergeCells();
    editor.commands.setTableStyle('Test Bands');
    const t = table(editor);
    expect(t.content[1].content.length).toBe(1);
    expect(t.content[1].content[0].attrs.colspan).toBe(2);
    expect(t.content[1].content[0].attrs.region).toBe('bandedRow firstColumn');
    // Its bottom is the boundary to the banded row below, its right the table edge.
    expect(t.content[1].content[0].attrs.borderRight).toBe(null);
    editor.destroy();
  });

  it('repaints when an option is toggled', () => {
    const editor = makeEditor(4);
    editor.commands.focus('start');
    editor.commands.setTableStyle('Test Bands');
    expect(fills(editor)).toEqual(['#EEEEEE', '#FAFAFA', null, '#FAFAFA']);

    // Header row off: it loses its fill and the stripes move up a row.
    editor.commands.setTableLook('headerRow', false);
    expect(fills(editor)).toEqual(['#FAFAFA', null, '#FAFAFA', null]);
    expect(table(editor).content[0].content[0].attrs.region).toBe('bandedRow firstColumn');

    // And back again.
    editor.commands.setTableLook('headerRow', true);
    expect(fills(editor)).toEqual(['#EEEEEE', '#FAFAFA', null, '#FAFAFA']);
    editor.destroy();
  });

  it('ignores an unknown style name', () => {
    const editor = makeEditor();
    editor.commands.focus('start');
    expect(editor.commands.setTableStyle('Nope')).toBe(false);
    expect(table(editor).attrs.tableStyle).toBe(null);
    editor.destroy();
  });
});

describe("a cell's own formatting", () => {
  const own = { backgroundColor: '#FFD700', borderBottom: '3pt solid #C00000', verticalAlign: null };
  const paintOf = (doc: N) => doc.content.find((n: N) => n.type === 'table').content.map((r: N) => r.content.map((c: N) => ['backgroundColor', 'borderTop', 'borderBottom', 'borderLeft', 'borderRight', 'region']
    .map((k) => String(c.attrs[k] ?? (/^border/.test(k) ? 'none' : '')).toLowerCase())));
  const styled = (name: string, registry = styles) => {
    const editor = makeEditor(4, registry);
    editor.commands.focus('start');
    editor.commands.setTableStyle(name);
    let cell = 0;
    const tr = editor.state.tr;
    editor.state.doc.descendants((n, pos) => {
      if (n.type.name === 'tableCell' && [0, 5].includes(cell++)) tr.setNodeMarkup(pos, undefined, { ...n.attrs, ...own });
    });
    editor.view.dispatch(tr);
    return editor;
  };

  it.each(Object.keys(builtinTableStyles()))('survives saving and opening under %s', async (name) => {
    const registry = builtinTableStyles();
    const editor = styled(name, registry);
    const doc = editor.getJSON() as N;
    for (const file of await roundTrips(doc)) {
      const opened = makeEditor(1, registry);
      opened.commands.setContent(file);
      const loaded = opened.getJSON() as N;
      opened.commands.refreshTableStyles();
      expect(paintOf(opened.getJSON())).toEqual(paintOf(loaded));
      expect(paintOf(loaded)).toEqual(paintOf(doc));
      opened.destroy();
    }
    editor.destroy();
  });

  it('survives opening under a style of the registry alone, whose areas the file does not name', () => {
    const editor = styled('Test Bands');
    const doc = JSON.parse(JSON.stringify(editor.getJSON()).replace(/"region":"[^"]*"/g, '"region":null'));
    editor.commands.setContent(doc);
    editor.commands.refreshTableStyles();
    expect(fills(editor)).toEqual(['#FFD700', '#FAFAFA', null, '#FAFAFA']);
    expect(table(editor).content[0].content[0].attrs.region).toBe('firstColumn headerRow');
    editor.destroy();
  });

  // The table as the style alone paints it at its present size, `own` cells (by text) apart.
  const KEYS = ['backgroundColor', 'borderTop', 'borderRight', 'borderBottom', 'borderLeft'];
  const expectPainted = (editor: Editor, style: TableStyleDef, own: Record<string, Record<string, unknown>>, label: string) => {
    const t = table(editor);
    const rows = t.content.length, cols = t.content[0].content.length;
    t.content.forEach((r: N, i: number) => r.content.forEach((c: N, j: number) => {
      const paint = resolveTableCell(style, { row: i, col: j, rows, cols }, parseTableLook(t.attrs.tableLook));
      const text = c.content[0].content?.[0].text ?? '';
      const wanted = { backgroundColor: paint.fill, ...paint.borders, ...own[text] } as Record<string, unknown>;
      const pick = (from: Record<string, unknown>) => KEYS.map((k) => `${k} ${String(from[k] ?? null).toLowerCase()}`);
      expect(pick(c.attrs), `${label}: cell ${i},${j} "${text}"`).toEqual(pick(wanted));
    }));
  };
  const caretIn = (editor: Editor, text: string) => {
    let at = 0;
    editor.state.doc.descendants((n, pos) => { if (n.text === text) at = pos; });
    editor.commands.setTextSelection(at);
  };
  const STRUCTURE: [string, string, (e: Editor) => unknown][] = [
    ['row above', 'a1', (e) => e.commands.addRowBefore()],
    ['row below', 'b3', (e) => e.commands.addRowAfter()],
    ['column before', 'a2', (e) => e.commands.addColumnBefore()],
    ['column after', 'b2', (e) => e.commands.addColumnAfter()],
    ['row deleted', 'a1', (e) => e.commands.deleteRow()],
    ['last row deleted', 'a3', (e) => e.commands.deleteRow()],
    ['column deleted', 'a3', (e) => e.commands.deleteColumn()],
  ];

  it.each(Object.keys(builtinTableStyles()))('survives inserted and deleted rows and columns under %s', async (name) => {
    const registry = builtinTableStyles();
    const drawn = styled(name, registry);
    // By hand too: a fill taken away, where the style had one.
    const cleared = !!table(drawn).content[0].content[1].attrs.backgroundColor;
    const tr = drawn.state.tr;
    drawn.state.doc.descendants((n, pos) => {
      if (n.type.name === 'tableCell' && n.textContent === 'b0') tr.setNodeMarkup(pos, undefined, { ...n.attrs, backgroundColor: null });
    });
    drawn.view.dispatch(tr);
    const { backgroundColor, borderBottom } = own;
    const kept = {
      a0: { backgroundColor, borderBottom }, b2: { backgroundColor, borderBottom },
      ...(cleared ? { b0: { backgroundColor: null } } : {}),
    };
    const doc = drawn.getJSON();
    drawn.destroy();
    for (const [i, start] of [doc, ...await roundTrips(doc)].entries()) {
      for (const [label, cellText, edit] of STRUCTURE) {
        const editor = makeEditor(1, registry);
        editor.commands.setContent(start as N);
        editor.commands.refreshTableStyles();
        caretIn(editor, cellText);
        edit(editor);
        expectPainted(editor, registry[name], kept, `${['editor', 'DOCX', 'ODT'][i]}, ${label}`);
        editor.destroy();
      }
    }
  });

  const plugin = (name: string, make: () => Plugin) => Extension.create({ name, addProseMirrorPlugins: () => [make()] });
  const shade = (editor: Editor, text: string, backgroundColor: string | null) => {
    caretIn(editor, text);
    const { $from } = editor.state.selection;
    editor.view.dispatch(editor.state.tr.setNodeMarkup($from.before(-1), undefined, { ...$from.node(-1).attrs, backgroundColor }));
  };

  it('goes with a moved row and into a row inserted from it, in one undo step', () => {
    const editor = makeEditor(4, styles, [plugin('undo', () => history({ newGroupDelay: 0 }))]);
    editor.commands.focus('start');
    editor.commands.setTableStyle('Test Bands');
    shade(editor, 'a1', '#FFD700');
    // The colour of a stripe on a cell the style leaves blank is the cell's own as well.
    shade(editor, 'b2', '#FAFAFA');
    for (const [edit, left, right] of [
      [() => editor.commands.moveRow(1), ['#EEEEEE', '#FAFAFA', '#FFD700', '#FAFAFA'], ['#EEEEEE', '#FAFAFA', null, '#FAFAFA']],
      [() => editor.commands.command(insertLines(addRowAfter, 'row', 'after')), ['#EEEEEE', '#FFD700', '#FFD700', '#FAFAFA', null], ['#EEEEEE', '#FAFAFA', null, '#FAFAFA', null]],
    ] as [() => void, (string | null)[], (string | null)[]][]) {
      caretIn(editor, 'a1');
      const before = JSON.stringify(editor.getJSON());
      edit();
      expect(fills(editor)).toEqual(left);
      expect(table(editor).content.map((r: N) => r.content[1].attrs.backgroundColor)).toEqual(right);
      undo(editor.state, editor.view.dispatch);
      expect(JSON.stringify(editor.getJSON())).toBe(before);
    }
    editor.destroy();
  });

  it('is judged alike by everyone in a shared session', () => {
    const docs = [new Y.Doc(), new Y.Doc()];
    const updates = [0, 0];
    const start = makeEditor(5);
    start.commands.focus('start');
    start.commands.setTableStyle('Test Bands');
    prosemirrorToYXmlFragment(start.state.doc, docs[0].getXmlFragment('body'));
    Y.applyUpdate(docs[1], Y.encodeStateAsUpdate(docs[0]));
    docs.forEach((doc, i) => doc.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin === 'peer') return;
      updates[i]++;
      Y.applyUpdate(docs[1 - i], u, 'peer');
    }));
    const [a, b] = docs.map((doc) => makeEditor(1, styles, [plugin('sync', () => ySyncPlugin(doc.getXmlFragment('body')))]));
    for (const e of [a, b]) e.view.dispatch(e.state.tr.setMeta('ready', true));
    expect(fills(b)).toEqual(['#EEEEEE', '#FAFAFA', null, '#FAFAFA', null]);
    shade(a, 'a2', '#FFD700');
    shade(a, 'a3', null);
    updates.fill(0);
    caretIn(a, 'a0');
    a.commands.addRowAfter();
    expect(fills(a)).toEqual(['#EEEEEE', '#FAFAFA', null, '#FFD700', null, '#FAFAFA']);
    expect(b.getJSON()).toEqual(a.getJSON());
    expect(updates[1]).toBe(0);
    for (const e of [a, b, start]) e.destroy();
  });

  it('survives another table coming and going, and a style edit elsewhere', () => {
    const registry: Record<string, TableStyleDef> = { ...styles, Other: { ...banded, name: 'Other' } };
    const editor = styled('Test Bands', registry);
    const before = JSON.stringify(table(editor));
    editor.commands.insertContentAt(editor.state.doc.content.size, { type: 'table', attrs: { tableStyle: 'Other' }, content: [row(cell('x'))] });
    editor.commands.refreshTableStyles();
    registry.Other = { ...registry.Other, regions: { headerRow: { fill: '#123456' } } };
    editor.commands.refreshTableStyles();
    expect(JSON.stringify(table(editor))).toBe(before);
    expect(editor.getJSON().content!.filter((n) => n.type === 'table')[1].content![0].content![0].attrs!.backgroundColor).toBe('#123456');

    // Its own style edited: painted anew but for the two cells' own fill.
    registry['Test Bands'] = { ...banded, regions: { headerRow: { fill: '#ABCDEF' } } };
    editor.commands.refreshTableStyles();
    expect(fills(editor)).toEqual(['#FFD700', null, null, null]);
    editor.destroy();
  });
});
