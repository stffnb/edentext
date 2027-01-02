// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A section can demand the side it opens on (ODF style:page-usage right/left on its
// page layout, Word's w:type oddPage/evenPage): where the flow would open it on the
// other one, both word processors insert a blank page.
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { formatLosses } from '../../src/lib/export/formatLosses';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { EMPTY_HF_SET } from '../../src/lib/storage/headerFooter';

type N = any;

const P = (text: string, attrs?: N): N =>
  ({ type: 'paragraph', ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });

const doc: N = {
  type: 'doc',
  content: [P('front'), P('chapter', { sectionBreak: true, breakBefore: 'page' })],
};
const zone: N = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'z' }] }] };
const hf = {
  header: zone, footer: null, pageCount: 2,
  sections: [{ ...EMPTY_HF_SET, header: zone }, { ...EMPTY_HF_SET, header: zone, startsOn: 'odd' as const }],
};
const margins = { top: 2, bottom: 2, left: 2, right: 2 };
const sides = (r: N) => (r.hfSections ?? []).map((s: N) => s.startsOn ?? null);

describe('the side a section opens on', () => {
  it('round-trips through ODF as style:page-usage', async () => {
    const bytes = await buildOdt(doc, margins, 'portrait', hf as never);
    expect(strFromU8(unzipSync(bytes)['styles.xml'])).toContain('style:page-usage="right"');
    expect(sides(importOdt(bytes))).toEqual([null, 'odd']);
  });

  // The page layout takes the header band off the margin for the whole section, so a
  // master of it that writes no running zone puts its body up into the reserved band.
  it('keeps the band it reserved on every master of the section', async () => {
    const second = { ...EMPTY_HF_SET, headerFirst: zone, differentFirstPage: true,
      startsOn: 'odd' as const, margins: { top: 1.5, bottom: 2, left: 2, right: 2 } };
    const bytes = await buildOdt(doc, margins, 'portrait',
      { ...hf, sections: [{ ...EMPTY_HF_SET, header: zone }, second] } as never);
    expect((importOdt(bytes).hfSections ?? [])[1]?.margins).toEqual(second.margins);
  });

  it('round-trips through DOCX as w:type', async () => {
    const bytes = await buildDocx(doc, margins, 'portrait', hf as never);
    expect(strFromU8(unzipSync(bytes)['word/document.xml'])).toContain('<w:type w:val="oddPage"');
    expect(sides(importDocx(bytes))).toEqual([null, 'odd']);
  });

  // Word's vertical page alignment is the section's too; ODF has no form for it (docs/architecture/pagination.md).
  it('round-trips each section\'s vertical alignment through DOCX as w:vAlign', async () => {
    const aligned = { ...hf, sections: [{ ...hf.sections[0], vAlign: 'center' as const }, { ...hf.sections[1], vAlign: 'both' as const }] };
    const bytes = await buildDocx(doc, margins, 'portrait', aligned as never);
    if (process.env.DUMP_VALIGN) (await import('node:fs')).writeFileSync(process.env.DUMP_VALIGN, bytes);
    expect((importDocx(bytes).hfSections ?? []).map((s: N) => s.vAlign ?? null)).toEqual(['center', 'both']);
    expect((importDocx(await buildDocx(doc, margins, 'portrait', hf as never)).hfSections ?? []).map((s: N) => s.vAlign ?? null)).toEqual([null, null]);
  });

  it.each([['docx', buildDocx, importDocx], ['odt', buildOdt, importOdt]] as const)('names the vertical alignment as lost where %s drops it', async (format, build, read) => {
    for (const at of [0, 1]) for (const vAlign of ['center', 'bottom', 'both'] as const) {
      const sections = hf.sections.map((s, i) => (i === at ? { ...s, vAlign } : s));
      const back = await read(await build(doc, margins, 'portrait', { ...hf, sections } as never));
      const kept = ((back.hfSections ?? []) as N[])[at]?.vAlign === vAlign;
      expect(formatLosses(doc as never, format, undefined, [], sections)).toEqual(kept ? [] : ['pageVAlign']);
    }
    expect(formatLosses(doc as never, format, undefined, [], hf.sections)).toEqual([]);
  });

  it('leaves a section that takes any side alone', async () => {
    const plain = { ...hf, sections: [hf.sections[0], { ...EMPTY_HF_SET, header: zone }] };
    const odt = await buildOdt(doc, margins, 'portrait', plain as never);
    expect(strFromU8(unzipSync(odt)['styles.xml'])).not.toContain('page-usage="right"');
    expect(sides(importOdt(odt))).toEqual([null, null]);
    const docx = await buildDocx(doc, margins, 'portrait', plain as never);
    expect(strFromU8(unzipSync(docx)['word/document.xml'])).not.toContain('w:val="oddPage"');
    expect(sides(importDocx(docx))).toEqual([null, null]);
  });

  // Naming the section's master again restarts it: the chapter opens a section of its
  // own and demands its side again, as LibreOffice reopens its Chapter Intro master.
  it('reopens a master that demands a side when a later block names it again', async () => {
    const files = unzipSync(await buildOdt(doc, margins, 'portrait', hf as never));
    const xml = strFromU8(files['content.xml']);
    const style = /<text:p text:style-name="([^"]*)">chapter/.exec(xml)![1];
    files['content.xml'] = strToU8(xml.replace('</office:text>', `<text:p text:style-name="${style}">again</text:p></office:text>`));
    const back = importOdt(zipSync(files));
    expect(sides(back)).toEqual([null, 'odd', 'odd']);
    expect((back.content as N).content.at(-1).attrs.sectionBreak).toBe(true);
  });
});

// How a section begins — on the same page, the next one, a right or left one — is its first
// block's page break plus the side above; Word writes it as w:type, ODF as a master page.
describe('how a section begins', () => {
  const two = (attrs: N): N => ({ type: 'doc', content: [P('front'), P('next', { sectionBreak: true, ...attrs })] });
  const setsOf = (second: N) => ({ header: null, footer: null, pageCount: 2, sections: [{ ...EMPTY_HF_SET }, { ...EMPTY_HF_SET, ...second }] });
  const typeOf = async (d: N, second: N) =>
    // The body's last sectPr is section 2's, and w:type there is how it begins.
    strFromU8(unzipSync(await buildDocx(d, margins, 'portrait', setsOf(second) as never))['word/document.xml'])
      .match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g)!.at(-1)!.match(/<w:type w:val="(\w+)"/)?.[1] ?? 'nextPage';

  it.each([
    ['continuous', {}, {}, 'continuous'],
    ['next page', { breakBefore: 'page' }, {}, 'nextPage'],
    ['a right page', { breakBefore: 'page' }, { startsOn: 'odd' }, 'oddPage'],
    // Other paper always begins a page, as both word processors break there.
    ['other paper', {}, { orientation: 'landscape' }, 'nextPage'],
  ])('writes a section starting on %s as Word’s w:type', async (_name, attrs, second, type) => {
    expect(await typeOf(two(attrs), second)).toBe(type);
  });

  // A column break is the page break's sentinel doubled: the section marker must still
  // land on the opener. A section going on on its page is a <text:section>, which begins none.
  it.each([['continuous', {}], ['other margins', { margins: { ...margins, left: 3 } }]])('keeps a %s section opening with a column break through ODF', async (_name, second) => {
    const d = two({ breakBefore: 'column' });
    const xml = strFromU8(unzipSync(await buildOdt(d, margins, 'portrait', setsOf(second) as never))['content.xml']);
    expect(xml).not.toMatch(/[-]/);
    const back = importOdt(await buildOdt(d, margins, 'portrait', setsOf(second) as never));
    const blocks = (back.content as N).content;
    const opener = blocks.find((b: N) => b.attrs?.sectionBreak);
    expect([opener?.content?.[0]?.text, opener?.attrs?.breakBefore ?? null]).toEqual(['next', 'column']);
    expect(blocks.map((b: N) => b.content?.map((c: N) => c.text).join(''))).toEqual(['front', 'next']);
  });

  // A master page always begins a page, so a section going on on its page is a <text:section>
  // with the difference to the page's side margins, negative where it is wider.
  it('keeps continuous sections and their margins on the page through ODF, and what begins a page on a new one', async () => {
    const at = (left: number, right: number, more: N = {}) => ({ ...EMPTY_HF_SET, margins: { top: 2, bottom: 2, left, right }, ...more });
    const open = { sectionBreak: true };
    const item = (text: string, attrs?: N): N => ({ type: 'listItem', content: [P(text, attrs)] });
    const blocks = [
      P('first'),
      P('narrow', open), { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [P('cell')] }] }] },
      { type: 'orderedList', content: [item('back', open), item('two')] },
      { type: 'columns', attrs: { count: 2, gapCm: 1 }, content: [P('wide', open), P('col')] },
      P('zones', open), P('linked', { linkSource: 'a.odt' }), P('turned', open), P('page', { ...open, breakBefore: 'page' }), P('last', open),
    ];
    const top = { margins: { top: 3, bottom: 2, left: 4, right: 1 }, distances: { header: 1, footer: 1.25 } };
    const sections = [at(2, 2), at(5, 4), at(2, 2), at(1, 1), at(2, 2, { header: zone }), at(2, 2, { header: zone, orientation: 'landscape' }), at(3, 3), at(4, 1, top)];
    const save = (content: N, sets: N[]) => buildOdt(content, margins, 'portrait', { header: null, footer: null, pageCount: 1, sections: sets } as never);
    const read = (bytes: Uint8Array) => {
      const r: N = importOdt(bytes);
      const openers: N[] = [];
      const walk = (n: N) => { if (n.attrs?.sectionBreak) openers.push([n.content[0].text, n.attrs.breakBefore ?? null]); n.content?.forEach(walk); };
      walk(r.content);
      return { r, seen: openers.map((o, i) => [...o, r.hfSections[i + 1].margins.left, r.hfSections[i + 1].margins.right, r.hfSections[i + 1].margins.top]) };
    };
    const expected = [
      ['narrow', null, 5, 4, 2], ['back', null, 2, 2, 2], ['wide', null, 1, 1, 2], ['zones', 'page', 2, 2, 2],
      ['turned', 'page', 2, 2, 2], ['page', 'page', 3, 3, 2], ['last', null, 4, 1, 3],
    ];
    const bytes = await save({ type: 'doc', content: blocks }, sections);
    const xml = strFromU8(unzipSync(bytes)['content.xml']);
    expect(xml).toContain('fo:margin-left="-1cm" fo:margin-right="-1cm"');
    const once = read(bytes);
    expect(once.seen).toEqual(expected);
    expect(once.r.hfSections.at(-1).distances).toEqual(top.distances);
    expect(read(await save(once.r.content, once.r.hfSections)).seen).toEqual(expected);
  });

  it.each([['continuous', {}, null], ['next page', { breakBefore: 'page' }, 'page']])('reads a %s section back from DOCX', async (_name, attrs, brk) => {
    const back = importDocx(await buildDocx(two(attrs), margins, 'portrait', setsOf({ margins: { ...margins, left: 3 } }) as never));
    const opener = (back.content as N).content.find((b: N) => b.attrs?.sectionBreak);
    expect(opener?.attrs?.breakBefore ?? null).toBe(brk);
  });

  it('inserts and changes a section break at the cursor, the sets after it moving down', async () => {
    const { Editor } = await import('@tiptap/core');
    const { default: Document } = await import('@tiptap/extension-document');
    const { default: Paragraph } = await import('@tiptap/extension-paragraph');
    const { default: Text } = await import('@tiptap/extension-text');
    const { PageBreak } = await import('../../src/lib/editor/extensions/pageBreak');
    const { insertSectionBreak, setSectionStart, sectionStartOf } = await import('../../src/lib/components/sectionSetup');
    const editor = new Editor({ element: document.createElement('div'), extensions: [Document, Paragraph, Text, PageBreak],
      content: { type: 'doc', content: [P('a'), P('b'), P('c', { sectionBreak: true, breakBefore: 'page' })] } });
    const { layout, resetLayout } = await import('../../src/lib/storage/pageLayout.svelte');
    layout.pageVAlign = 'center';
    layout.differentFirstPage = true;
    const landscape = { ...EMPTY_HF_SET, orientation: 'landscape' as const };
    editor.commands.setTextSelection(4);
    const sets = insertSectionBreak(editor, [landscape], 'continuous')!;
    // The new section 2 is linked to section 1 and takes its page setup; section 3 keeps its own.
    expect(sets.map((s) => [s.orientation, !!s.headerLinked])).toEqual([[null, true], ['landscape', false]]);
    expect([sets[0].vAlign, sets[0].differentFirstPage, sets[1].vAlign ?? null]).toEqual(['center', false, null]);
    resetLayout();
    expect(sectionStartOf(editor.state, sets, 1)).toBe('continuous');
    expect(sectionStartOf(editor.state, sets, 2)).toBe('nextPage');
    const even = setSectionStart(editor, sets, 1, 'even')!;
    expect([sectionStartOf(editor.state, even, 1), even[0].startsOn]).toEqual(['even', 'even']);
    // The first block cannot open a section: section 1 would be empty.
    editor.commands.setTextSelection(1);
    expect(insertSectionBreak(editor, even, 'nextPage')).toBeNull();
    editor.destroy();
  });

  it('opens a section in a list at the cursor’s item, the list counting on past it', async () => {
    const { Editor } = await import('@tiptap/core');
    const { default: Document } = await import('@tiptap/extension-document');
    const { default: Paragraph } = await import('@tiptap/extension-paragraph');
    const { default: Text } = await import('@tiptap/extension-text');
    const { ListItem } = await import('@tiptap/extension-list');
    const { PageBreak } = await import('../../src/lib/editor/extensions/pageBreak');
    const { OrderedList } = await import('../../src/lib/editor/extensions/orderedList');
    const { insertSectionBreak, sectionBreakHere, sectionCount } = await import('../../src/lib/components/sectionSetup');
    const { sectionOpeners } = await import('../../src/lib/utils/sectionOpener');
    const item = (text: string) => ({ type: 'listItem', content: [P(text)] });
    const editor = new Editor({ element: document.createElement('div'), extensions: [Document, Paragraph, Text, ListItem, OrderedList, PageBreak],
      content: { type: 'doc', content: [P('a'), { type: 'orderedList', content: [item('one'), item('two'), item('three')] }] } });
    const at = (text: string) => { let pos = 0; editor.state.doc.descendants((n, p) => { if (n.isText && n.text === text) pos = p + 1; }); return pos; };
    editor.commands.setTextSelection(at('two'));
    expect(insertSectionBreak(editor, [], 'nextPage')).not.toBeNull();
    const doc = editor.state.doc;
    expect(sectionCount(doc)).toBe(2);
    expect(doc.childCount).toBe(3);
    expect([doc.child(1).childCount, doc.child(2).childCount, doc.child(2).attrs.continueNumbering]).toEqual([1, 2, true]);
    expect([sectionOpeners(doc)[0].node.textContent, sectionOpeners(doc)[0].node.attrs.breakBefore]).toEqual(['two', 'page']);
    // A list's first item opens one by marking its block; the item already opening one, none.
    editor.commands.setTextSelection(at('one'));
    expect(sectionBreakHere(editor.state)).not.toBeNull();
    editor.commands.setTextSelection(at('two'));
    expect(sectionBreakHere(editor.state)).toBeNull();
    editor.destroy();
  });

  it('opens a section inside columns, which one column then sets apart from those before it', async () => {
    const [{ Editor }, { extensions }, { insertSectionBreak, sectionCount }] = await Promise.all([
      import('@tiptap/core'), import('../../src/lib/editor/extensions'), import('../../src/lib/components/sectionSetup')]);
    const [{ sectionOpeners }, { closeHistory }] = await Promise.all([import('../../src/lib/utils/sectionOpener'), import('@tiptap/pm/history')]);
    const item = (text: string) => ({ type: 'listItem', content: [P(text)] });
    const editor = new Editor({ extensions, content: { type: 'doc', content: [
      P('a'), { type: 'columns', attrs: { count: 2 }, content: [P('b', { sectionBreak: true }), P('c'), { type: 'orderedList', content: [item('one'), item('two')] }, P('d')] }, P('e')] } });
    const shape = () => { const out: string[] = []; editor.state.doc.forEach((n) => out.push(`${n.type.name}:${n.textContent}`)); return out.join(' '); };
    const before = shape();
    for (const [text, both, one] of [
      ['c', 'paragraph:a columns:b columns:conetwod paragraph:e', 'paragraph:a columns:b paragraph:c orderedList:onetwo paragraph:d paragraph:e'],
      ['one', 'paragraph:a columns:bc columns:onetwod paragraph:e', 'paragraph:a columns:bc orderedList:onetwo paragraph:d paragraph:e'],
      ['two', 'paragraph:a columns:bcone columns:twod paragraph:e', 'paragraph:a columns:bcone orderedList:two paragraph:d paragraph:e'],
      ['d', 'paragraph:a columns:bconetwo columns:d paragraph:e', 'paragraph:a columns:bconetwo paragraph:d paragraph:e'],
    ]) {
      let pos = 0;
      editor.state.doc.descendants((n, p) => { if (n.isText && n.text === text) pos = p; });
      editor.commands.setTextSelection(pos);
      expect(insertSectionBreak(editor, [], 'continuous')).not.toBeNull();
      expect([shape(), sectionCount(editor.state.doc)]).toEqual([both, 3]);
      const json = editor.getJSON() as N;
      for (const back of [importDocx(await buildDocx(json, margins)), importOdt(await buildOdt(json, margins))]) {
        const count = (back.content as N).content.filter((b: N) => b.type === 'columns').length;
        expect(count, text).toBe(2);
      }
      // The break taken away joins the columns again, as one step.
      const opener = sectionOpeners(editor.state.doc)[1].pos;
      editor.view.dispatch(closeHistory(editor.state.tr).setNodeAttribute(opener, 'sectionBreak', null));
      expect([shape(), sectionCount(editor.state.doc)]).toEqual([before, 2]);
      editor.commands.undo();
      expect([shape(), sectionCount(editor.state.doc)]).toEqual([both, 3]);
      editor.commands.setColumns(1);
      expect([shape(), sectionCount(editor.state.doc)]).toEqual([one, 3]);
      const continued: boolean[] = [];
      editor.state.doc.descendants((n) => { if (n.type.name === 'orderedList') continued.push(!!n.attrs.continueNumbering); });
      expect(continued).toEqual(text === 'two' ? [false, true] : [false]);
      editor.commands.undo(); editor.commands.undo();
      expect(shape()).toBe(before);
    }
    editor.destroy();
  });
});
