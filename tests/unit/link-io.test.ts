// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Hyperlinks through import and export: which ones survive, and as what.
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { extensions, zoneExtensions } from '../../src/lib/editor/extensions';
import { importDocx } from '../../src/lib/import/docx';
import { buildDocx } from '../../src/lib/export/docx';
import { importRtf } from '../../src/lib/import/rtf';
import { importOdt } from '../../src/lib/import/odt';
import { buildOdt } from '../../src/lib/export/odt';
import { docWith, openAndSave } from '../docxAudit';
import { docxOf, roundTrips } from '../docxFixture';
import { hasXmllint, validateDocx } from '../schemaValidate';

// Word paints a hyperlink through its Hyperlink character style, so a run carrying none
// is drawn like the text around it. `plain` carries that; ODF, whose every
// text:a LibreOffice paints (probed), has it as an attribute of ours.
type N = { type: string; attrs?: any; content?: N[]; marks?: any[]; text?: string };

function texts(node: N, out: N[] = []): N[] {
  if (node.type === 'text') out.push(node);
  for (const c of node.content ?? []) texts(c, out);
  return out;
}

describe('an editor link round-trips as an editor link', () => {
  it('keeps its blue through DOCX', async () => {
    const doc: N = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'site', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] },
    ] }] };
    const bytes = await buildDocx(doc as any, { top: 2, bottom: 2, left: 2, right: 2 }, 'portrait');
    const back = importDocx(bytes).content as unknown as N;
    const link = texts(back)[0]?.marks?.find((m: any) => m.type === 'link');
    expect(link?.attrs.href).toBe('https://example.com');
    // Absent is the attribute's default: not plain, the same as an explicit false.
    expect(link?.attrs.plain).toBeFalsy();
  });
  it('leaves a plain link its own underline and colour, through DOCX and ODT', async () => {
    const own = [{ type: 'underline' }, { type: 'textStyle', attrs: { color: '#0000FF' } }];
    const doc: N = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'see', marks: [{ type: 'link', attrs: { href: '#top', plain: true } }, ...own] },
    ] }] };
    for (const { content } of [importDocx(await buildDocx(doc as any)), importOdt(await buildOdt(doc as any))]) {
      const run = texts(content as unknown as N)[0];
      expect(run.marks?.find((m: any) => m.type === 'link')?.attrs.plain).toBe(true);
      expect(run.marks?.some((m: any) => m.type === 'underline')).toBe(true);
      expect(run.marks?.find((m: any) => m.type === 'textStyle')?.attrs.color).toBe('#0000FF');
    }
  });
  it('is plain in a header and a note of an ODT too, without a look of its own', async () => {
    const see = { type: 'paragraph', content: [{ type: 'text', text: 'see', marks: [{ type: 'link', attrs: { href: '#top', plain: true, title: 'Tip' } }] }] };
    const zone = { type: 'doc', content: [see] };
    const back = importOdt(await buildOdt({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }, { type: 'noteRef', attrs: { id: 'n', kind: 'footnote' } }] },
      { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n', kind: 'footnote' }, content: see.content }] }] } as any, { top: 2, bottom: 2, left: 2, right: 2 }, 'portrait', { header: zone, footer: null, pageCount: 1 } as any));
    for (const doc of [back.header, back.content] as unknown as N[]) {
      expect(texts(doc).find((n) => n.text === 'see')?.marks).toEqual([{ type: 'link', attrs: { href: '#top', plain: true, title: 'Tip' } }]);
    }
  });
});

// A file can carry any href; one with a scheme the editor would never open is read as
// plain text, so the boundary is the import and not a render-time guard.

function links(node: N, out: string[] = []): string[] {
  for (const m of node.marks ?? []) if (m.type === 'link') out.push(m.attrs.href);
  for (const c of node.content ?? []) links(c, out);
  return out;
}

const doc: N = { type: 'doc', content: [{ type: 'paragraph', content: [
  { type: 'text', text: 'run', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
  { type: 'text', text: ' site', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] },
  { type: 'text', text: ' here', marks: [{ type: 'link', attrs: { href: '#top' } }] },
] }] };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const picture = (href: string): N => ({ type: 'image', attrs: { src: PNG, width: 40, height: 40 }, marks: [{ type: 'link', attrs: { href } }] });
doc.content!.push({ type: 'paragraph', content: [picture('javascript:alert(2)'), picture('https://example.com/p')] });
const margins = { top: 2, bottom: 2, left: 2, right: 2 };

describe('a link with a scheme the editor never opens is dropped on import', () => {
  it('through ODT', async () => {
    const back = importOdt(await buildOdt(doc as any, margins, 'portrait')).content as unknown as N;
    expect(links(back)).toEqual(['https://example.com', '#top', 'https://example.com/p']);
  });
  it('from RTF', () => {
    const field = (to: string) => `{\\field{\\*\\fldinst HYPERLINK "${to}"}{\\fldrslt go}}`;
    const rtf = `{\\rtf1 ${field('javascript:alert(1)')}${field('https://example.com')}\\par}`;
    expect(links(importRtf(new TextEncoder().encode(rtf)).content as unknown as N)).toEqual(['https://example.com']);
  });
  it('through DOCX', async () => {
    const back = importDocx(await buildDocx(doc as any, margins, 'portrait')).content as unknown as N;
    expect(links(back)).toEqual(['https://example.com', '#top', 'https://example.com/p']);
  });
});

describe('what a link says beside its address', () => {
  // Body, list, cell, box, note and header; the external target is named with a place of its own.
  const link = (at: string) => `<w:hyperlink ${at} w:tooltip="Tip &amp; &quot;more&quot;" w:tgtFrame="_top" w:docLocation="spot"><w:r><w:t>go</w:t></w:r></w:hyperlink>`;
  const both = `<w:p>${link('r:id="rIdX" w:anchor="part"')}${link('w:anchor="here"')}</w:p>`;
  const cell = `<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${both}</w:tc></w:tr></w:tbl>`;
  const box = `<w:p><w:r><w:pict xmlns:v="urn:schemas-microsoft-com:vml"><v:shape style="width:300pt;height:100pt"><v:textbox><w:txbxContent>${both}</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>`;
  const links = (n: N): N[] => [...(n.marks ?? []).filter((m: N) => m.type === 'link').map((m: N) => m.attrs), ...(n.content ?? []).flatMap(links)];
  const all = (r: { content: N; header?: N | null }, location: string | null) => {
    expect(links(r.header!).map((a) => [a.href, a.title, a.frame])).toEqual([['#here', 'Tip & "more"', '_top']]);
    expect(links(r.content).map((a) => [a.href, a.title, a.frame, a.location ?? null])).toEqual(
      Array.from({ length: 3 }, () => ['https://example.com/#part', '#here']).flat().concat('#here').map((href) => [href, 'Tip & "more"', '_top', location]));
  };
  it('stays through DOCX and ODT', async () => {
    const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', NS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${R}"`;
    const inner = `<w:p>${link('w:anchor="here"')}</w:p>`;
    const { body, parts } = docWith(`${both.replace('<w:p>', '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>')}${cell}${box}<w:p><w:r><w:t>x</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p>`, {
      sect: '<w:headerReference w:type="default" r:id="rIdH"/>', rels: [['rIdH', 'header', 'header1.xml'], ['rIdN', 'footnotes', 'footnotes.xml']],
      files: { 'word/header1.xml': `<w:hdr ${NS}>${inner}</w:hdr>`, 'word/footnotes.xml': `<w:footnotes ${NS}><w:footnote w:id="2">${inner}</w:footnote></w:footnotes>` },
    });
    const file = docxOf(body, parts);
    all(importDocx(file), 'spot');
    const docx = await openAndSave(file), odt = await openAndSave(file, 'odt');
    all(importDocx(docx.bytes), 'spot');
    all(importOdt(odt.bytes), null);
    all(importDocx((await openAndSave(odt.bytes)).bytes), null);
    if (hasXmllint) expect(validateDocx(docx.files).join('\n')).toBe('');
    expect(new TextDecoder().decode(odt.files['content.xml'])).not.toMatch(/[\uE046\uE047]/);
  });
});

// A file's blue underlined link is a character style beside the link: Word names it in
// English whatever the ids, other programs have names of their own.
describe('removing a link', () => {
  const style = (id: string, name: string) => `<w:style w:type="character" w:styleId="${id}"><w:name w:val="${name}"/><w:rPr><w:color w:val="0000FF"/><w:u w:val="single"/></w:rPr></w:style>`;
  const styles = style('Lienhypertexte', 'Hyperlink') + style('BesuchterLink', 'FollowedHyperlink') + style('InternetLink', 'Internet Link') + style('Mine', 'Mine');
  const run = (id: string, own = '') => `<w:r><w:rPr><w:rStyle w:val="${id}"/>${own}</w:rPr><w:t>${id}</w:t></w:r>`;
  const linked = (id: string, own = '') => `<w:hyperlink w:anchor="a">${run(id, own)}</w:hyperlink><w:r><w:t xml:space="preserve"> and </w:t></w:r>`;
  const file = importDocx(docxOf(`<w:p>${linked('Lienhypertexte')}${linked('BesuchterLink', '<w:b/>')}${linked('InternetLink', '<w:color w:val="FF0000"/>')}${linked('Mine')}${run('Lienhypertexte')}</w:p>`, { styles }));
  const looks = (d: any) => texts(d).filter((n) => n.marks?.length).map((n) => [n.text, n.marks!.map((m) => m.attrs?.name ?? m.attrs?.color ?? m.type).sort().join()]);

  it.each([['the text', extensions], ['a header', zoneExtensions()]] as const)('takes the look of the link along in %s, in one step, and leaves what is set on the text', async (_where, exts) => {
    const e = new Editor({ element: document.createElement('div'), extensions: [...exts], content: file.content as any });
    const before = e.getJSON();
    e.chain().selectAll().unsetLink().run();
    const after = [['BesuchterLink', 'bold'], ['InternetLink', '#FF0000'], ['Mine', 'Mine'], ['Lienhypertexte', 'Hyperlink']];
    expect(looks(e.getJSON())).toEqual(after);
    for (const back of await roundTrips(e.getJSON(), file.styles)) expect(looks(back)).toEqual(after);
    // A header's steps are undone by the body's stack.
    if (e.commands.undo) { e.commands.undo(); expect(e.getJSON()).toEqual(before); }
    else e.commands.setContent(before);
    // At a caret in it, the whole of the link and only that one; what is typed there is plain.
    e.chain().setTextSelection(4).unsetLink().run();
    e.commands.insertContent('x');
    expect(looks(e.getJSON())[0]).toEqual(['BesuchterLink', 'FollowedHyperlink,bold,link']);
    e.destroy();
  });
});
