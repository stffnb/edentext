// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// An ODT opened, saved, opened and saved again reads the same each time.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { openAndSave } from '../docxAudit';
import { kitchenSinkDoc, kitchenSinkOptions, kitchenSinkSheet } from '../kitchenSink';
import { buildOdt } from '../../src/lib/export/odt';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';

type N = any;

// Names minted per file, and column weights, which count in another unit after a save.
const MINTED = /^(id|key|revId|commentId|noteId|syncId|xmlId|bookmark|anchorId|colwidth)$/;
// What a first save must not lose.
const ESSENTIAL = /^(listStyleName|styleName|backgroundColor|border(Top|Right|Bottom|Left)|strokeWidth|tableStyle|charStyle)$/;
const DIR = `${import.meta.dirname}/../corpus`;

const plain = (v: N, keep: (key: string) => boolean): N => Array.isArray(v) ? v.map((x) => plain(x, keep))
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k, x]) => x != null && keep(k)).map(([k, x]) => [k, plain(x, keep)]))
  : v;

function read(bytes: Uint8Array) {
  const { warnings: _w, fonts: _f, ...rest } = importOdt(bytes) as N;
  const facts: string[] = [];
  const walk = (n: N, zone: string) => {
    for (const [k, v] of Object.entries(n?.attrs ?? {})) if (v != null && ESSENTIAL.test(k)) facts.push(`${zone} ${n.type}.${k}=${v}`);
    for (const c of n?.content ?? []) walk(c, zone);
  };
  for (const zone of ['content', 'header', 'footer', 'headerFirst', 'footerFirst']) walk(rest[zone], zone);
  // The gap between a running text and the body hangs on its edge paragraphs.
  for (const zone of ['header', 'headerFirst']) facts.push(`${zone} gap=${rest[zone]?.content?.at(-1)?.attrs?.spaceAfter ?? 0}`);
  return { all: plain(rest, (k) => !MINTED.test(k)), facts };
}

async function check(bytes: Uint8Array) {
  const one = await openAndSave(bytes, 'odt'), two = await openAndSave(one.bytes, 'odt');
  const [first, second, third] = [bytes, one.bytes, two.bytes].map(read);
  expect(third.all).toEqual(second.all);
  expect(second.facts).toEqual(first.facts);
}

const cell = (text: string, attrs: N = {}): N => ({ type: 'tableCell', attrs, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

const NAMESPACES = [...['office', 'style', 'text', 'table', 'drawing', 'config'].map((n) => `xmlns:${n === 'drawing' ? 'draw' : n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`),
  ...['fo:xsl-fo', 'svg:svg'].map((n) => `xmlns:${n.split(':')[0]}="urn:oasis:names:tc:opendocument:xmlns:${n.split(':')[1]}-compatible:1.0"`), 'xmlns:xlink="http://www.w3.org/1999/xlink"'].join(' ');
/** A package another program wrote, of 17cm text width. */
const foreignOdt = (automatic: string, body: string, settings = '') => zipSync({
  mimetype: [strToU8('application/vnd.oasis.opendocument.text'), { level: 0 }],
  'content.xml': strToU8(`<office:document-content ${NAMESPACES}><office:automatic-styles>${automatic}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
  'styles.xml': strToU8(`<office:document-styles ${NAMESPACES}><office:automatic-styles><style:page-layout style:name="L1"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin="2cm"/></style:page-layout></office:automatic-styles><office:master-styles>`
    + '<style:master-page style:name="Standard" style:page-layout-name="L1"/></office:master-styles></office:document-styles>'),
  'settings.xml': strToU8(`<office:document-settings ${NAMESPACES}><office:settings><config:config-item-set config:name="ooo:configuration-settings">${settings}</config:config-item-set></office:settings></office:document-settings>`),
});
/** One whose text opens on a page style of its own, `First`, that hands over to Standard. */
const coverOdt = (first: string, rest: string, firstZones = '', restZones = '', body = '') => {
  const layout = (name: string, xml: string) => `<style:page-layout style:name="${name}"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" ${xml}</style:page-layout>`;
  const files = unzipSync(foreignOdt('<style:style style:name="P" style:family="paragraph" style:master-page-name="First"/><style:style style:name="Q" style:family="paragraph" style:master-page-name="Standard"/>',
    `<text:sequence-decls><text:sequence-decl text:display-outline-level="0" text:name="Table"/></text:sequence-decls><text:p text:style-name="P">Cover</text:p><text:p>Next</text:p>${body}`));
  files['styles.xml'] = strToU8(strFromU8(files['styles.xml']).replace(/<style:page-layout [\s\S]*<\/style:page-layout>/, layout('L1', rest) + layout('L2', first))
    .replace(/<style:master-page [^>]*\/>/, `<style:master-page style:name="Standard" style:page-layout-name="L1">${restZones}</style:master-page><style:master-page style:name="First" style:page-layout-name="L2" style:next-style-name="Standard">${firstZones}</style:master-page>`));
  return zipSync(files);
};
const nodesOf = (n: N, type: string): N[] => [...(n.type === type ? [n] : []), ...(n.content ?? []).flatMap((c: N) => nodesOf(c, type))];

describe('an ODT saved twice', () => {
  // A date field takes the time of each save.
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
  afterAll(() => { vi.useRealTimers(); });

  it.each(readdirSync(DIR).filter((f) => f.endsWith('.odt')))('says the same: %s', async (name) => {
    await check(new Uint8Array(readFileSync(`${DIR}/${name}`)));
  });

  it('says the same with every feature in it', async () => {
    const o = kitchenSinkOptions() as N;
    await check(await buildOdt(kitchenSinkDoc() as N, o.margins, o.orientation, o.hf, o.language ?? null, o.pageFormat, kitchenSinkSheet()));
  });

  it('keeps zones further from the paper\'s edge than the margins', async () => {
    const o = kitchenSinkOptions() as N, far = { ...o.hf, headerDistanceCm: 4, footerDistanceCm: 3.5 };
    const bytes = await buildOdt(kitchenSinkDoc() as N, o.margins, o.orientation, far, o.language ?? null, o.pageFormat, kitchenSinkSheet());
    await check(bytes);
    for (const b of [bytes, (await openAndSave(bytes, 'odt')).bytes]) expect([importOdt(b).headerDistanceCm, importOdt(b).footerDistanceCm]).toEqual([4, 3.5]);
  });

  it("keeps a header's gap and a styled table's own cell colours", async () => {
    const doc = { type: 'doc', content: [{ type: 'table', attrs: { tableStyle: 'Academic', marginLeft: -1 }, content: [
      { type: 'tableRow', content: [cell('a', { backgroundColor: '#FFD700' }), cell('b')] },
      { type: 'tableRow', content: [cell('c'), cell('d', { backgroundColor: '#E0F0E0', borderTop: '3pt solid #C00000' })] },
    ] }] };
    const header = { type: 'doc', content: [{ type: 'paragraph', attrs: { spaceAfter: 18 }, content: [{ type: 'text', text: 'h' }] }] };
    const bytes = await buildOdt(doc, undefined, 'portrait', { header, footer: null, headerFirst: null, footerFirst: null, differentFirstPage: false } as N);
    expect(read(bytes).facts).toEqual(expect.arrayContaining(['header gap=18', 'content tableCell.backgroundColor=#FFD700', 'content tableCell.backgroundColor=#E0F0E0']));
    await check(bytes);
  });

  // Page one's margins are its own, in the first section as in a later one that opens on such a pair.
  const zones = '<style:header><text:p>Head</text:p></style:header><style:footer><text:p>Foot</text:p></style:footer>';
  const box = (top: number, bottom = top, left = 2, right = left) => ({ top, bottom, left, right });
  const cm = ({ top, bottom, left, right }: N) => `fo:margin-top="${top}cm" fo:margin-bottom="${bottom}cm" fo:margin-left="${left}cm" fo:margin-right="${right}cm"/>`;
  const bands = '<style:header-style><style:header-footer-properties fo:min-height="1cm" fo:margin-bottom="0.5cm"/></style:header-style><style:footer-style><style:header-footer-properties fo:min-height="1cm" fo:margin-top="0.5cm"/></style:footer-style>';
  const again = '<text:p text:style-name="Q">Back</text:p><text:p text:style-name="P">Cover</text:p><text:p>End</text:p>';
  it.each([
    ['without the zones of the rest', coverOdt(cm(box(2)), cm(box(2)) + bands, '', zones, again), box(2), box(3, 3, 2)],
    ['nearer the edge', coverOdt(cm(box(1, 1, 3, 1)), cm(box(2)) + bands, '', zones, again), box(1, 1, 3, 1), box(3, 3, 2)],
    ['with zones of its own', coverOdt(cm(box(4, 4, 2)) + bands, cm(box(2)) + bands, zones.replace('Head', 'Title'), zones, again), box(5, 5, 2), box(3, 3, 2)],
    ['without any zones', coverOdt(cm(box(2, 2, 5, 1)), cm(box(3, 3, 3)), '', '', again), box(2, 2, 5, 1), box(3, 3, 3)],
  ])('keeps the margins of a first page %s', async (_name, bytes, first, rest) => {
    const saved = (await openAndSave(bytes, 'odt')).bytes;
    for (const file of [bytes, saved, (await openAndSave(saved, 'odt')).bytes]) {
      const r = importOdt(file) as N, sets = r.hfSections as N[];
      expect([sets.length, r.margins, sets[0].marginsFirst]).toEqual([3, rest, first]);
      expect([sets[2].margins, sets[2].marginsFirst]).toEqual([rest, first]);
      expect(sets[0].distancesFirst).toEqual(importOdt(bytes).hfSections[0].distancesFirst);
    }
    await check(bytes);
  });

  // Beside 1.9cm of room the text wraps only by the file's SurroundTextWrapSmall.
  it.each([6, 14.8])('keeps the text beside an optimally wrapped frame %scm wide', async (width) => {
    const bytes = foreignOdt('<style:style style:name="F" style:family="graphic"><style:graphic-properties style:wrap="dynamic" style:horizontal-pos="from-left" style:horizontal-rel="paragraph" style:vertical-pos="from-top" style:vertical-rel="paragraph"/></style:style>',
      `<text:p><draw:frame draw:style-name="F" text:anchor-type="paragraph" svg:x="${width > 10 ? 1.9 : 5}cm" svg:y="0cm" svg:width="${width}cm" svg:height="2cm"><draw:text-box><text:p>box</text:p></draw:text-box></draw:frame>text</text:p>`,
      '<config:config-item config:name="SurroundTextWrapSmall" config:type="boolean">true</config:config-item>');
    const [a, b] = [bytes, (await openAndSave(bytes, 'odt')).bytes].map((x) => nodesOf(importOdt(x).content, 'textBox')[0].attrs);
    expect(a.wrap).toMatch(/^(left|right)$/);
    expect([b.wrap, b.wrapOffset, b.wrapSide]).toEqual([a.wrap, a.wrapOffset, a.wrapSide]);
  });

  it('keeps several spaces in an index row and title', async () => {
    const bytes = foreignOdt('', '<text:table-of-content text:name="T"><text:table-of-content-source text:outline-level="3"/><text:index-body><text:index-title text:name="H"><text:p>The<text:s text:c="2"/>index</text:p></text:index-title>'
      + '<text:p>1<text:s text:c="3"/>One<text:tab/>1</text:p></text:index-body></text:table-of-content><text:h text:outline-level="1">One</text:h>');
    const [a, b] = [bytes, (await openAndSave(bytes, 'odt')).bytes].map((x) => nodesOf(importOdt(x).content, 'tableOfContents')[0].attrs);
    expect([a.title, a.entries[0].text]).toEqual(['The  index', '1   One']);
    expect([b.title, b.entries[0].text]).toEqual([a.title, a.entries[0].text]);
  });

  it('counts a shape\'s padding from its edge and a frame\'s from its border', async () => {
    const pads = 'fo:padding-top="0.4cm" fo:padding-bottom="0.3cm" fo:padding-left="0.3cm" fo:padding-right="0.3cm"';
    const styles = `<style:style style:name="F" style:family="graphic"><style:graphic-properties fo:border="6pt solid #ff0000" ${pads}/></style:style>`
      + `<style:style style:name="S" style:family="graphic"><style:graphic-properties draw:stroke="solid" svg:stroke-color="#ff0000" svg:stroke-width="6pt" ${pads}/></style:style>`;
    const shape = (type: string) => `<text:p><draw:custom-shape draw:style-name="S" text:anchor-type="as-char" svg:width="5cm" svg:height="2cm"><text:p>in</text:p><draw:enhanced-geometry svg:viewBox="0 0 21600 21600" draw:type="${type}"/></draw:custom-shape></text:p>`;
    const bytes = foreignOdt(styles, `<text:p><draw:frame draw:style-name="F" text:anchor-type="as-char" svg:width="5cm" svg:height="2cm"><draw:text-box><text:p>in</text:p></draw:text-box></draw:frame></text:p>${shape('round-rectangle')}${shape('ellipse')}`);
    const inner = (b: Uint8Array, read = importOdt) => nodesOf(read(b).content, 'textBox').map(({ attrs: a }) => [a.shapeKind ?? 'textbox', a.paddingCm, a.paddingTopCm]);
    const was = inner(bytes);
    expect(was).toEqual([['textbox', 0.3, 0.4], ['roundRect', 0.088, 0.188], ['ellipse', 0.088, 0.188]]);
    const { bytes: odt, files } = await openAndSave(bytes, 'odt');
    expect(inner(odt)).toEqual(was);
    expect(strFromU8(files['content.xml']).match(/fo:padding-left="[^"]*"/g)).toEqual(Array(3).fill('fo:padding-left="0.3cm"'));
    expect(inner((await openAndSave(bytes)).bytes, importDocx)).toEqual(was);
  });

  const TEXT = (text: string) => ({ type: 'text', text });
  const STYLED: N[] = [
    TEXT('run'), TEXT('a\tb  c'), { ...TEXT('linked'), marks: [{ type: 'link', attrs: { href: 'https://example.org/' } }] },
    { type: 'pageNumber' }, { type: 'pageCount', attrs: { format: 'i' } }, { type: 'dateTimeField', attrs: { kind: 'date', format: 'dd.MM.yyyy', value: '2026-01-02' } },
    { type: 'sequenceField', attrs: { category: 'figure', number: 1 } }, { type: 'placeholderField', attrs: { text: 'ph' } }, { type: 'mergeField', attrs: { name: 'Name' } },
    { type: 'docInfoField', attrs: { kind: 'title', text: 'x' } }, { type: 'contentControl', attrs: { kind: 'checkbox', checked: false } },
    { type: 'crossRef', attrs: { name: 'a', kind: 'bookmark', text: 'see' } }, { type: 'bibliographyEntry', attrs: { identifier: 'q', text: '[q]' } },
    { type: 'ruby', attrs: { base: 'B', text: 'r' } }, { type: 'hardBreak' },
  ];
  const PLACES: Record<string, (p: N) => N[]> = {
    body: (p) => [p],
    list: (p) => [{ type: 'bulletList', content: [{ type: 'listItem', content: [p] }] }],
    cell: (p) => [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p] }] }] }],
    box: (p) => [{ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 280, height: 96 }, content: [p] }] }],
    note: (p) => [{ type: 'paragraph', content: [TEXT('n'), { type: 'noteRef', attrs: { id: 'n1', kind: 'footnote' } }] }, { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1', kind: 'footnote' }, content: p.content }] }],
    header: (p) => [p],
  };
  it.each((['odt', 'docx'] as const).flatMap((to) => Object.keys(PLACES).flatMap((place) => ['Page Number', 'Loud'].map((name) => [to, place, name] as const))))('keeps the character style of runs and fields: %s, %s, %s', async (to, place, name) => {
    const mark = { type: 'charStyle', attrs: { name } }, plainText = [{ type: 'paragraph', content: [TEXT('tail')] }];
    const styled = [...STYLED, ...(place === 'header' ? [{ type: 'chapterField', attrs: { level: 1, text: 'C' } }] : [])];
    const p = { type: 'paragraph', content: [...styled.flatMap((n, i) => [TEXT(`t${i}`), { ...n, marks: [mark, ...(n.marks ?? [])] }]), TEXT('end')] };
    const one = await openAndSave(await buildOdt({ type: 'doc', content: plainText } as N), to, (e, r) => {
      r.styles!.character[name] = { name, parent: null, next: null, para: {}, text: name === 'Page Number' ? {} : { bold: true, color: '#0000ff' } } as N;
      const doc = { type: 'doc', content: PLACES[place](p) };
      if (place === 'header') r.header = doc as N; else e.commands.setContent(doc);
    });
    const two = await openAndSave(one.bytes, to);
    for (const { bytes } of [one, two]) {
      const r = (to === 'odt' ? importOdt : importDocx)(bytes) as N;
      const find = (n: N): N => (n.content?.[0]?.text === 't0' ? n : (n.content ?? []).map(find).find(Boolean));
      const marks = find(place === 'header' ? r.header : r.content).content.filter((n: N) => !/^(t\d+|end)$/.test(n.text ?? '')).map((n: N) => [n.text ?? n.type, (n.marks ?? []).filter((m: N) => m.type !== 'link').map((m: N) => m.attrs?.name ?? m)]);
      expect(marks).toEqual(styled.map((n) => [n.text ?? n.type, [name]]));
    }
  });
});
