// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A checklist is paragraphs opening with a checkbox control: the toggle adds and takes the
// boxes, Enter carries one on, and the boxes keep their place and state through both formats.
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { extensions } from '../../src/lib/editor/extensions';
import { checklistActive, isChecklistBlock } from '../../src/lib/editor/extensions/checklist';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { DEFAULT_MARGINS } from '../../src/lib/storage/pageMargins';

type N = any;
let editor: Editor;
const open = (html: string) => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  editor = new Editor({ element: el, extensions, content: html });
  return editor;
};
afterEach(() => editor?.destroy());

// Each textblock as [has a box, ticked, its text].
const rows = (doc: N) => {
  const out: [boolean, boolean, string][] = [];
  (function walk(n: N) {
    if (n.type === 'paragraph') {
      const box = n.content?.[0]?.type === 'contentControl' && n.content[0].attrs.kind === 'checkbox' ? n.content[0] : null;
      out.push([!!box, !!box?.attrs.checked, (n.content ?? []).filter((c: N) => c.type === 'text').map((c: N) => c.text).join('').trim()]);
      return;
    }
    for (const c of n.content ?? []) walk(c);
  })(doc);
  return out;
};

describe('checklist', () => {
  it('toggles boxes on the selected paragraphs, and off where all have one', () => {
    const e = open('<p>milk</p><p>eggs</p><p>after</p>');
    e.commands.setTextSelection({ from: 2, to: 9 });
    expect(e.commands.toggleChecklist()).toBe(true);
    expect(rows(e.getJSON())).toEqual([[true, false, 'milk'], [true, false, 'eggs'], [false, false, 'after']]);
    expect(checklistActive(e.state)).toBe(true);
    e.commands.toggleChecklist();
    expect(rows(e.getJSON())).toEqual([[false, false, 'milk'], [false, false, 'eggs'], [false, false, 'after']]);
    expect(e.getText()).toContain('milk');
  });

  it('opens the next paragraph with a box on Enter, and ends the list on an empty one', () => {
    for (const html of ['<p>milk</p>', '<ul><li><p>milk</p></li></ul>']) {
      const e = open(html);
      e.commands.setTextSelection(2);
      e.commands.toggleChecklist();
      e.commands.setTextSelection(TextSelection.atEnd(e.state.doc).from);
      e.commands.keyboardShortcut('Enter');
      expect(isChecklistBlock(e.state.selection.$from.parent)).toBe(true);
      e.commands.insertContent('eggs');
      e.commands.keyboardShortcut('Enter');
      e.commands.keyboardShortcut('Enter');
      expect(isChecklistBlock(e.state.selection.$from.parent)).toBe(false);
      expect(rows(e.getJSON()).slice(0, 3)).toEqual([[true, false, 'milk'], [true, false, 'eggs'], [false, false, '']]);
      e.destroy();
    }
  });

  it('keeps the boxes and their state through ODT and DOCX', async () => {
    const e = open('<p>milk</p><ul><li><p>eggs</p></li></ul>');
    e.commands.selectAll();
    e.commands.toggleChecklist();
    e.commands.updateContentControl({ checked: true }, 1);
    const doc = e.getJSON();
    const want = [[true, true, 'milk'], [true, false, 'eggs']];
    expect(rows(doc)).toEqual(want);
    expect(rows(importOdt(await buildOdt(doc as N)).content)).toEqual(want);
    expect(rows(importDocx(await buildDocx(doc as N, DEFAULT_MARGINS, 'portrait')).content)).toEqual(want);
  });
});
