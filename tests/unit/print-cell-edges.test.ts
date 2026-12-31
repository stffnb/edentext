// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What the lines around a cell take off its padding is a decoration in the editor: the vector
// PDF's page, static HTML, gets the same values, or its text breaks and its rows stand elsewhere.
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { buildBodyHtml } from '../../src/lib/export/pdf';

type N = any;
const P = (text: string): N => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const cell = (attrs: N = {}, ...more: N[]): N => ({ type: 'tableCell', attrs, content: [P('x'), ...more] });
const table = (...rows: N[][]): N => ({ type: 'table', content: rows.map((content) => ({ type: 'tableRow', content })) });
const thick = '4.5pt solid #000000';

const edges = (root: ParentNode): string[][] => Array.from(root.querySelectorAll<HTMLElement>('td, th'), (c) =>
  ['--cell-trim-l', '--cell-trim-r', '--cell-line-r', '--edge-pad-t', '--edge-pad-b', '--edge-over-t', '--border-over'].map((name) => c.style.getPropertyValue(name).trim()));

describe('the cells of the printed HTML', () => {
  it.each<[string, N]>([
    ['default lines', table([cell(), cell()], [cell(), cell()])],
    ['lines of several widths', table([cell({ borderBottom: thick, borderLeft: thick }), cell()], [cell({ borderTop: thick }), cell({ borderRight: thick })])],
    ['a table in a cell', table([cell({}, table([cell(), cell({ borderLeft: thick })]), P('y')), cell()], [cell({ colspan: 2 })])],
  ])('give up what the editor\'s do: %s', (_name, content) => {
    const editor = new Editor({ element: document.createElement('div'), extensions, content: { type: 'doc', content: [P('a'), content, P('b')] } });
    const live = edges(editor.view.dom), host = document.createElement('div');
    host.innerHTML = buildBodyHtml(editor.getJSON());
    editor.destroy();
    expect(live.flat().some(Boolean)).toBe(true);
    expect(edges(host)).toEqual(live);
  });
});
