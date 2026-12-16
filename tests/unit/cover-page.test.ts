// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Insert ▸ Cover Page: every design is schema-valid, survives both formats whole and is
// found again after a round trip, so a later insert replaces it rather than stacking.
import { describe, it, expect, afterEach } from 'vitest';
import { Editor, getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { unzipSync } from 'fflate';
import { extensions } from '../../src/lib/editor/extensions';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { DEFAULT_MARGINS } from '../../src/lib/storage/pageMargins';
import { setDocInfo } from '../../src/lib/editor/extensions/docInfoField';
import { COVER_DESIGNS, buildCover } from '../../src/lib/templates/coverPages';
import { coverEnd, hasCoverPage, insertCoverPage, removeCoverPage } from '../../src/lib/editor/coverPage';
import { hasXmllint, validateDocx, validateOdt } from '../schemaValidate';

const schema = getSchema(extensions);
// The box's node view fits itself through one; jsdom has none.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
const BODY = { type: 'paragraph', attrs: { breakBefore: 'page' }, content: [{ type: 'text', text: 'Body text' }] };

// What a design is made of: the node kinds a format could drop, and its visible words.
function inventory(doc: PMNode) {
  const counts: Record<string, number> = {};
  doc.descendants((n) => {
    if (['placeholderField', 'docInfoField', 'contentControl', 'textBox'].includes(n.type.name)) counts[n.type.name] = (counts[n.type.name] ?? 0) + 1;
  });
  const labels: string[] = [];
  doc.descendants((n) => {
    if (n.type.name === 'placeholderField') labels.push(n.attrs.text);
    if (n.type.name === 'contentControl') labels.push(`${n.attrs.kind} ${n.attrs.date}`);
    if (n.type.name === 'docInfoField') labels.push(`${n.attrs.kind}`);
    if (n.type.name === 'textBox') {
      const a = n.attrs;
      labels.push(`box ${a.fillColor} ${a.strokeColor} ${a.wrap} ${a.wrapFromPage} ${Math.round(a.wrapOffsetY ?? 0)} ${Math.round(a.width)}`);
    }
  });
  return { counts, labels, body: doc.lastChild?.textContent };
}

describe('cover page designs', () => {
  // Half the runs with the properties set: the title, subject and author are live fields then.
  afterEach(() => setDocInfo({ title: '', author: '', subject: '', keywords: '', description: '', fileName: '' }));
  for (const [i, design] of COVER_DESIGNS.entries()) {
    it(`${design}: valid, and kept whole by ODT and DOCX`, async () => {
      if (i % 2) setDocInfo({ title: 'Annual report', author: 'A. Writer', subject: 'Results', keywords: '', description: '', fileName: '' });
      const json = { type: 'doc', content: [...buildCover(design), BODY] };
      const doc = PMNode.fromJSON(schema, json);
      expect(() => doc.check()).not.toThrow();
      expect(coverEnd(doc)).toBe(doc.content.size - doc.lastChild!.nodeSize);
      const want = inventory(doc);
      expect(want.counts.docInfoField ?? 0).toBe(i % 2 ? 3 : 0);
      const odt = await buildOdt(json as never, DEFAULT_MARGINS, 'portrait');
      const docx = await buildDocx(json as never, DEFAULT_MARGINS, 'portrait');
      for (const [format, back] of [['odt', importOdt(odt).content], ['docx', importDocx(docx).content]] as const) {
        const read = PMNode.fromJSON(schema, back);
        expect(inventory(read), format).toEqual(want);
        expect(hasCoverPage(read), format).toBe(true);
      }
      if (hasXmllint) {
        expect(validateOdt(unzipSync(odt)).join('\n\n')).toBe('');
        expect(validateDocx(unzipSync(docx)).join('\n\n')).toBe('');
      }
    });
  }
});

describe('insert and remove', () => {
  let editor: Editor | null = null;
  afterEach(() => editor?.destroy());
  const make = () => (editor = new Editor({ element: document.createElement('div'), extensions, content: '<p>First</p><p>Second</p>' }));
  const covers = (e: Editor) => {
    let n = 0;
    e.state.doc.descendants((node) => { n += node.marks.filter((m) => m.type.name === 'bookmark').length; });
    return n;
  };

  it('puts a cover before the text, replaces it, and takes it out again', () => {
    const e = make();
    expect(insertCoverPage(e, 'classic')).toBe(true);
    const end = coverEnd(e.state.doc)!;
    expect(e.state.doc.resolve(end).nodeAfter?.textContent).toBe('First');
    expect(e.state.doc.resolve(end).nodeAfter?.attrs.breakBefore).toBe('page');
    // Typing over the selected title keeps the bookmark, so the cover is still found.
    const { from, to } = e.state.selection;
    expect(e.view.someProp('handleTextInput', (f) => f(e.view, from, to, 'Q', () => e.state.tr))).toBe(true);
    expect(e.state.doc.textBetween(0, coverEnd(e.state.doc)!)).toContain('Q');
    expect(insertCoverPage(e, 'sidebar')).toBe(true);
    expect(covers(e)).toBe(1);
    expect(e.state.doc.textContent.match(/First/g)).toHaveLength(1);
    expect(removeCoverPage(e)).toBe(true);
    expect(e.state.doc.firstChild?.textContent).toBe('First');
    expect(e.state.doc.firstChild?.attrs.breakBefore).toBeNull();
    expect(e.state.doc.childCount).toBe(2);
    expect(removeCoverPage(e)).toBe(false);
  });

  // A block that cannot carry the page break gets a paragraph that does; removing the cover takes it too.
  it.each([
    ['a list', '<ul><li><p>Item</p></li></ul><p>After</p>'],
    ['a table', '<table><tr><td><p>Cell</p></td></tr></table><p>After</p>'],
    ['an empty paragraph', '<p></p><p>After</p>'],
  ])('before %s: removing the cover gives the document back as it was', (_name, html) => {
    const e = make();
    e.commands.setContent(html);
    const before = e.getJSON();
    expect(insertCoverPage(e, 'classic')).toBe(true);
    expect(removeCoverPage(e)).toBe(true);
    expect(e.getJSON()).toEqual(before);
  });

  it('leaves a document without its bookmark alone', () => {
    const e = make();
    e.commands.setContent('<p>Title</p><p data-page-break-before="page">Body</p>');
    expect(hasCoverPage(e.state.doc)).toBe(false);
    insertCoverPage(e, 'minimal');
    expect(e.state.doc.textContent).toContain('Title');
  });
});
