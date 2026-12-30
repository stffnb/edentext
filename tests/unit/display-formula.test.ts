// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The centring of a display formula is the formula's (Word's m:jc), not the text's (w:jc):
// a paragraph opened beside it is aligned as the text was, in this session and after a DOCX.
import { afterEach, describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';

type N = any;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

let ed: Editor;
afterEach(() => ed?.destroy());
const FORMULA = { latex: '\\frac{a}{b}', display: true };
const IN = {
  body: (p: N) => p,
  list: (p: N) => ({ type: 'bulletList', content: [{ type: 'listItem', content: [p] }] }),
};
const load = (content: N) => { ed = new Editor({ element: document.createElement('div'), extensions, content }); };
const find = (type: string) => { let at = -1; ed.state.doc.descendants((n, pos) => { if (at < 0 && n.type.name === type) at = pos; }); return at; };
// What each block shows, F for the formula's.
const blocks = () => { const out: unknown[] = []; ed.state.doc.descendants((n) => { if (n.isTextblock) out.push([n.childCount ? 'F' : '', n.attrs.textAlign]); }); return out; };

const CASES = (['body', 'list'] as const).flatMap((where) => ['ltr', 'rtl'].flatMap((dir) =>
  [null, 'center', dir === 'rtl' ? 'left' : 'right', 'justify'].map((align) => [where, align, dir] as const)));

describe('a display formula alone in its paragraph', () => {
  it.each(CASES)('leaves the text its alignment: %s, %s, %s', async (where, align, dir) => {
    const doc = () => ({ type: 'doc', content: [IN[where]({ type: 'paragraph', attrs: { textAlign: align, dir: dir === 'rtl' ? 'rtl' : null } })] });
    const enter = () => (where === 'list' ? ed.commands.splitListItem('listItem') : ed.commands.splitBlock());
    const insert = () => { load(doc()); ed.commands.setTextSelection(find('paragraph') + 1); ed.commands.insertFormula(FORMULA); };
    const beside = () => {
      const at = find('formula'), was = ed.getJSON();
      ed.commands.setTextSelection(at + 1); enter();
      expect(blocks().slice(0, 2)).toEqual([['F', 'center'], ['', align]]);
      ed.commands.setContent(was);
      ed.commands.setTextSelection(at); enter();
      expect(blocks().slice(0, 2)).toEqual([['', align], ['F', 'center']]);
      ed.commands.setContent(was);
    };
    insert(); beside(); ed.destroy();
    insert();
    const bytes = await buildDocx(ed.getJSON() as N, { top: 2, bottom: 2, left: 2, right: 2 }, 'portrait');
    ed.destroy(); load(importDocx(bytes).content); beside(); ed.destroy();
    // Back in the text's line, the paragraph is the text's again.
    insert(); ed.commands.updateFormula(find('formula'), { ...FORMULA, display: false });
    expect(blocks()[0]).toEqual(['F', align]);
    ed.commands.updateFormula(find('formula'), FORMULA); beside();
  });
});
