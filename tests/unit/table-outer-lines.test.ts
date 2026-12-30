// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A table with a thick line around it and thin ones inside, set on its cells: whatever comes
// into the table or leaves it, the thick line stays around it and one undo brings all back.
import { afterEach, describe, expect, it } from 'vitest';
import type { Editor } from '@tiptap/core';
import { Fragment, type Node as PMNode } from '@tiptap/pm/model';
import { TableMap } from '@tiptap/pm/tables';
import { cells, open } from '../trackChangesCases';
import { closeEditors } from '../openEditors';

const THICK = '3pt solid #FF0000', THIN = '0.5pt solid #0000FF';
type Cell = { text: string; cols?: number; rows?: number; head?: boolean };
const SIDES = ['Top', 'Bottom', 'Left', 'Right'] as const;

// The rows of a table, a merged cell given once where it starts; `rule`: under its first row.
function framed(rows: (Cell | string)[][], rule = THIN): string {
  const width = rows[0].reduce((n, c) => n + (typeof c === 'string' ? 1 : c.cols ?? 1), 0), taken = new Set<string>();
  const html = rows.map((row, r) => `<tr>${row.map((given) => {
    const { text, cols = 1, rows: high = 1, head = false } = typeof given === 'string' ? { text: given } : given;
    let c = 0;
    while (taken.has(`${r} ${c}`)) c++;
    for (let i = 0; i < high; i++) for (let k = 0; k < cols; k++) taken.add(`${r + i} ${c + k}`);
    const line = { top: r === 0 ? THICK : r === 1 ? rule : THIN, bottom: r + high === rows.length ? THICK : r + high === 1 ? rule : THIN, left: c === 0 ? THICK : THIN, right: c + cols === width ? THICK : THIN };
    const tag = head ? 'th' : 'td';
    return `<${tag} colspan="${cols}" rowspan="${high}" ${Object.entries(line).map(([s, v]) => `data-border-${s}="${v}"`).join(' ')}><p>${text}</p></${tag}>`;
  }).join('')}</tr>`).join('');
  return `<p>top</p><table><tbody>${html}</tbody></table><p>end</p>`;
}

// The cells whose lines are not thick at the table's edge and thin inside, over all tables.
function wrong(doc: PMNode, rule = THIN): string[] {
  const out: string[] = [];
  doc.descendants((table) => {
    if (table.type.name !== 'table') return true;
    const map = TableMap.get(table);
    for (const pos of new Set(map.map)) {
      const cell = table.nodeAt(pos)!, at = map.findCell(pos);
      const outer = { Top: at.top === 0, Bottom: at.bottom === map.height, Left: at.left === 0, Right: at.right === map.width };
      for (const side of SIDES) {
        const got = cell.attrs[`border${side}`];
        if (outer[side] ? got !== THICK : got !== THIN && got !== rule) out.push(`${cell.textContent || '-'}@${at.top},${at.left} ${side}: ${got}`);
      }
    }
    return false;
  });
  return out;
}

const caret = (e: Editor, text: string) => {
  let at = -1;
  e.state.doc.descendants((n, pos) => { if (at < 0 && n.isText && n.text === text) at = pos; });
  e.commands.setTextSelection(at);
};
const GRID = framed([['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']]);
const HEAD = framed([['a', 'b'].map((text) => ({ text, head: true })), ['c', 'd'], ['e', 'f'], ['g', 'h']], '1.5pt solid #000000');
const TALL = framed([['a', 'b', 'c'], ['d', { text: 'e', rows: 2 }, 'f'], ['g', 'i']]);
const WIDE = framed([['a', 'b', 'c'], ['d', { text: 'e', cols: 2 }], [{ text: 'g', cols: 2 }, 'i']]);

afterEach(closeEditors);

describe('the outer line of a table', () => {
  const each = (html: string, texts: string[]) => texts.map((text) => [html, text] as const);
  it.each([...each(GRID, ['a', 'e', 'i']), ...each(HEAD, ['c', 'e', 'h']), ...each(TALL, ['a', 'd', 'e', 'g', 'i']), ...each(WIDE, ['a', 'e', 'g', 'i']), ...each(framed([['a', 'b'], ['c', 'd']]), ['a', 'd'])])(
    'stays around it as rows and columns come and go (%#)', (html, text) => {
      const rule = html === HEAD ? '1.5pt solid #000000' : THIN;
      for (const command of ['addRowBefore', 'addRowAfter', 'addColumnBefore', 'addColumnAfter', 'deleteRow', 'deleteColumn'] as const) {
        const e = open(html), before = e.getJSON();
        expect(wrong(e.state.doc, rule)).toEqual([]);
        caret(e, text);
        expect(e.commands[command]()).toBe(true);
        expect([command, text, wrong(e.state.doc, rule)]).toEqual([command, text, []]);
        e.commands.undo();
        expect(e.getJSON()).toEqual(before);
      }
    });

  it('stays around it when several rows or columns do, cells are merged, or it is split and joined', () => {
    for (const [from, to] of [[0, 5], [3, 8]]) for (const command of ['addRowBefore', 'addRowAfter', 'deleteRow', 'mergeCells'] as const) {
      const e = open(GRID);
      cells(from, to)(e);
      e.commands[command]();
      expect([command, wrong(e.state.doc)]).toEqual([command, []]);
    }
    for (const command of ['addColumnBefore', 'addColumnAfter', 'deleteColumn'] as const) {
      const e = open(GRID);
      cells(1, 8)(e);
      e.commands[command]();
      expect([command, wrong(e.state.doc)]).toEqual([command, []]);
    }
    const e = open(GRID);
    caret(e, 'e');
    e.commands.splitTable();
    expect(e.state.doc.childCount).toBe(5);
    expect(wrong(e.state.doc)).toEqual([]);
    e.view.someProp('handleKeyDown', (f) => f(e.view, new KeyboardEvent('keydown', { key: 'Backspace' })));
    expect(e.state.doc.childCount).toBe(3);
    expect(wrong(e.state.doc)).toEqual([]);
  });

  it('stays around it when rows or columns move past merged cells', () => {
    for (const [html, text, move] of [
      [TALL, 'a', (e) => e.commands.moveRow(1)], [TALL, 'c', (e) => e.commands.moveColumn('left')],
      [framed([['a', 'b', 'c'], ['d', { text: 'e', cols: 2 }]]), 'c', (e) => e.commands.moveColumn('left')],
    ] as [string, string, (e: Editor) => boolean][]) {
      const e = open(html), before = e.getJSON();
      caret(e, text);
      expect(move(e)).toBe(true);
      expect([text, wrong(e.state.doc)]).toEqual([text, []]);
      e.commands.undo();
      expect(e.getJSON()).toEqual(before);
    }
  });

  it('stays around it when its own cells are pasted elsewhere in it', () => {
    for (const html of [GRID, TALL]) for (const [from, to, text] of [[0, 0, 'i'], [2, 2, 'd'], [0, 2, 'd'], [2, 2, 'a'], [0, 1, 'g'], [0, 0, 'e']] as const) {
      const e = open(html);
      cells(from, to)(e);
      const { dom } = e.view.serializeForClipboard(e.state.selection.content());
      caret(e, text);
      e.view.pasteHTML(dom.innerHTML, new Event('paste') as ClipboardEvent);
      expect([from, to, text, wrong(e.state.doc)]).toEqual([from, to, text, []]);
    }
  });

  it('stays around a table cut at a page, seen as the one it is', () => {
    for (const [text, command] of [['h', 'addRowAfter'], ['h', 'deleteRow'], ['a', 'addRowBefore'], ['b', 'deleteRow'], ['i', 'addColumnAfter'], ['a', 'deleteColumn']] as const) {
      const e = open(GRID), json = e.getJSON(), table = json.content![1];
      const part = (rows: unknown[], joinPrev: boolean) => ({ type: 'columns', attrs: { count: 2 }, content: [{ ...table, attrs: { ...table.attrs, joinPrev }, content: rows }] });
      e.commands.setContent({ type: 'doc', content: [part(table.content!.slice(0, 2), false), part(table.content!.slice(2), true)] } as never);
      caret(e, text);
      expect(e.commands[command]()).toBe(true);
      const parts: PMNode[] = [];
      e.state.doc.descendants((n) => { if (n.type.name === 'table') parts.push(n); return n.type.name !== 'table'; });
      const whole = parts[0].copy(parts.reduce((rows, p) => rows.append(p.content), Fragment.empty));
      expect([command, wrong(e.schema.nodes.doc.create(null, [whole]))]).toEqual([command, []]);
    }
  });

  it('leaves a line that only the last row has where it is', () => {
    const e = open(GRID.replaceAll(THICK, THIN).replace(new RegExp(`(data-border-bottom=")${THIN}("[^>]*><p>[ghi]<)`, 'g'), `$1${THICK}$2`));
    caret(e, 'h');
    e.commands.addRowAfter();
    const bottoms: unknown[] = [];
    e.state.doc.descendants((n) => { if (n.type.name === 'tableRow') bottoms.push(n.firstChild!.attrs.borderBottom); });
    expect(bottoms.slice(0, 3)).toEqual([THIN, THIN, THICK]);
  });
});

describe('a row or column inserted beside a formula', () => {
  it('copies no formula, and the old one reads the same cells', () => {
    for (const [command, want] of [['addRowBefore', 'A3*A3'], ['addRowAfter', 'A2*A2'], ['addColumnBefore', 'A2*A2'], ['addColumnAfter', 'A2*A2']] as const) {
      const e = open('<table><tbody><tr><td><p>2</p></td><td><p>3</p></td></tr><tr><td><p>4</p></td><td><p>x</p></td></tr></tbody></table>');
      caret(e, 'x');
      e.commands.setCellFormula('A2*A2');
      e.commands[command]();
      const formulas: string[] = [];
      e.state.doc.descendants((n) => { if (n.attrs.formula) formulas.push(n.attrs.formula); });
      expect([command, formulas]).toEqual([command, [want]]);
    }
  });
});
