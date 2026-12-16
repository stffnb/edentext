// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The table node view's chrome (wrapper, table, colgroup) is drawn from the node alone:
// whatever the browser puts there besides the view's own changes must not stay on the
// page, or one client lays out a document others draw differently.
import { describe, it, expect, afterEach } from 'vitest';
import { getSchema } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { EditorView } from '@tiptap/pm/view';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { Table, TableHeader, TableCell } from '@tiptap/extension-table';
import { ResizableTableRow } from '../../src/lib/editor/extensions/tableRow';
import { TableView } from '../../src/lib/editor/extensions/tableView';

const schema = getSchema([Document, Paragraph, Text, Table, ResizableTableRow, TableCell, TableHeader]);
const cell = (text: string) => ({ type: 'tableCell', content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] });
const doc = schema.nodeFromJSON({
  type: 'doc',
  content: [
    { type: 'table', content: [{ type: 'tableRow', content: [cell('a'), cell('')] }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'after' }] },
  ],
});

let view: EditorView | null = null;
afterEach(() => { view?.destroy(); view = null; });

function mount(): EditorView {
  const place = document.body.appendChild(document.createElement('div'));
  view = new EditorView(place, {
    state: EditorState.create({ schema, doc }),
    nodeViews: { table: (node) => new TableView(node, 25) },
  });
  return view;
}
const flush = (v: EditorView) => (v as unknown as { domObserver: { flush(): void } }).domObserver.flush();
const wrapper = (v: EditorView) => v.dom.querySelector('.tableWrapper') as HTMLElement;

describe('table node view chrome', () => {
  it('drops text the browser typed into the wrapper or the table, and keeps the document', () => {
    const v = mount();
    for (const host of [wrapper(v), wrapper(v).querySelector('table')!]) {
      host.insertBefore(document.createTextNode('d'), host.firstChild);
      flush(v);
      expect(wrapper(v).querySelector(':scope > table > tbody')).not.toBeNull();
      expect([...wrapper(v).childNodes].map((n) => n.nodeName)).toEqual(['TABLE']);
      expect([...wrapper(v).querySelector('table')!.childNodes].map((n) => n.nodeName)).toEqual(['COLGROUP', 'TBODY']);
      expect(v.state.doc.eq(doc)).toBe(true);
    }
  });

  it('leaves its own column widths and rebuilt cols alone', () => {
    const v = mount();
    const before = wrapper(v);
    const colgroup = before.querySelector('colgroup')!;
    (colgroup.children[0] as HTMLElement).style.width = '70%';
    colgroup.appendChild(document.createElement('col'));
    flush(v);
    expect(wrapper(v)).toBe(before);
    expect((colgroup.children[0] as HTMLElement).style.width).toBe('70%');
  });
});
