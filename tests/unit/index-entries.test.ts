// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The alphabetical index's marks: the rows they make (nested by key, one per term
// whatever its case, cross-references after the pages) and the commands the entry
// dialog runs (mark one, mark all, edit, delete).
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { IndexEntry, indexEntries, indexRows } from '../../src/lib/editor/extensions/indexEntry';

describe('index rows', () => {
  it('nest by key, merge a term across case and sort per level', () => {
    const rows = indexRows([
      { term: 'pear', key1: 'Fruit', page: 4 },
      { term: 'Apples', page: 2 },
      { term: 'apples', page: 5 },
      { term: 'Mango', key1: 'fruit', key2: 'Tropical', page: 7 },
      { term: 'Fruit', page: 1 },
      { term: 'Banana', seeAlso: 'See Fruit', page: 9 },
    ]);
    expect(rows.map((r) => [r.text, r.level, r.pages, r.see ?? ''])).toEqual([
      ['Apples', 1, [2, 5], ''],
      ['Banana', 1, [], 'See Fruit'],
      ['Fruit', 1, [1], ''],
      ['pear', 2, [4], ''],
      ['Tropical', 2, [], ''],
      ['Mango', 3, [7], ''],
    ]);
  });
});

describe('index entry commands', () => {
  const make = (html: string) => new Editor({ element: document.createElement('div'), extensions: [Document, Paragraph, Text, IndexEntry], content: html });
  const list = (ed: Editor) => indexEntries(ed.state.doc).map((e) => [e.key1, e.key2, e.term, e.seeAlso].join('|'));

  it('marks every whole-word occurrence once, and edits or deletes one', () => {
    const ed = make('<p>Tea and tea, teapot. Tea!</p><p>More Tea</p>');
    expect(ed.commands.markAllIndexEntries('Tea', { term: 'Tea', key2: 'Drinks' })).toBe(true);
    // A second key alone moves up to the first; "tea" and "teapot" are other words.
    expect(list(ed)).toEqual(['Drinks||Tea|', 'Drinks||Tea|', 'Drinks||Tea|']);
    expect(ed.state.doc.textContent).toBe('Tea and tea, teapot. Tea!More Tea');
    // Marking again finds nothing new.
    expect(ed.commands.markAllIndexEntries('Tea', { term: 'Tea', key1: 'Drinks' })).toBe(false);
    const [first, second] = indexEntries(ed.state.doc);
    ed.commands.updateIndexEntry(first.pos, { term: 'Black tea', key1: 'Drinks', seeAlso: 'See also Coffee' });
    ed.commands.updateIndexEntry(second.pos, null);
    expect(list(ed)).toEqual(['Drinks||Black tea|See also Coffee', 'Drinks||Tea|']);
    ed.destroy();
  });
});
